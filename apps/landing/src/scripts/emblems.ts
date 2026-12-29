// Model coordinates: x right, y up, z towards the reader. The two poses share topology.
type Point = [number, number, number];
type Surface = (u: number, v: number) => Point;
const { sin, cos, PI, abs, pow } = Math;
const tau = 2 * PI;
const enamel = 0,
  gold = 1,
  paper = 2,
  ruby = 3,
  dark = 4,
  ivory = 5,
  bronze = 6;
function unit([x, y, z]: Point): Point {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
function cross([a, b, c]: Point, [x, y, z]: Point): Point {
  return [b * z - c * y, c * x - a * z, a * y - b * x];
}
function difference(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
const sp = (v: number, e: number) => Math.sign(v) * pow(abs(v), e);

class Mesh {
  vertices: number[] = [];
  indices: number[] = [];
  patch(material: number, n: number, m: number, point: Surface, discrete = false) {
    const start = this.vertices.length / 7;
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= m; j++) {
        const u = i / n,
          v = j / m,
          d = discrete ? 1 / n : 0.0001;
        const a = difference(point(Math.min(1, u + d), v), point(Math.max(0, u - d), v));
        const b = difference(point(u, Math.min(1, v + d)), point(u, Math.max(0, v - d)));
        this.vertices.push(...point(u, v), ...unit(cross(a, b)), material);
        if (i < n && j < m) {
          const k = start + i * (m + 1) + j;
          this.indices.push(k, k + 1, k + m + 1, k + m + 1, k + 1, k + m + 2);
        }
      }
    }
  }
  solid(mat: number, [x, y, z]: Point, [w, h, d]: Point, e = 1, tilt = 0) {
    this.patch(mat, 32, 16, (u, v) => {
      const a = tau * u,
        b = PI * (v - 0.5);
      const p = sp(cos(b), e);
      const dy = h * sp(sin(b), e);
      return [x + w * sp(cos(a), e) * p, y + dy, z + d * sp(sin(a), e) * p + tilt * dy];
    });
  }
  tube(
    mat: number,
    path: (t: number) => Point,
    r: number | ((t: number) => number),
    steps = 48,
    axis: Point = [0, 0, 1],
  ) {
    // A moving orthogonal frame keeps the cross section round even on the spiral.
    const rings = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const tangent = unit(
        difference(path(Math.min(1, t + 0.0001)), path(Math.max(0, t - 0.0001))),
      );
      const a = unit(cross(axis, tangent));
      return { center: path(t), a, b: cross(tangent, a), radius: typeof r === 'number' ? r : r(t) };
    });
    this.patch(
      mat,
      steps,
      14,
      (u, v) => {
        const ring = rings[Math.round(u * steps)];
        if (!ring) throw new RangeError('Missing tube section');
        const { center, a, b, radius } = ring;
        const x = radius * cos(v * tau),
          y = radius * sin(v * tau);
        return [
          center[0] + a[0] * x + b[0] * y,
          center[1] + a[1] * x + b[1] * y,
          center[2] + a[2] * x + b[2] * y,
        ];
      },
      true,
    );
  }
}

