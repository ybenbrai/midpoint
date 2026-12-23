// Live fire. One hidden WebGL canvas draws every flame on screen into a sheet once per frame,
// and each piece is then copied to its own small canvas, so flames can sit behind and in front of cards.

import { GOLD, RED, TEAL } from './flames';

export type FireKind = 'box' | 'star' | 'gem' | 'torch' | 'lines' | 'liquid';

export interface Flame {
  canvas: HTMLCanvasElement;
  kind: FireKind;
  /** As #rrggbb. */
  color: string;
  /** 0 is out, 1 is a normal burn. Changes ease in and out. */
  target: number;
  /** Sideways and upward push on the flames, for example from a card being dragged. */
  wind?: () => [number, number];
  /** For `lines`: the picture of the lines the light runs along. */
  light?: string;
  /** For `liquid`: which of the ten materials fills the bar. `target` is then how full it is. */
  material?: number;
}

/** How far flames reach from cards, slots and portraits. 1 is a big blaze. */
const SIZE = 0.75;

const FRAGMENT = `#version 300 es
precision highp float;
const float SIZE=${SIZE.toFixed(2)};
uniform vec4 area;    // where this flame is on the sheet, in pixels
uniform vec2 pad;     // canvas width and the space below the shape, in shape widths
uniform vec2 rise;    // how far the hot air has moved so far
uniform vec2 wind; uniform float time, seed, power; uniform int kind, material;
uniform vec3 deep, mid, hot; uniform sampler2D light; out vec4 o;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.54,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.48; } return s; }

float box(vec2 p,vec2 b){ vec2 q=abs(p)-b+.05; return length(max(q,0.))+min(max(q.x,q.y),0.)-.05; }
// Hollow sides for a star, bulging ones for a gem.
float star(vec2 p,vec2 b){ float k=kind==4?1.35:.72; vec2 q=pow(abs(p)/b+1e-4,vec2(k)); return (pow(q.x+q.y,1./k)-1.)*b.x*.62; }

// Light running along the glowing lines painted on the table. The picture of those lines is made by art/tables.py.
vec4 lines(vec2 uv){
  vec3 c=texture(light,uv).rgb;
  float f=uv.y>.7?0.:uv.y>.42?1.:2.; vec2 p=(uv*2.-1.)*vec2(2.5,1.4);
  float s=(p.x*.55+p.y*.4)*(f==1.?-1.:1.)-time*(.34+.07*f)+f*.37;
  float run=.1+pow(noise(vec2(s*2.4,f*9.)),3.)*2.4;
  c=min(c*run*(.75+.25*noise(vec2(p.x*9.,time*5.+f*5.))),1.);
  return vec4(c,max(c.r,max(c.g,c.b)));
}

// Distance to the nearest point and to the nearest border of a pattern of cells, and a number for the cell.
vec3 cells(vec2 p){ vec2 i=floor(p),f=fract(p); float a=9.,b=9.,id=0.;
  for(int y=-1;y<2;y++) for(int x=-1;x<2;x++){ vec2 g=vec2(x,y); float h=hash(i+g+vec2(.31,.73)); float l=length(g+vec2(h,hash(i+g+vec2(7.4,3.6)))-f); if(l<a){ b=a; a=l; id=h; } else b=min(b,l); }
  return vec3(a,b-a,id); }
// Small lights that come and go. They drift with p.
float sparks(vec2 p,float size){ vec2 i=floor(p),f=fract(p)-.5; float h=hash(i+3.); vec2 at=(vec2(h,hash(i+11.))-.5)*.6; float l=length(f-at);
  return step(.45,h)*pow(.5+.5*sin(time*(1.5+3.*h)+h*40.),3.)*(smoothstep(size,0.,l)+.35*smoothstep(size*3.,0.,l)); }
vec3 ramp(float v){ return v<.5?mix(deep,mid,smoothstep(0.,.5,v)):mix(mid,hot,smoothstep(.5,1.,v)); }

// What fills the progress bar of each rank, from left to right. One unit is the height of the bar.
vec4 liquid(vec2 uv){
  float wide=area.z/area.w, t=time; vec2 p=vec2(uv.x*wide,uv.y); vec3 c; float wave=.10, tip=.5;
  if(material==0){                                    // amber sap: thick and slow, with bubbles
    float v=fbm(vec2(p.x*.55-t*.14,p.y*1.3)+fbm(p*.6-t*.06)*1.4); c=ramp(.18+.68*v+.15*p.y);
    for(int i=0;i<3;i++){ float k=float(i); vec2 g=vec2(p.x/2.1+k*.37,0.); float n=floor(g.x), h=hash(vec2(n,k)); float l=fract(t*(.10+.08*h)+h);
      float e=length(vec2((fract(g.x)-.5)*2.1+sin(t+h*9.)*.08,p.y-l*1.3+.15)); float s=.07+.08*h; c+=hot*(.45*smoothstep(.05,.0,abs(e-s))+.12*smoothstep(s,0.,e)); }
  }else if(material==1){                              // molten copper: long glowing streaks
    float v=fbm(vec2(p.x*.5-t*.55,p.y*3.2+fbm(vec2(p.x*.8-t*.4,p.y))*1.6)); c=ramp(smoothstep(.22,.82,v)); c+=hot*sparks(vec2(p.x*1.6-t*.9,p.y*2.),.10)*.8;
  }else if(material==2){                              // mercury: bands of reflected light
    float n=fbm(vec2(p.x*.55-t*.22,p.y*.8+t*.05)); float v=.5+.5*sin((n*2.+p.y*.45)*6.); c=ramp(.20+.58*v); c+=.40*pow(v,10.);
  }else if(material==3){                              // liquid gold: soft folds and a shine that passes over
    float n=fbm(vec2(p.x*.6-t*.30,p.y*1.2)+fbm(p*.8+vec2(-t*.2,0.))); float v=.5+.5*sin(n*13.); c=ramp(.22+.55*v);
    c+=hot*(.55*exp(-pow((mod(p.x-p.y*.5-t*2.6,11.)-2.)*1.3,2.))+sparks(vec2(p.x*1.3-t*.35,p.y*2.),.12));
  }else if(material==4){                              // northern light: curtains that sway
    float n=noise(vec2(p.x*.5-t*.35,t*.25)); float v=noise(vec2(p.x*2.4+n*3.-t*.5,p.y*.35))*.65+noise(vec2(p.x*5.-t*.9,p.y*.2+3.))*.35; c=ramp(.10+.95*v*(1.1-.45*p.y)); tip=1.1; wave=.0;
  }else if(material==5){                              // crystal: facets that catch the light in turn
    vec3 f=cells(vec2(p.x*1.5-t*.12,p.y*1.6)); float v=.5+.5*sin(t*1.3+f.z*40.+p.x*.5); c=ramp(.16+.55*v*v+.18*f.x)+hot*.28*smoothstep(.09,.0,f.y);
    c+=hot*(1.1*sparks(vec2(p.x*1.2-t*.12,p.y*2.),.12)+.45*exp(-pow((mod(p.x+p.y*.7-t*3.2,13.)-2.)*1.6,2.))); wave=.0; tip=.3;
  }else if(material==6){                              // violet smoke with gold dust in it
    vec2 q=vec2(p.x*.75-t*.28,p.y*1.2); float n=fbm(q+vec2(fbm(q+t*.12),fbm(q+4.-t*.10))*1.8); c=mix(deep*.5,mid,smoothstep(.25,.72,n)); c+=mid*.6*smoothstep(.55,.85,n);
    c+=vec3(1.,.78,.32)*sparks(vec2(p.x*1.5-t*.5,p.y*2.+sin(p.x+t)*.3),.13)*1.3; tip=.9;
  }else if(material==7){                              // lava: dark crust drifting on the heat below
    vec2 q=vec2(p.x*1.05-t*.22,p.y*1.25)+(fbm(p*1.3+vec2(-t*.25,t*.1))-.5)*.7; vec3 f=cells(q); float crack=smoothstep(.34,.0,f.y); float pulse=.75+.35*sin(t*1.7+f.z*20.);
    c=mix(deep*(.22+.5*fbm(p*4.-vec2(t*.8,0.))),mid,crack*pulse); c=mix(c,hot,smoothstep(.62,1.,crack)*pulse*.9); c+=mid*.22;
  }else if(material==8){                              // spirit fire: cyan and violet tongues racing to the tip
    float n=fbm(vec2(p.x*.8-t*1.5,p.y*2.4+fbm(vec2(p.x*.7-t*.9,p.y*1.5))*2.)); float m=.5+.5*sin(p.x*.55-t*.8+n*4.);
    c=mix(deep,mix(mid,vec3(.68,.25,1.),m),smoothstep(.22,.62,n)); c=mix(c,hot,smoothstep(.60,.88,n)); tip=1.3; wave=.22;
  }else{                                              // a galaxy: clouds of colour and twinkling stars
    vec2 q=vec2(p.x*.5-t*.10,p.y*.9); float n=fbm(q+fbm(q*1.6+t*.05)*1.6), m=fbm(q*1.3+9.); c=mix(deep*.35,mid,smoothstep(.30,.80,n)); c=mix(c,vec3(1.,.36,.72),smoothstep(.50,.85,m)*.6);
    c+=hot*(1.3*sparks(vec2(p.x*1.6-t*.16,p.y*2.),.10)+.8*sparks(vec2(p.x*3.1-t*.28,p.y*3.+5.),.13)); tip=.8;
  }
  // The front: a moving surface for liquids, a soft end for light.
  float front=power*(wide+.3)+(power<.995?wave*(sin(p.y*5.+t*2.6)*.6+sin(p.y*9.-t*3.7)*.4):.3);
  float left=front-p.x; float body=smoothstep(0.,wave>0.&&wave<.2?.10:.35,left);
  c+=hot*(.75*exp(-max(left,0.)/(tip*.35))*step(power,.995));
  // Rounder: darker at the walls, with a line of light along the top.
  c*=.62+.38*smoothstep(0.,.32,uv.y)*smoothstep(1.,.80,uv.y); c+=.13*smoothstep(.10,.0,abs(uv.y-.80));
  float spill=.45*exp(-max(-left,0.)/(tip*.5))*step(.01,power); body=max(body,spill); c=mix(mid,c,smoothstep(-.02,.05,left));
  return vec4(clamp(c,0.,1.)*body,body);
}

void main(){
  vec2 uv=(gl_FragCoord.xy-area.xy)/area.zw;
  if(kind==5){ o=liquid(uv); return; }
  if(kind==3){ o=lines(uv)*min(power,1.); return; }
  float H=pad.x*area.w/area.z;                       // canvas height in shape widths
  bool pointed=kind==1||kind==4; vec2 p; vec2 b; float d, top, reach, body;
  if(kind==2){                                        // a free flame standing on a point
    p=vec2((uv.x-.5)*pad.x,uv.y*H); float t=clamp((p.y-.12)/(H*.80),0.,1.);
    float sway=(fbm(vec2(seed,p.y*1.5-rise.y*.8))-.5)*.75*t+wind.x*t*t*.4;
    float lick=fbm(vec2((p.x+sway)*4.+seed,p.y*1.9-rise.y*1.25));
    float tall=.68+.42*noise(vec2(seed*3.,time*2.6)); t/=tall;
    float w=.33*pow(max(1.-t,0.),.85)*smoothstep(-.10,.24,t+.02);
    float x=abs(p.x+sway)+(lick-.45)*.34*t; float f=smoothstep(w+.05,w*.25,x)*smoothstep(1.05,.55,t+lick*.35)*step(0.,p.y-.05);
    float core=smoothstep(w*.72,0.,x)*smoothstep(.72,.05,t); float halo=.26*exp(-length((p-vec2(0.,.42))*vec2(1.5,1.))*3.2);
    body=clamp(f+halo,0.,1.); d=1.-core; top=0.; b=vec2(.2);
    vec3 c=mix(deep,mid,smoothstep(.1,.7,f)); c=mix(c,hot,core); float edge=smoothstep(0.,.12,uv.x)*smoothstep(1.,.88,uv.x)*smoothstep(1.,.86,uv.y);
    for(int i=0;i<4;i++){ float f1=float(i), l=fract(time*(.45+.1*f1)+hash(vec2(f1,seed))); vec2 s=vec2((hash(vec2(f1+3.,seed))-.5)*.5+sin(l*7.+f1)*.09,.35+l*(H-.45));
      body+=(1.-l)*smoothstep(.035,.0,length(p-s)); }
    body=clamp(body,0.,1.)*edge*min(power,1.); o=vec4(c*body,body); return; }

  p=vec2((uv.x-.5)*pad.x, uv.y*H-pad.y); b=vec2(.5,.0);
  // Everything above the shape is flame room; the shape itself sits 'pad.y' up from the bottom edge.
  b.y=(H-pad.y-.80)*.5; p.y-=b.y;
  if(pointed) b=vec2(.55,b.y);
  // Hot air rises and is pushed around, more so the further it is from the fuel.
  float d0=max(pointed?star(p,b):box(p,b),0.);
  float far=min(d0/.3,1.6);
  vec2 roll=vec2(fbm(p*vec2(2.6,1.7)-rise*vec2(1.,.75)+seed),fbm(p*vec2(2.6,1.7)-rise*vec2(1.,.75)+seed+31.));
  vec2 q=p; q.x+=(roll.x-.5)*.40*far; q.y-=(roll.y-.5)*.22*far; q-=wind*far*.55;
  d=pointed?star(q,b):box(q,b);
  // Tall on top, licking up the sides, barely there underneath.
  float side=smoothstep(-b.y,b.y,p.y); top=pointed?smoothstep(-.1,1.,p.y/b.y):smoothstep(b.y-.12,b.y+.10,p.y);
  float surge=.16+1.5*pow(noise(vec2(p.x*4.6+seed*5.,time*1.9)),1.4)*(.5+1.*noise(vec2(p.x*1.3-seed,time*.9+9.)));
  reach=(.050+.055*side+(pointed?.13:.50)*top*surge)*mix(.35,1.,min(power,1.))*max(power,1.)*SIZE+length(wind)*.22;
  float tongues=fbm(vec2(p.x*5.2,p.y*2.3)+roll*1.5-rise*vec2(1.6,1.25)+seed*3.);
  float fall=max(d,0.)/reach;
  float heat=1.95*tongues+.12-1.05*fall;             // hottest at the fuel, torn apart by noise further out
  float flame=smoothstep(.30,.78,heat)*smoothstep(1.35,.75,fall);
  float rim=exp(-abs(d0)*42.)*(.55+.6*tongues);
  float glow=.30*exp(-d0*7.5/SIZE)*(.75+.35*roll.y);
  body=clamp(flame*(.62+.38*smoothstep(1.,.2,fall))+rim+glow,0.,1.);
  float heatc=clamp(flame*(1.05-fall)*(.15+1.1*tongues)+rim*.8,0.,1.);
  vec3 c=mix(deep,mid,smoothstep(.05,.50,heatc+.25*flame)); c=mix(c,hot,smoothstep(.52,1.0,heatc));
  // Embers break off the top and drift up.
  for(int i=0;i<7;i++){ float f=float(i), r=.34+.22*hash(vec2(f,seed+1.)), l=fract(time*r+hash(vec2(f,seed))), n=floor(time*r+hash(vec2(f,seed)));
    vec2 s=vec2((hash(vec2(f+n,seed+4.))-.5)*b.x*2.+sin(l*6.+f*2.)*.07,b.y*(pointed?.3:.9)+l*.72*SIZE)+wind*l*.6;
    float e=(1.-l)*smoothstep(0.,.1,l)*(smoothstep(.022,.004,length(p-s))+.22*smoothstep(.075,.0,length(p-s))); body+=e; c=mix(c,hot,clamp(e*1.4,0.,1.)); }
  vec2 rimout=smoothstep(vec2(0.),vec2(.10,.06),uv)*smoothstep(vec2(1.),vec2(.90,.90),uv);
  body=clamp(body,0.,1.)*rimout.x*rimout.y*min(power*1.4,1.);
  o=vec4(c*body,body);
}`;

