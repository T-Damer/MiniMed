/**
 * Lightweight WebGL1 fragment shader reproducing the dark slate-teal painterly ink fluid behind
 * the search hero / history drawer. Runs at reduced DPR (≤ 0.75) and 30 fps only while explicitly
 * active so it never wakes Android's hardware MediaCodec (which forces HyperOS down to 60 Hz),
 * loops seamlessly forever with zero cut, and releases its GPU context when paused/unmounted.
 *
 * Uses highp when supported and an fp16-safe polynomial hash (no `sin(...) * 43758.5453`
 * precision collapse on Qualcomm Adreno / mobile GPUs).
 */

const VERTEX_SOURCE = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Domain-warped painterly FBM fluid ink matching search-ink.jpg's deep slate-teal palette
// (#111617 shadows, #1f2b2d base, #314447 oil swirls, soft #556b6e highlights, hint of #241b16 umber).
const FRAGMENT_SOURCE = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_res;
uniform float u_time;

// Dave Hoskins hash12: stays bounded in [0, ~100] so it never overflows 16-bit half-float GPUs.
float hash(vec2 p) {
  vec2 p3 = fract(p * vec2(0.1031, 0.1030));
  p3 += dot(p3, p3.yx + 33.33);
  return fract((p3.x + p3.y) * p3.x);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = ROT * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_res.xy, vec2(1.0));
  vec2 p = (gl_FragCoord.xy - 0.5 * u_res.xy) / max(min(u_res.x, u_res.y), 1.0);
  p *= 1.9;

  float t = u_time * 0.26;
  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.62)),
    fbm(p + vec2(5.2, 1.3 - t * 0.48))
  );
  vec2 r = vec2(
    fbm(p + 2.7 * q + vec2(1.7 + t * 0.42, 9.2 - t * 0.30)),
    fbm(p + 2.7 * q + vec2(8.3 - t * 0.34, 2.8 + t * 0.38))
  );
  float f = fbm(p + 2.35 * r);

  // Subtle ridge highlights like wet dark oil paint.
  float ridge = smoothstep(0.54, 0.84, f) * smoothstep(0.32, 0.84, length(r));
  float umber = smoothstep(0.68, 0.14, uv.y) * smoothstep(0.58, 0.08, uv.x) * (1.0 - f);

  vec3 col = mix(vec3(0.059, 0.078, 0.084), vec3(0.145, 0.204, 0.218), clamp(f * 1.5, 0.0, 1.0));
  col = mix(col, vec3(0.245, 0.335, 0.348), clamp(dot(q, r) * 0.92, 0.0, 1.0));
  col += vec3(0.22, 0.28, 0.28) * ridge * 0.72;
  col = mix(col, vec3(0.165, 0.122, 0.100), clamp(umber * 0.48, 0.0, 0.48));

  // Gentle vignette keeping the centre calm behind typography and history rows.
  float vig = smoothstep(1.35, 0.25, length(uv - vec2(0.5, 0.48)));
  col *= mix(0.76, 1.05, vig);

  gl_FragColor = vec4(col, 1.0);
}
`;

export interface InkShaderController {
  start(): void;
  stop(): void;
  /** Smoothly eases shader time velocity (`1` = normal drift, `0` = coast to a gentle rest). */
  setMotionScale(target: number): void;
  dispose(): void;
  readonly supported: boolean;
}

const TARGET_FRAME_MS = 1000 / 30;
const MAX_SHADER_DPR = 0.5;

function acquireWebGlContext(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  const attrs: WebGLContextAttributes = {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power',
  };
  const gl =
    canvas.getContext('webgl', attrs) ??
    (canvas.getContext('experimental-webgl', attrs) as WebGLRenderingContext | null);
  return gl;
}

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('Ink shader compile failed:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function createInkShaderController(
  canvas: HTMLCanvasElement,
  onFrame?: (frames: number) => void,
): InkShaderController {
  const gl = acquireWebGlContext(canvas);
  if (!gl) {
    return {
      supported: false,
      start: () => undefined,
      stop: () => undefined,
      setMotionScale: () => undefined,
      dispose: () => undefined,
    };
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
  const program = vs && fs ? gl.createProgram() : null;
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return {
      supported: false,
      start: () => undefined,
      stop: () => undefined,
      setMotionScale: () => undefined,
      dispose: () => undefined,
    };
  }

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Ink shader link failed:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return {
      supported: false,
      start: () => undefined,
      stop: () => undefined,
      setMotionScale: () => undefined,
      dispose: () => undefined,
    };
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW,
  );
  const posLocation = gl.getAttribLocation(program, 'a_pos');
  gl.enableVertexAttribArray(posLocation);
  gl.vertexAttribPointer(posLocation, 2, gl.FLOAT, false, 0, 0);

  const resLocation = gl.getUniformLocation(program, 'u_res');
  const timeLocation = gl.getUniformLocation(program, 'u_time');
  // biome-ignore lint/correctness/useHookAtTopLevel: WebGLRenderingContext.useProgram is not a hook.
  gl.useProgram(program);

  let rafId = 0;
  let running = false;
  let disposed = false;
  let lastDrawAt = 0;
  let elapsedSeconds = 2.4;
  let lastTickAt = 0;
  let renderedFrames = 0;
  let motionScale = 1;
  let targetMotionScale = 1;

  const resize = (): boolean => {
    const cssWidth = canvas.clientWidth || window.innerWidth;
    const cssHeight = canvas.clientHeight || window.innerHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return false;
    const scale = Math.min(window.devicePixelRatio || 1, MAX_SHADER_DPR);
    const width = Math.max(1, Math.round(cssWidth * scale));
    const height = Math.max(1, Math.round(cssHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    return true;
  };

  const draw = (now: number): void => {
    if (!running || disposed) return;
    rafId = requestAnimationFrame(draw);
    if (lastDrawAt > 0 && now - lastDrawAt < TARGET_FRAME_MS) return;
    if (!resize()) return;
    const dt = lastTickAt > 0 ? Math.min(0.1, (now - lastTickAt) / 1000) : 0;
    lastTickAt = now;
    lastDrawAt = now;
    motionScale += (targetMotionScale - motionScale) * Math.min(1, dt * 4.5);
    elapsedSeconds += dt * motionScale;
    gl.uniform2f(resLocation, canvas.width, canvas.height);
    gl.uniform1f(timeLocation, elapsedSeconds);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    renderedFrames += 1;
    onFrame?.(renderedFrames);
  };

  return {
    supported: true,
    start() {
      if (running || disposed) return;
      running = true;
      lastDrawAt = 0;
      lastTickAt = performance.now();
      rafId = requestAnimationFrame(draw);
    },
    stop() {
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    setMotionScale(target: number) {
      targetMotionScale = Math.max(0, Math.min(1, target));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
