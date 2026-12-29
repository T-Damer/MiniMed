import { satchel, staff } from '@landing/scripts/emblems';

const vertex = `
attribute vec3 closed,opened,normalA,normalB;
attribute float material;
uniform vec4 pose;
varying vec3 n,p;
varying float kind;
void main(){
  kind=material;
  float c=cos(pose.x),s=sin(pose.x),d=cos(pose.y),b=sin(pose.y);
  mat3 rot=mat3(c,0.,-s,0.,1.,0.,s,0.,c);
  rot=mat3(1.,0.,0.,0.,d,b,0.,-b,d)*rot;
  n=rot*mix(normalA,normalB,pose.z);
  p=mix(closed,opened,pose.z);
  vec3 point=rot*(p-vec3(0.,1.24,0.));
  gl_Position=vec4(point.xy*pose.w,-point.z*.18,1.);
}`;
const fragment = `
precision highp float;
uniform vec4 pose;
// Object-space grain stays attached to the surface when the object turns.
float grain(vec3 point){
 vec3 a=fract(floor(point)*vec3(.1031,.11369,.13787));
 a+=dot(a,a.yzx+19.19);
 return fract((a.x+a.y)*a.z)-.5;
}
// Cut facets reflect the two studio lights. The bright edge travels with the view.
vec3 ruby(vec3 P,vec3 N,float gloss){
 bool badge=P.z>.9;
 vec2 q=badge?vec2(P.x,P.y-1.11+.026*pose.z)/.46:
         (P.y>0.?vec2(P.x,P.y-3.52)/.12:vec2(P.x/.18,(P.y+.89)/.24));
 float angle=atan(q.y,q.x+.0001);
 float sector=floor(angle*1.27324+.5);
 float radius=badge?max(abs(q.x),abs(q.y)):length(q);
 float slope=badge?min(abs(q.x),abs(q.y))/.34:radius;
 float cut=step(.58,slope+.28*radius);
 float side=sign(sin(4.*angle));
 float axis=sector*.785398+side*(.35+.29*cut);
 vec2 facet=vec2(cos(axis),sin(axis));
 vec2 light=vec2(-.44-pose.x*1.15,.6+pose.y*.67);
 float flash=dot(facet,light)*(1.-2.*cut);
 vec3 deep=vec3(.32,.002,.033);
 vec3 fire=vec3(1.,.075,.027);
 vec3 c=mix(deep,fire,clamp(.46+.49*flash+.16*side+.14*cut,0.,1.));
 float edge=1.-smoothstep(.015,.078,abs(slope+.28*radius-.58));
 c+=vec3(.26,.057,.021)*(edge+.63*(1.-N.z));
 float sweep=q.x-.56*q.y+.48+1.72*pose.x-.56*pose.y;
 float streak=exp(-115.*sweep*sweep);
 vec2 spot=q-vec2(-.12-1.36*pose.x,.38+.72*pose.y);
 float sparkle=exp(-54.*dot(spot,spot));
 c+=vec3(1.,.79,.63)*(.87*gloss*gloss+streak*(.23+.39*cut)+sparkle*1.15);
 return c;
}
varying vec3 n,p;
varying float kind;
void main(){
 vec3 N=normalize(n);
 if(N.z<0.)N=-N;
 float fleck=grain(p*91.);
 vec3 R=reflect(vec3(0.,0.,-1.),N);
 float l=dot(N,normalize(vec3(-.57,.78,.56)));
 float sky=smoothstep(-.25,1.,R.y);
 float rim=pow(1.-abs(N.z),3.);
 float stripe=pow(max(0.,dot(R,normalize(vec3(-.62,.58,.63)))),12.);
 float window=pow(max(0.,dot(R,normalize(vec3(.94,.32,-.1)))),18.);
 float shine=pow(max(0.,dot(R,normalize(vec3(-.74,.32,-.16)))),14.);
 float gleam=pow(max(0.,dot(R,normalize(vec3(.19,.88,-.52)))),14.);
 float gloss=stripe+.64*window+.55*shine+.82*gleam;
 vec3 col;
 if(kind<.5){
  col=mix(vec3(.008,.076,.05),vec3(.045,.335,.191),clamp(l+.04,0.,1.));
  col+=vec3(.28,.34,.23)*sky*.32+vec3(.68,.75,.49)*(gloss*.62+rim*.26);
  col*=.91+.09*sin(p.y*3.+sin(p.x*2.)*.35);
  float stipple=grain(p*49.);
  col+=vec3(.042,.072,.055)*(fleck+.67*stipple)*(.55+sky);
  col+=vec3(.015,.054,.04)*sin(p.x*3.4+p.y*2.8)*sin(6.*p.y-2.*p.x);
  float shadow=length((p.xy-vec2(0.,1.06))*vec2(1.,.97));
  if(p.z>.8) col*=.54+.46*smoothstep(.71,.9,shadow);
 }else if(kind<1.5||kind>5.5){
  float band=.17+.52*sky+.26*l+.32*smoothstep(.78,.95,-R.y)+rim*.48;
  col=mix(vec3(.31,.128,.022),vec3(1.12,.86,.46),clamp(band+gloss,0.,1.));
  col+=vec3(1.,.94,.71)*gloss*.67;
  col*=1.+.07*fleck+.08*grain(p*vec3(14.,146.,32.));
  if(kind>5.5)col*=vec3(.68,.56,.41);
 }else if(kind<2.5||kind>4.5){
  col=mix(vec3(.56,.36,.16),vec3(1.,.963,.82),clamp(.6+l*.59+gloss*.35,0.,1.));
  if(kind<2.5&&p.y<0.)col*=.9+.056*sin(p.y*137.+.7*sin(p.x*4.))+.03*sin(226.*p.y);
  if(kind>4.5){
   col+=vec3(.9,.91,.78)*(gloss*.37+rim*.17);
   if(p.y<3.04){
    vec2 scale=vec2(11.*p.x+5.*p.y,13.*p.y-4.*p.x);
    scale.x+=.5*mod(floor(scale.y),2.);
    vec2 cell=fract(scale)-.5;
    float scallop=cell.y+.84*cell.x*cell.x;
    col*=.975+.045*fleck+.042*cos(6.283*scallop);
   }
   col*=.65+.35*smoothstep(.08,.55,abs(p.x)+max(p.z,0.));
  }
 }else if(kind<3.5){
  col=ruby(p,N,gloss);
 }else col=vec3(.035,.047,.036)+.065*gloss;
 gl_FragColor=vec4(col,1.);
}`;