type RGB = [number, number, number];
type Stops = [RGB, RGB, RGB];
/** Edge, body and core of the flame. These three were tuned by eye; other colours are worked out from the body. */
const stops = new Map<string, Stops>([
  [TEAL, [[0, 0.3, 0.46], [0.04, 0.8, 0.88], [0.86, 1, 0.98]]],
  [GOLD, [[0.62, 0.17, 0], [1, 0.62, 0.12], [1, 0.97, 0.76]]],
  [RED, [[0.5, 0, 0.06], [1, 0.2, 0.17], [1, 0.87, 0.7]]],
]);
/** Dark, middle and bright colour of what fills each rank's bar, in the order of RANKS. */
const MATERIALS: Stops[] = [
  [[0.3, 0.1, 0.01], [0.86, 0.45, 0.06], [1, 0.85, 0.42]],
  [[0.32, 0.06, 0.02], [0.9, 0.36, 0.13], [1, 0.8, 0.55]],
  [[0.16, 0.2, 0.28], [0.58, 0.66, 0.76], [0.97, 0.99, 1]],
  [[0.45, 0.2, 0], [0.96, 0.66, 0.1], [1, 0.95, 0.65]],
  [[0.01, 0.2, 0.26], [0.16, 0.74, 0.76], [0.85, 1, 0.98]],
  [[0.1, 0.22, 0.6], [0.4, 0.68, 1], [0.94, 0.98, 1]],
  [[0.17, 0.03, 0.36], [0.55, 0.2, 0.92], [0.9, 0.74, 1]],
  [[0.3, 0.03, 0], [1, 0.33, 0.03], [1, 0.88, 0.4]],
  [[0.04, 0.09, 0.4], [0.08, 0.72, 0.95], [0.88, 0.98, 1]],
  [[0.1, 0.04, 0.34], [0.4, 0.2, 0.92], [1, 0.95, 0.86]],
];
function stopsOf(color: string): Stops {
  const known = stops.get(color);
  if (known) return known;
  // The other player's colour comes from the server, so it may not be a colour at all.
  if (!/^#[0-9a-f]{6}$/i.test(color)) return stops.get(TEAL)!;
  const mid = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255) as RGB;
  const made: Stops = [mid.map((v) => v ** 1.4 * 0.5) as RGB, mid, mid.map((v) => 0.8 + v * 0.2) as RGB];
  stops.set(color, made);
  return made;
}
const KIND: Record<FireKind, number> = { box: 0, star: 1, torch: 2, lines: 3, gem: 4, liquid: 5 };
/** Matches the canvas sizes in index.css. */
const PAD: Record<FireKind, [number, number]> = { box: [1.9, 0.3], star: [1.9, 0.3], gem: [1.9, 0.3], torch: [1, 0], lines: [1, 0], liquid: [1, 0] };
const SHEET = 1024;