// Loft the panels and pleated ends with the same profile as branding/satchel.blend.
export function satchel(k: number) {
  const mesh = new Mesh();
  const gap = 0.085 + 0.65 * k,
    top = 2.18 - 0.095 * k;
  const depth = (s: number) => 1.32 + 0.083 * sin(PI * s) - (1.32 - gap) * s ** 3.18;
  function panel(s: number, t: number, side: number): Point {
    const u = abs(t),
      f = Math.max(0, (s - 0.09) / 0.91);
    const w =
      2.295 -
      0.01 * cos(tau * s) -
      0.147 * (1 - s) ** 10 -
      (0.405 + 0.195 * k) * f * f * (3 - 2 * f) -
      0.12 * s ** 10;
    const fold = (0.175 + 0.123 * k) * (1 - s ** 4);
    return [
      t * w,
      -0.087 + (top + 0.087) * s - (0.215 + 0.03 * k) * u ** 14 * s ** 8,
      side * (depth(s) - 0.084 * (1 - s ** 5) * u ** 2 - fold * (u ** 6 + u ** 20) * 0.5),
    ];
  }
  // Paper, leather binding and gilded page edges.
  for (const side of [-1, 1]) {
    mesh.solid(enamel, [0, -0.38 + side * 0.269, 0], [2.46, 0.057, 1.53], 0.14);
    mesh.solid(gold, [0, -0.38 + side * 0.212, 0], [2.41, 0.021, 1.49], 0.16);
  }
  mesh.solid(paper, [0, -0.38, 0], [2.36, 0.21, 1.44], 0.18);
  mesh.solid(enamel, [-2.36, -0.38, 0], [0.176, 0.32, 1.525], 0.57);
  for (const side of [-1, 1]) {
    mesh.patch(enamel, 28, 48, (s, u) => panel(s, 2 * u - 1, side));
    const end = (s: number, u: number): Point => {
      const [x, y, z] = panel(s, 1, 1),
        t = 2 * u - 1,
        p = 1 - t * t;
      return [
        side * (x + 0.054 * p - (0.14 + 0.08 * k) * s ** 3 * p ** 5),
        y - 0.22 * s ** 7 * p * p,
        z * t,
      ];
    };
    mesh.patch(enamel, 22, 24, end);
    mesh.tube(gold, (t) => panel(1, t * 2 - 1, side), 0.084, 64);
    mesh.tube(gold, (t) => panel(t, side, 1), 0.038, 32, [1, 0, 0]);
    mesh.tube(bronze, (t) => end(1, t), 0.036, 36, [1, 0, 0]);
    mesh.solid(gold, [side * 1.04, top + 0.14, -gap], [0.21, 0.15, 0.19], 0.5);
  }
  mesh.solid(dark, [0, 0.46, 0], [2.13, 0.09, 1.18], 0.3);
  const grip = (t: number, r: number): Point => {
    const height = (0.75 + r) * sin(PI * t);
    return [
      (1.04 + r) * cos(PI * t),
      top + 0.26 + height * cos(0.83 * k),
      -gap - height * sin(0.83 * k),
    ];
  };
  mesh.tube(
    enamel,
    (t) => grip(t, 0),
    (t) => 0.13 + 0.09 * sin(PI * t),
  );
  for (const sign of [-1, 1]) {
    mesh.tube(gold, (t) => grip(t, sign * (0.13 + 0.09 * sin(PI * t))), 0.024);
    mesh.solid(gold, [sign * 1.04, top + 0.305, -gap], [0.17, 0.115, 0.175], 0.48);
  }
  mesh.solid(gold, [0, top + 0.11, gap], [0.32, 0.15, 0.18], 0.44);
  mesh.solid(bronze, [0, top + 0.11, gap + 0.178], [0.06, 0.055, 0.018], 0.7);
  const badge = depth(0.48) + 0.035;
  const y = 1.11 - 0.026 * k,
    tilt = -0.22 + 0.09 * k;
  mesh.solid(gold, [0, y, badge], [0.77, 0.77, 0.11], 1, tilt);
  mesh.solid(paper, [0, y, badge + 0.056], [0.708, 0.708, 0.1], 1, tilt);
  for (const vertical of [true, false]) {
    const w = vertical ? 0.156 : 0.46,
      h = vertical ? 0.46 : 0.156;
    mesh.solid(gold, [0, y, badge + 0.14], [w + 0.034, h + 0.034, 0.054], 0.23, tilt);
    mesh.solid(ruby, [0, y, badge + 0.202], [w, h, 0.085], 0.38, tilt);
  }
  return mesh;
}

export function staff() {
  const mesh = new Mesh();
  mesh.solid(gold, [0, 1.46, 0], [0.114, 2.08, 0.114], 0.85);
  mesh.solid(bronze, [0, 3.34, 0], [0.19, 0.085, 0.19]);
  mesh.solid(gold, [0, 3.51, 0], [0.24, 0.238, 0.24]);
  mesh.solid(ruby, [0, 3.52, 0.174], [0.12, 0.12, 0.09]);
  // The tail narrows to a point and the neck rises clear of the last coil.
  const spine = (t: number): Point => {
    const a = t * tau * 2.44 - 0.73;
    const r = 0.27 + 0.88 * t;
    return [r * cos(a), -0.34 + t * 3.5 + 0.08 * sin(2 * a), r * sin(a)];
  };
  mesh.tube(ivory, spine, (t) => 0.006 + 0.178 * Math.sin(PI * t * 0.78) ** 0.64, 160, [0, 1, 0]);
  const [x, y, z] = spine(1);
  mesh.solid(ivory, [x - 0.18, y + 0.055, z], [0.398, 0.207, 0.22], 1.04, -0.08);
  mesh.solid(gold, [x - 0.18, y + 0.087, z + 0.198], [0.069, 0.067, 0.05]);
  mesh.solid(dark, [x - 0.19, y + 0.09, z + 0.234], [0.038, 0.048, 0.023]);
  mesh.solid(paper, [x - 0.204, y + 0.112, z + 0.255], [0.014, 0.014, 0.012]);
  mesh.tube(
    bronze,
    (t) => [
      x - 0.18 - 0.39 * cos(1.38 * t),
      y - 0.012 - 0.012 * sin(PI * t),
      z + 0.057 + 0.167 * sin(1.38 * t),
    ],
    0.012,
    12,
  );
  mesh.solid(gold, [0, -0.44, 0], [0.146, 0.076, 0.146]);
  mesh.patch(ruby, 32, 18, (u, v) => {
    const r = 0.18 * sin(PI * v ** 1.57);
    return [r * cos(tau * u), -0.56 - 0.536 * v, r * sin(tau * u)];
  });
  return mesh;
}
