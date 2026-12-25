// The brand's light: draws the mark as struck metal under one hard-edged lamp, by path tracing in WebGL2. The outline is the logo's own path, seen straight on.
/* exported struck, MARK, WORDMARK */
const MARK = "M292.5 50L379.5 0L583.5 120L583.5 490L497.5 540L411.5 490L497.5 440L497.5 168ZM38.5 320L358.5 168L444.5 221L444.5 323L358.5 272L122.5 410L122.5 640L38.5 597ZM195.5 416L290.5 376L290.5 480L519.5 611L721.5 510L721.5 597L517.5 712L195.5 526ZM180.5 114L242.5 78L328.5 128L180.5 217ZM634.5 312L721.5 361L721.5 460L634.5 510ZM174.5 574L328.5 661L240.5 712L174.5 673Z";
const WORDMARK = "M0 0L210 121.24L420 0L420 369.08L331.8 420L331.8 152.77L210 223.09L88.2 152.77L88.2 420L0 369.08ZM487.2 198.27L634.2 113.4L781.2 198.27L781.2 369.08L693 420L693 249.2L634.2 215.25L575.4 249.2L575.4 420L487.2 369.08ZM848.4 0L1058.4 121.24L1268.4 0L1268.4 369.08L1180.2 420L1180.2 152.77L1058.4 223.09L936.6 152.77L936.6 420L848.4 369.08Z";
// One unit is half the mark's box, y up, the box's centre at 0.
const EDGES = MARK.split("Z").filter(Boolean).flatMap((part) => {
  const p = part.slice(1).split("L").map((s) => s.split(" ").map(Number)).map(([x, y]) => [(x - 380) / 380, (380 - y) / 380]);
  return p.map((a, i) => [...a, ...p[(i + 1) % p.length], ...p[(i + 2) % p.length]]);
}); // from, to, and where the next edge goes
const N = EDGES.length;