interface Lit extends Flame { power: number; rise: [number, number]; wx: number; wy: number; seed: number; blank: boolean; fit: () => void }
interface Gpu { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; at: Record<string, WebGLUniformLocation | null>; lights: Map<string, WebGLTexture> }

const flames = new Set<Lit>();
let gpu: Gpu | null | undefined;
let frame = 0;
let then = 0;
let still = false;
/** 0: everything. 1: coarser flames, no light along the table. 2: a plain glow. */
let thrift = 0;
let slow = 0;
let enabled = true;
let seen = 0;
/** Set once we know the fire isn't what makes this device slow, so there is no point dimming it. */
let innocent = false;

/** Fire must never cost anyone a playable game, so it backs off when frames keep arriving late. */
function pace(step: number) {
  if (innocent || step > 1000 || ++seen < 30) return; // the tab was hidden, or the table is still loading
  slow = slow * 0.95 + step * 0.05;
  if (slow < 30) return;
  thrift++;
  if (thrift === 2) acquit(slow);
  seen = 0;
  slow = 0;
  for (const f of flames) f.fit();
}

/** With the fire out, are frames any faster? If not, something else is slow, and the fire comes back. */
function acquit(before: number) {
  let count = 0;
  let from = 0;
  const probe = (now: number) => {
    if (++count === 10) from = now;
    if (count < 40) return void requestAnimationFrame(probe);
    if ((now - from) / 30 < before * 0.7) return;
    innocent = true;
    thrift = 1;
    for (const f of flames) if (f.canvas.parentElement) f.canvas.parentElement.style.boxShadow = '';
    wake();
  };
  requestAnimationFrame(probe);
}