export function renderer(canvas: HTMLCanvasElement, snake: boolean) {
  const gl = canvas.getContext('webgl', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [kind, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn(gl.getShaderInfoLog(shader));
      return;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn(gl.getProgramInfoLog(program));
    return;
  }
  gl.useProgram(program);
  const mesh = snake ? staff() : satchel(0);
  const target = snake ? mesh : satchel(1);
  const buffer = (data: number[], position: string, normal: string) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (const [name, size, offset] of [
      [position, 3, 0],
      [normal, 3, 12],
      ['material', 1, 24],
    ] as const) {
      const loc = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 28, offset);
    }
  };
  buffer(mesh.vertices, 'closed', 'normalA');
  buffer(target.vertices, 'opened', 'normalB');
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.indices), gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);
  const pose = gl.getUniformLocation(program, 'pose');
  const count = mesh.indices.length;
  return (yaw: number, tilt: number, opening: number) => {
    const size = Math.min(
      960,
      Math.ceil(canvas.clientWidth * Math.min(Math.max(1.5, devicePixelRatio), 2)),
    );
    if (size !== canvas.width) {
      canvas.width = canvas.height = size;
      gl.viewport(0, 0, size, size);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(pose, yaw, tilt, opening, snake ? 0.292 : 0.269);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
  };
}