/** Distance to the mark's outline, below 0 inside it. */
function distance(x, y) {
  let near = 1e9, inside = false;
  for (const [ax, ay, bx, by] of EDGES) {
    const ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay, t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    near = Math.min(near, Math.hypot(wx - ex * t, wy - ey * t));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -near : near;
}

/** The attempts to break it: straight scores in the plate that all stop at the mark. The same seed gives the same lines. */
function scores(count, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646, out = [];
  for (let tries = 0; out.length < count && tries < 4000; tries++) {
    const way = [30, 150, 210, 330, 90, 270][Math.floor(rnd() * 6)] * (Math.PI / 180), dx = Math.cos(way), dy = Math.sin(way), aside = (rnd() * 2 - 1) * 0.95;
    let x = -dx * 7 - dy * aside, y = -dy * 7 + dx * aside, d = 1, went = 0;
    const from = [x, y];
    while (went < 9 && (d = distance(x, y)) > 0.012) { x += dx * d * 0.98; y += dy * d * 0.98; went += d * 0.98; }
    if (d > 0.012 || out.some((o) => Math.hypot(o[2] - x, o[3] - y) < 0.045)) continue;
    out.push([...from, x, y]);
  }
  return out;
}

const VERTEX = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;
// As `distance`, but folds stay sharp: round a corner it counts from the longer of the two edges, as a mitre does.
const DISTANCE = `
uniform vec4 edges[${N}]; uniform vec2 nexts[${N}];
float exact(vec2 p){ float near=1e9; bool inside=false;
  for(int i=0;i<${N};i++){ vec2 a=edges[i].xy,b=edges[i].zw,e=b-a,w=p-a; float l=length(e),t=dot(w,e)/l; e/=l; float side=abs(w.x*e.y-w.y*e.x);
    if(t>=0. && t<=l) near=min(near,side);
    if(t>l){ vec2 f=normalize(nexts[i]-b),u=p-b; if(dot(u,f)<0.) near=min(near,max(side,abs(u.x*f.y-u.y*f.x))); }
    if((a.y>p.y)!=(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside; }
  return inside?-near:near; }`;
const FIELD = `#version 300 es
precision highp float; out vec4 o; ${DISTANCE}
void main(){ o=vec4(exact(gl_FragCoord.xy/1024.*2.4-1.2)); }`;
/** `sunk`: the mark is cut into the plate instead of standing on it. */
const trace = (sunk) => `#version 300 es
precision highp float; precision highp int; out vec4 o; ${DISTANCE}
uniform sampler2D field; uniform vec2 size, at; uniform float unit, wall, slope, cap, markRough, plateRough, markMatte, plateMatte, markTone, plateTone, brush, depth, lamp, sky, box;
uniform vec3 pool;uniform vec3 toLamp; uniform vec4 beam; uniform float lampSize; uniform uint frame; uniform vec4 cuts[64]; uniform int cutCount; uniform float cutWidth;
uint s; float rnd(){ s=s*747796405u+2891336453u; uint w=((s>>((s>>28u)+4u))^s)*277803737u; return float((w>>22u)^w)/4294967296.; }
float hash(vec2 p){ uvec2 q=uvec2(ivec2(floor(p))+100000); uint h=q.x*1597334677u^q.y*3812015801u; h=(h^(h>>15u))*2246822519u; h^=h>>13u; return float(h)/4294967296.; }
float noise(vec2 p){ vec2 f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(p),hash(p+vec2(1,0)),f.x),mix(hash(p+vec2(0,1)),hash(p+vec2(1,1)),f.x),f.y); }
float flat2(vec2 p){ if(any(greaterThan(abs(p),vec2(1.19)))) return length(max(abs(p)-vec2(1.),0.)); return texture(field,(p+1.2)/2.4).r; }
float mark(vec3 p){ float d=flat2(p.xy); return max(d,(p.z-wall-slope*min(-d,cap))*.86); }
float hollow(vec3 p){ float d=flat2(p.xy); return min(-d,(p.z+wall+slope*min(-d,cap))*.86); }
float top(){ return wall+slope*cap+.002; }
/** The way to what a ray meets: 0 nothing, 1 the plate, 2 the mark. */
int meet(vec3 p, vec3 d, out float t){ t=0.;
${sunk ? `  if(p.z>=0.){ if(d.z>=0.) return 0; t=-p.z/d.z; if(flat2(p.xy+d.xy*t)>=0.) return 1; }
  int found=2; for(int i=0;i<140;i++){ vec3 q=p+d*t; if(q.z>.0002){ found=0; break; } float m=hollow(q); if(m<.00025) break; t+=max(m*.95,.0003); }
  return found; }` : `  float h=top();
  if(p.z>h){ if(d.z>=0.) return 0; t=(h-p.z)/d.z; }
  float end=d.z<0.?-p.z/d.z:(h-p.z)/max(d.z,1e-5);
  for(int i=0;i<140;i++){ if(t>end) break; float m=mark(p+d*t); if(m<.00025) return 2; t+=max(m*.95,.0003); }
  if(d.z<0.){ t=end; return 1; } return 0; }`}
vec3 faceting(vec3 p){ float e=.0006, d=exact(p.xy); vec2 g=vec2(exact(p.xy+vec2(e,0))-exact(p.xy-vec2(e,0)),exact(p.xy+vec2(0,e))-exact(p.xy-vec2(0,e)))/(2.*e);
${sunk ? `  if(p.z>-wall-slope*min(-d,cap)+.004 && -d<.004) return normalize(vec3(-g,0.)); return -d<cap?normalize(vec3(-slope*g,1.)):vec3(0,0,1); }` : `  if(p.z<wall+slope*min(-d,cap)-.004) return normalize(vec3(g,.0));
  return -d<cap?normalize(vec3(slope*g,1.)):vec3(0,0,1); }`}
vec3 plate(vec3 p){ vec3 n=vec3(0,0,1);
  const vec2 along=vec2(.8660254,.5), over=vec2(-.5,.8660254);
  vec2 q=vec2(dot(p.xy,along)*1.3,dot(p.xy,over)*210.);
  n.xy+=over*brush*((noise(q)-.5)+.6*(noise(q*vec2(2.3,2.1)+9.)-.5));
  for(int i=0;i<cutCount;i++){ vec2 a=cuts[i].xy,e=cuts[i].zw-a; float l=length(e); e/=l; vec2 w=p.xy-a; float k=dot(w,e); if(k<0.||k>l) continue; float c=dot(w,vec2(-e.y,e.x));
    float wide=cutWidth*(.55+.9*fract(float(i)*.618))*clamp((l-k)*14.,0.,1.); if(abs(c)<wide) n.xy+=vec2(-e.y,e.x)*sign(c)*-depth; }
  return normalize(n); }
/** What the room looks like in a mirror: dark, and one large lamp whose edge is the 30 degree cut. */
vec3 room(vec3 d){ if(d.z<=0.) return vec3(0); vec2 q=d.xy/d.z; float k=dot(q,vec2(-.5,.8660254)), a=dot(q,vec2(.8660254,.5));
  float b=smoothstep(.30,.31,k)*(1.-smoothstep(1.5,1.9,k))*smoothstep(-2.6,-2.2,a)*(1.-smoothstep(1.1,1.5,a));
  return vec3(sky*(.35+.65*d.z)+box*b); }
float lit(vec3 p){ vec2 q=p.xy-toLamp.xy*(p.z/toLamp.z); float k=dot(q,vec2(-.5,.8660254)); float e=beam.z; return smoothstep(beam.x-e,beam.x+e,k)*(1.-smoothstep(beam.y-e,beam.y+e,k))/(1.+pow(length(q-pool.xy)/pool.z,3.)); }
float D(float nh,float a){ float a2=a*a,x=nh*nh*(a2-1.)+1.; return a2/(3.14159265*x*x); }
float G1(float n,float a){ float a2=a*a; return 2.*n/(n+sqrt(a2+(1.-a2)*n*n)); }
void main(){ s=uint(gl_FragCoord.x)*1973u+uint(gl_FragCoord.y)*9277u+frame*26699u|1u; for(int i=0;i<3;i++) rnd();
  vec2 px=gl_FragCoord.xy+vec2(rnd()+rnd()-1.,rnd()+rnd()-1.)*.75; px.y=size.y-px.y;
  vec3 goal=vec3((px-at)*vec2(1,-1)/unit,0), p=vec3(0,0,7), d=normalize(goal-p), light=vec3(0), left=vec3(1);
  for(int bounce=0;bounce<4;bounce++){
    float t; int what=meet(p,d,t); if(what==0){ light+=left*(bounce==0?vec3(0):room(d)); break; }
    p+=d*t; vec3 n=what==2?faceting(p):plate(p), v=-d; if(dot(n,v)<.02) n=normalize(n+v*(.03-dot(n,v)));
    float a=what==2?markRough:plateRough, matte=what==2?markMatte:plateMatte; vec3 tone=vec3(what==2?markTone:plateTone)*vec3(.985,1.,1.01)*(what==2&&n.z<.1?.25:1.); // the upright sides stay dark, or they glow on to the plate
    p+=(what==2?n:vec3(0,0,1))*.0012;
    vec3 l=normalize(toLamp+lampSize*(vec3(rnd(),rnd(),rnd())-.5)); float nl=dot(n,l), nv=max(dot(n,v),.02);
    if(nl>0.){ float on=lit(p), z; if(on>0. && meet(p,l,z)==0){ vec3 h=normalize(l+v); float vh=dot(v,h);
      vec3 f=tone+(1.-tone)*pow(1.-vh,5.); vec3 spec=f*D(dot(n,h),a)*G1(nl,a)*G1(nv,a)/(4.*nl*nv);
      light+=left*min(mix(spec,tone/3.14159265,matte)*nl*lamp*on,vec3(12.)); } }
    if(rnd()<matte){ float r=sqrt(rnd()),f=6.2831853*rnd(); vec3 u=normalize(abs(n.z)<.9?cross(n,vec3(0,0,1)):cross(n,vec3(1,0,0))),w=cross(n,u); d=normalize(u*r*cos(f)+w*r*sin(f)+n*sqrt(max(0.,1.-r*r))); left*=tone; }
    else { float r1=rnd(),f=6.2831853*rnd(),c=sqrt((1.-r1)/(1.+(a*a-1.)*r1)),q=sqrt(1.-c*c); vec3 u=normalize(abs(n.z)<.9?cross(n,vec3(0,0,1)):cross(n,vec3(1,0,0))),w=cross(n,u),h=u*q*cos(f)+w*q*sin(f)+n*c;
      d=reflect(-v,h); float no=dot(n,d); if(no<=0.) break; left*=(tone+(1.-tone)*pow(1.-max(dot(v,h),0.),5.))*G1(no,a)*G1(nv,a)*max(dot(v,h),0.)/(nv*c); }
    if(max(left.x,left.y)<.003) break;
  }
  o=vec4(any(isnan(light))?vec3(0):min(light,vec3(8.)),1); }`;