function build(canvas: HTMLCanvasElement): Gpu | null {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false, depth: false, failIfMajorPerformanceCaveat: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0,1);}'], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.error('Fire shader failed', gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s)).join('\n'));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.SCISSOR_TEST);
  const at = Object.fromEntries(['area', 'pad', 'rise', 'wind', 'time', 'seed', 'power', 'kind', 'material', 'deep', 'mid', 'hot'].map((n) => [n, gl.getUniformLocation(program, n)]));
  return { canvas, gl, at, lights: new Map() };
}

/** Dark until the picture has loaded. */
function bindLight({ gl, lights }: Gpu, src: string) {
  const known = lights.get(src);
  if (known) return gl.bindTexture(gl.TEXTURE_2D, known);
  const texture = gl.createTexture();
  lights.set(src, texture);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const image = new Image();
  image.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    wake();
  };
  image.src = src;
}

function start(): Gpu | null {
  const canvas = document.createElement('canvas');
  canvas.width = SHEET;
  canvas.height = SHEET;
  // Phones can take the GPU away while the app is in the background.
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gpu = null; wake(); });
  canvas.addEventListener('webglcontextrestored', () => { gpu = build(canvas); for (const f of flames) if (f.canvas.parentElement) f.canvas.parentElement.style.boxShadow = ''; wake(); });
  return build(canvas);
}

/** Without a GPU, playable cards still need to stand out, so they get a steady glow. */
function plainGlow() {
  for (const f of flames) {
    if (!f.blank) f.canvas.getContext('2d')!.clearRect(0, 0, f.canvas.width, f.canvas.height);
    f.blank = true;
    delete f.canvas.dataset.live; // the plain filling underneath shows again
    if (f.kind !== 'box') continue;
    const [r, g, b] = stopsOf(f.color)[1].map((v) => Math.round(v * 255));
    f.canvas.parentElement!.style.boxShadow = f.target ? `0 0 0 2px rgb(${r} ${g} ${b}), 0 0 18px rgb(${r} ${g} ${b})` : '';
  }
}

function draw(now: number) {
  frame = 0;
  const step = now - then;
  // 60 frames a second is plenty, even on faster screens.
  if (step < 11 && !still) return wake();
  then = now;
  const dt = still ? 1 : Math.min(0.05, step / 1000);
  if (!still) pace(step);
  if (gpu === undefined) gpu = start();
  if (!gpu || thrift > 1 || !enabled) return plainGlow();
  const { canvas: sheet, gl, at } = gpu;

  // Pack the burning flames onto the sheet in rows.
  const placed: { f: Lit; x: number; y: number; w: number; h: number }[] = [];
  let x = 0;
  let y = 0;
  let row = 0;
  for (const f of flames) {
    const target = f.kind === 'lines' && thrift ? 0 : f.target;
    f.power += (target - f.power) * Math.min(1, dt * (f.kind === 'liquid' ? 2.4 : target > f.power ? 7 : 11));
    const { width: w, height: h } = f.canvas;
    if (f.power < 0.02 && target === 0) {
      if (!f.blank) f.canvas.getContext('2d')!.clearRect(0, 0, w, h);
      f.blank = true;
      f.power = 0;
      continue;
    }
    if (w < 2 || h < 2) continue;
    if (x + w > sheet.width) { x = 0; y += row; row = 0; }
    placed.push({ f, x, y, w, h });
    x += w;
    row = Math.max(row, h);
  }
  const needW = Math.max(SHEET, ...placed.map((p) => p.w));
  if (needW > sheet.width) sheet.width = needW;
  if (y + row > sheet.height) sheet.height = y + row;

  for (const { f, x, y, w, h } of placed) {
    const [tx, ty] = still ? [0, 0] : (f.wind?.() ?? [0, 0]);
    f.wx += (tx - f.wx) * Math.min(1, dt * 9);
    f.wy += (ty - f.wy) * Math.min(1, dt * 9);
    f.rise[0] += f.wx * dt * 1.5;
    f.rise[1] += (1.55 + f.wy) * dt;
    const bottom = sheet.height - y - h;
    gl.viewport(x, bottom, w, h);
    gl.scissor(x, bottom, w, h);
    gl.uniform4f(at.area!, x, bottom, w, h);
    gl.uniform2f(at.pad!, ...PAD[f.kind]);
    gl.uniform2f(at.rise!, f.rise[0], f.rise[1]);
    gl.uniform2f(at.wind!, f.wx, f.wy);
    gl.uniform1f(at.time!, (now / 1000) % 3600);
    gl.uniform1f(at.seed!, f.seed);
    gl.uniform1f(at.power!, f.power);
    gl.uniform1i(at.kind!, KIND[f.kind]);
    if (f.light) bindLight(gpu, f.light);
    gl.uniform1i(at.material!, f.material ?? 0);
    const [deep, mid, hot] = f.material === undefined ? stopsOf(f.color) : MATERIALS[f.material]!;
    gl.uniform3f(at.deep!, ...deep);
    gl.uniform3f(at.mid!, ...mid);
    gl.uniform3f(at.hot!, ...hot);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  for (const { f, x, y, w, h } of placed) {
    const g = f.canvas.getContext('2d')!;
    g.globalCompositeOperation = 'copy';
    g.drawImage(sheet, x, y, w, h, 0, 0, w, h);
    f.blank = false;
    if (f.kind === 'liquid') f.canvas.dataset.live = '';
  }
  if (placed.length && !still) wake();
}

/** The player's choice in Settings. */
export function setFireEnabled(on: boolean) {
  if (on === enabled) return;
  enabled = on;
  for (const f of flames) if (f.canvas.parentElement) f.canvas.parentElement.style.boxShadow = '';
  wake();
}

/** Starts drawing if nothing is. It stops by itself once every flame is out. */
function wake() {
  if (!frame) frame = requestAnimationFrame(draw);
}

/** Lights a flame. Returns a way to change it and a way to remove it. */
export function ignite(flame: Flame, reduced: boolean) {
  still = reduced;
  // Fire is soft, so it doesn't need the screen's full resolution. The table light has a fixed size.
  const fit = () => {
    if (flame.kind === 'lines') return;
    const scale = Math.min(devicePixelRatio, 1.5) * (flame.kind === 'torch' || flame.kind === 'liquid' ? 1 : 0.85) * (thrift ? 0.5 : 1);
    flame.canvas.width = Math.min(SHEET, Math.round(flame.canvas.offsetWidth * scale));
    flame.canvas.height = Math.min(SHEET, Math.round(flame.canvas.offsetHeight * scale));
  };
  const lit: Lit = { ...flame, power: 0, rise: [0, Math.random() * 40], wx: 0, wy: 0, seed: Math.random() * 20, blank: true, fit };
  flames.add(lit);
  const size = new ResizeObserver(() => { fit(); wake(); });
  size.observe(flame.canvas);
  return {
    set(change: Partial<Pick<Flame, 'target' | 'color' | 'wind'>>) { Object.assign(lit, change); wake(); },
    out() { flames.delete(lit); size.disconnect(); },
  };
}