// From light to screen: a soft shoulder, the ground colour as the darkest value, and a hair of dither against banding.
const SHOW = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D sum; uniform float count, gain; uniform vec3 low, high;
float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){ vec3 c=texelFetch(sum,ivec2(gl_FragCoord.xy),0).rgb/count*gain; c=c*(1.+c/9.)/(1.+c); c=mix(12.92*c,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c));
  c=low+(high-low)*c;   o=vec4(c+(hash(gl_FragCoord.xy)-.5)/255.,1); }`;

const LOOK = {
  at: [640, 320], unit: 250, wall: 0.05, slope: 0.42, cap: 0.2, markRough: 0.3, plateRough: 0.42, markMatte: 0.35, plateMatte: 0.3, markTone: 0.85, plateTone: 0.16, brush: 0.05,
  lamp: 7, lampSize: 0.05, from: [-0.62, 0.55, 0.42], beam: [-9, 9, 0.004], sky: 0.03, box: 0.5, sunk: false, pool: [0, 0, 99], cuts: 0, seed: 7, cutWidth: 0.004, depth: 0.5, samples: 400, gain: 1, low: [18, 20, 21], high: [255, 255, 255],
};
/** Draws into `canvas` (its own width and height) and is done when every sample is in. */
async function struck(canvas, look) {
  const k = { ...LOOK, ...look }, gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false }), w = canvas.width, h = canvas.height;
  if (!gl?.getExtension("EXT_color_buffer_float") || !gl.getExtension("OES_texture_float_linear")) throw new Error("This browser has no WebGL2 with float textures");
  const program = (fragment) => {
    const p = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) { const it = gl.createShader(type); gl.shaderSource(it, code); gl.compileShader(it); if (!gl.getShaderParameter(it, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(it)); gl.attachShader(p, it); }
    gl.bindAttribLocation(p, 0, "p"); gl.linkProgram(p);
    return { p, at: (name) => gl.getUniformLocation(p, name) };
  };
  const target = (tw, th, format, type, layout, filter) => {
    const t = gl.createTexture(), f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, format, tw, th, 0, layout, type, null);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f };
  };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3), edges = new Float32Array(EDGES.flatMap((e) => e.slice(0, 4))), nexts = new Float32Array(EDGES.flatMap((e) => e.slice(4)));

  const field = target(1024, 1024, gl.R32F, gl.FLOAT, gl.RED, gl.LINEAR), one = program(FIELD);
  gl.viewport(0, 0, 1024, 1024); gl.useProgram(one.p); gl.uniform4fv(one.at("edges"), edges); gl.uniform2fv(one.at("nexts"), nexts); draw();

  const sum = target(w, h, gl.RGBA32F, gl.FLOAT, gl.RGBA, gl.NEAREST), two = program(trace(k.sunk)), long = Math.hypot(...k.from), lines = scores(k.cuts, k.seed);
  gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(two.p);
  gl.uniform4fv(two.at("edges"), edges); gl.uniform2fv(two.at("nexts"), nexts); gl.uniform2f(two.at("size"), w, h); gl.uniform2fv(two.at("at"), k.at); gl.uniform3fv(two.at("toLamp"), k.from.map((x) => x / long)); gl.uniform4f(two.at("beam"), ...k.beam, 0); gl.uniform3fv(two.at("pool"), k.pool);
  for (const name of ["unit", "wall", "slope", "cap", "markRough", "plateRough", "markMatte", "plateMatte", "markTone", "plateTone", "brush", "depth", "lamp", "sky", "box", "lampSize", "cutWidth"]) gl.uniform1f(two.at(name), k[name]);
  if (lines.length) gl.uniform4fv(two.at("cuts"), new Float32Array(lines.flat()));
  gl.uniform1i(two.at("cutCount"), lines.length); gl.bindTexture(gl.TEXTURE_2D, field.t); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.getExtension("EXT_float_blend");
  const pixel = new Float32Array(4);
  for (let i = 0; i < k.samples; i++) {
    gl.uniform1ui(two.at("frame"), i); draw();
    if (i % 8 === 7) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, pixel); await new Promise((ok) => setTimeout(ok)); } // waits for the card, so that no driver gives up on one long job
  }
  gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const three = program(SHOW); gl.useProgram(three.p); gl.bindTexture(gl.TEXTURE_2D, sum.t);
  gl.uniform1f(three.at("count"), k.samples); gl.uniform1f(three.at("gain"), k.gain); gl.uniform3fv(three.at("low"), k.low.map((x) => x / 255)); gl.uniform3fv(three.at("high"), k.high.map((x) => x / 255)); draw();
  if (gl.getError()) throw new Error("The graphics card could not draw it");
}
