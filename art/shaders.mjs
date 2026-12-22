// Original artwork for the table, written as fragment shaders. `npm run art` renders it to public/art.
const COMMON = `#version 300 es
precision highp float;
uniform vec2 res; uniform float variant; out vec4 o;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
float soft(vec2 p){ return .6*noise(p)+.28*noise(p*2.1+7.)+.12*noise(p*4.3+3.); }
// A dark studio: cool overhead strip lights, a dim warm fill.
vec3 env(vec3 d){
  float strip=smoothstep(.10,.0,abs(d.y-.42+.12*d.x))*1.5+smoothstep(.05,.0,abs(d.y-.12-.3*d.x))*.6+smoothstep(.12,.0,abs(d.x+.62))*.5;
  return vec3(.55,.75,.95)*strip+vec3(.10,.14,.20)*max(d.y+.3,0.)+vec3(.16,.06,.05)*max(-d.y,0.);
}
vec3 tone(vec3 c){ c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14); return pow(clamp(c,0.,1.),vec3(1./2.2)); }
`;

export const TABLE = COMMON + `
// Broad, soft lights: hard-edged ones look blotchy on sculpted lacquer.
vec3 glossy(vec3 d){ float a=(d.y-.46+.1*d.x)/.17, b=(d.y-.02-.3*d.x)/.10; return vec3(.55,.75,.95)*(.60*pow(exp(-a*a),1.6)+.10*exp(-b*b))+vec3(.010,.016,.026); }
float bend(vec2 p){ return p.y+.012*p.x*p.x; }
float arcUp(vec2 p){ return 3.285-length(p-vec2(-.25,3.675)); }   // positive above the upper neon tube
float arcLow(vec2 p){ return 4.6-length(p-vec2(-.05,-5.08)); }     // positive below the lower tubes
float bandUp(vec2 p){ float a=arcUp(p); float w=.17+.09*smoothstep(-.6,2.2,p.x)+.05*smoothstep(-.8,-2.2,p.x); return min(a-.035,w-a); }
float bandMid(vec2 p){ float y=bend(p); return max(min(y-.115,.225-y),min(-y-.165,.33+y)); }
float bandLow(vec2 p){ float a=arcLow(p); return min(a-.17-.05*p.x*p.x,1.3-a); }
float seams(vec2 p){ // panel cuts across the crimson parts
  float s=1.;
  s=min(s,abs(p.x-.72+.35*(p.y-.6))+step(p.y,.3)); s=min(s,abs(p.x+.95-.5*(p.y-.5))+step(p.y,.3));
  s=min(s,abs(p.x-.82-.25*(p.y+.8))+step(-.45,p.y)); s=min(s,abs(p.x+.78+.3*(p.y+.8))+step(-.45,p.y));
  return s; }
float crimson(vec2 p){ return max(bandUp(p),max(bandMid(p),bandLow(p))); }
float field(vec2 p){ vec2 q=p*.9+vec2(3.1,7.7); q+=1.1*vec2(soft(q*.9),soft(q*.9+9.)); return soft(q*.8+2.); }
float along(vec2 p){ return bandUp(p)>=crimson(p)-1e-5?atan(p.x+.25,3.675-p.y)*3.2:bandLow(p)>=crimson(p)-1e-5?atan(p.x+.05,p.y+5.08)*4.5:p.x; }
// A row of thread just inside the edge of every leather panel.
float stitch(vec2 p,float c){ float t=fract(along(p)*24.); return smoothstep(.0045,.0020,abs(c-.034))*smoothstep(.08,.16,t)*smoothstep(.78,.70,t); }
// Sculpted relief: raised lines following a warped field, like tooled leather.
float height(vec2 p){
  float c=crimson(p), h=0.; float f=field(p);
  float ridge=abs(fract(f*8.)-.5)*2.; float where=smoothstep(.40,.60,soft(p*1.5+20.));
  float ridge2=abs(fract(f*26.)-.5)*2.;
  h+=.022*smoothstep(.62,1.,ridge)*(.15+where)+.0035*smoothstep(.3,1.,ridge2)*smoothstep(.55,.7,soft(p*1.2+3.))+.16*f+.0010*fbm(p*22.);
  float e=clamp(c/.05,0.,1.); float pillow=.055*sqrt(1.-(1.-e)*(1.-e))+.030*soft(p*vec2(1.6,4.)+5.);
  pillow+=.0030*smoothstep(.35,.75,soft(p*46.))*smoothstep(.03,.06,c);   // pebbled leather
  float qa=abs(fract((p.x+p.y*1.25)*1.7)-.5), qb=abs(fract((p.x-p.y*1.25)*1.7)-.5); // quilting on the broad near panel
  pillow-=.022*smoothstep(.055,.0,min(qa,qb))*smoothstep(.06,.10,bandLow(p));
  pillow+=.010*stitch(p,c);
  pillow-=.012*smoothstep(.006,.0,seams(p)); pillow+=.0006*fbm(p*vec2(30.,60.));
  h=mix(h,h*.1+pillow+.04,smoothstep(-.004,.008,c));
  h-=.05*smoothstep(.12,.06,abs(bend(p)+.025));
  return h; }
float tube(float d,float w){ return w/(abs(d)+w*.4); }
void main(){
  vec2 p=(gl_FragCoord.xy/res*2.-1.)*vec2(2.4,1.5); vec2 e=vec2(.0022,0);
  float h=height(p); vec3 n=normalize(vec3(height(p-e.xy)-height(p+e.xy),height(p-e.yx)-height(p+e.yx),2.*e.x*.9));
  float c=crimson(p), red=smoothstep(-.002,.004,c);
  vec3 v=normalize(vec3(-p.x*.12,-p.y*.12-.42,1.)); vec3 r=reflect(-v,n);
  float mott=soft(p*vec2(2.2,3.)+4.), fine=fbm(p*vec2(30.,60.));
  vec3 base=mix(vec3(.004,.008,.014),vec3(.008,.017,.027),soft(p*2.));
  vec3 lac=mix(vec3(.050,.007,.010),vec3(.185,.030,.036),mott*mott*1.3);
  vec3 alb=mix(base,lac,red);
  float trim=smoothstep(-.001,.002,c)*smoothstep(.0135,.0105,c); float brushed=.55+.6*noise(vec2(along(p)*9.,c*2600.)); // gold piping
  alb=mix(alb,vec3(.42,.27,.09)*brushed,trim); alb=mix(alb,vec3(.62,.46,.22),stitch(p,c)*red);
  float fres=.05+.95*pow(1.-max(dot(n,v),0.),5.);
  vec3 spec=mix(vec3(.050,.080,.105),vec3(.27,.125,.13),red); spec=mix(spec,vec3(1.15,.80,.38)*brushed,trim);
  vec3 col=alb*(.35+1.1*max(dot(n,normalize(vec3(-.35,.75,.6))),0.));
  col+=glossy(r)*(spec*.8+fres*.25)*(.7+.4*fine);
  vec3 l=normalize(vec3(.35,.55,.55)); col+=spec*pow(max(dot(r,l),0.),38.)*.9; col+=spec*pow(max(dot(r,normalize(vec3(-.6,.25,.6))),0.),18.)*.35;
  // Neon tubes, and the light they spill on everything near them.
  float y=bend(p); vec3 blue=vec3(.03,.28,1.), cyan=vec3(.10,.62,1.);
  float a=arcUp(p), b=arcLow(p);
  float fadeU=.45+.55*smoothstep(.2,1.4,abs(p.x+.1)), flow=.55+.45*noise(vec2(p.x*2.2,3.));
  float n1=tube(a,.0042)*fadeU, n2=(tube(y+.145,.0034)+.55*tube(y+.030,.0018)+.45*tube(y+.062,.0016)+.25*tube(y-.055,.0012));
  float n3=(tube(b,.0026)+.7*tube(b-.030-.01*p.x,.0020)+.5*tube(b-.052+.012*p.x,.0016))*flow*smoothstep(.25,.75,abs(p.x));
  col+=(blue*(n1*.42+n2*.30+n3*.34)+cyan*(pow(n1,2.2)*.13+pow(n2,2.2)*.05+pow(n3,2.2)*.09));
  float spill=exp(-abs(a)*11.)*fadeU+.42*exp(-abs(y+.10)*20.)+.7*exp(-abs(b-.02)*11.)*flow;
  col+=blue*spill*(.10+1.3*pow(max(dot(n,normalize(vec3(0.,sign(-a)*.7,.5))),0.),3.)*(spec+.1))*.55;
  // One warm lamp overhead, falling away to a dark room.
  float lamp=exp(-dot(p*vec2(.62,.95),p*vec2(.62,.95))*1.1); col*=mix(vec3(.62,.66,.74),vec3(1.42,1.20,.98),lamp); col+=vec3(.030,.017,.007)*lamp;
  col*=1.-.62*smoothstep(1.0,2.4,length(p*vec2(.85,1.2)));
  o=vec4(tone(col*.66),1.); }`;

export const STAR = COMMON + `
// Four concave arcs meeting at the tips.
float star(vec2 p,float a,float b){ p=abs(p); float k=1.12; vec2 m=vec2(a,b)*.5; vec2 nn=normalize(vec2(b,a)); vec2 c=m+nn*k; float R=length(c-vec2(a,0.)); return min(length(p-c)-R,min(a-p.x,b-p.y)); }
float H(vec2 p){ float d=star(p,.47,.98); float x=clamp(d/.075,0.,1.);
  float h=.12*(x<.42?x/.42:1.-(x-.42)*.9);
  h+=.03*smoothstep(.02,.03,d-.085)-.028*smoothstep(.0,.01,d-.125)+.022*smoothstep(.0,.01,d-.150)-.03*smoothstep(0.,.01,d-.185);
  return h; }
void main(){
  vec2 p=(gl_FragCoord.xy/res*2.-1.)*vec2(.6,1.1); float d=star(p,.47,.98); vec2 e=vec2(.003,0);
  vec3 n=normalize(vec3(H(p-e.xy)-H(p+e.xy),H(p-e.yx)-H(p+e.yx),2.*e.x*1.1));
  vec3 v=normalize(vec3(0.,-.35,1.)), r=reflect(-v,n); float rim=smoothstep(.088,.080,d);
  vec3 steel=vec3(.20,.31,.36)*(.55+.6*fbm(p*vec2(22.,7.)));
  vec3 col=mix(vec3(.006,.016,.022),steel*(.25+.9*max(dot(n,normalize(vec3(-.55,.6,.5))),0.)),rim);
  col+=env(r)*mix(vec3(.10),vec3(.75,.95,1.),rim)*.85;
  col+=mix(.08,1.6,rim)*vec3(.75,.93,1.)*pow(max(dot(r,normalize(vec3(-.5,.45,.7))),0.),16.);
  float gilt=smoothstep(.0,.004,d)*smoothstep(.026,.018,d), br=.6+.6*noise(vec2(p.x*9.,p.y*240.)); col=mix(col,vec3(.78,.53,.20)*br*(.45+.9*max(dot(n,normalize(vec3(-.55,.6,.5))),0.))+vec3(1.,.8,.45)*env(r)*.5,gilt);
  float inner=smoothstep(.09,.1,d), l1=.0000060/(pow(abs(d-.118),2.)+.0000060), l2=.0000045/(pow(abs(d-.172),2.)+.0000045);
  float on=variant; vec3 teal=mix(vec3(.02,.30,.38),vec3(.12,.72,1.),on);
  col+=teal*inner*(l1*(1.+1.6*on)+l2*(.8+.5*on)+.05); col+=on*inner*vec3(.04,.38,.62)*(.03+.95*exp(-abs(d-.118)*46.));
  float shape=smoothstep(-.003,.004,d);
  float halo=on*.55*exp(-max(-d,0.)*16.)*(1.-shape), shade=(1.-on)*.0+.55*exp(-max(-star(p+vec2(-.012,.03),.47,.98),0.)*30.)*(1.-shape);
  vec3 glow=vec3(.15,.75,1.); float A=max(shape,max(halo,shade));
  vec3 rgb=mix(mix(vec3(0),glow,halo/max(halo+shade,1e-3)),tone(col*1.3),shape);
  float edge=smoothstep(1.,.86,max(abs(p.x)/.6,abs(p.y)/1.1)); o=vec4(rgb*A*mix(edge,1.,shape),A*mix(edge,1.,shape)); }`;

const MARCH = COMMON + `
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
float sm(float a,float b,float k){ float h=clamp(.5+.5*(b-a)/k,0.,1.); return mix(b,a,h)-k*h*(1.-h); }
float ell(vec3 p,vec3 r){ float k=length(p/r); return k*(k-1.)/length(p/(r*r)); }
float cap(vec3 p,vec3 a,vec3 b,float r1,float r2){ vec3 pa=p-a,ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h)-mix(r1,r2,h); }
float box(vec3 p,vec3 b,float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
vec2 mn(vec2 a,vec2 b){ return a.x<b.x?a:b; }
vec2 map(vec3 p);
vec3 nor(vec3 p){ vec2 e=vec2(.0012,0); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x)); }
vec2 march(vec3 ro,vec3 rd){ float t=0.; for(int i=0;i<160;i++){ vec2 h=map(ro+rd*t); if(h.x<.0008) return vec2(t,h.y); t+=h.x*.7; if(t>9.) break; } return vec2(-1.,0.); }
float ao(vec3 p,vec3 n){ float s=0.; for(int i=1;i<6;i++){ float d=float(i)*.045; s+=(d-map(p+n*d).x)/float(i); } return clamp(1.-2.2*s,0.,1.); }
`;

// Two original masks. variant 0: bronze helm with a cyan visor. variant 1: the House, pale and horned.
export const MASK = MARCH + `
vec2 map(vec3 p){ vec3 q=vec3(abs(p.x),p.y,p.z); vec2 d; float slit;
  float sh=sm(ell(q-vec3(.55,-1.12,-.1),vec3(.62,.34,.42)),cap(p,vec3(0.,-1.,-.1),vec3(0.,-.4,-.05),.24,.2),.1);
  if(variant<.5){
    float hd=ell(p-vec3(0.,.12,0.),vec3(.46,.62,.52)); hd=sm(hd,ell(p-vec3(0.,-.32,.16),vec3(.26,.30,.34)),.12);
    float crest=max(ell(p-vec3(0.,.42,-.05),vec3(.075,.66,.62)),-ell(p-vec3(0.,.1,0.),vec3(.4,.55,.45)));
    float cheek=cap(q,vec3(.40,.22,.12),vec3(.20,-.42,.42),.10,.035); float brow=cap(q,vec3(.04,.12,.54),vec3(.44,.34,.22),.05,.045); float wing=cap(q,vec3(.42,.28,-.05),vec3(.66,.86,-.3),.10,.012);
    hd=min(sm(hd,min(cheek,min(brow,wing)),.05),crest); slit=max(ell(q-vec3(.17,.045,.44),vec3(.17,.035,.16)),-1.); d=mn(vec2(hd,1.),vec2(slit,2.));
    float pl=ell(q-vec3(.62,-.86,.02),vec3(.44,.26,.38)); d=mn(d,vec2(min(sh,pl),3.));
  } else {
    float hd=ell(p-vec3(0.,.10,0.),vec3(.42,.60,.44)); hd=sm(hd,cap(p,vec3(0.,-.2,.22),vec3(0.,-.62,.36),.18,.04),.14);
    float horn=min(cap(q,vec3(.26,.5,.05),vec3(.62,.84,-.02),.12,.08),cap(q,vec3(.62,.84,-.02),vec3(.52,1.22,.12),.08,.01)); float ridge=cap(p,vec3(0.,.66,.22),vec3(0.,.05,.50),.05,.025);
    float eye=ell(q-vec3(.18,.10,.37),vec3(.13,.055,.12)); hd=max(hd,-eye); hd=sm(hd,ridge,.04); d=mn(vec2(hd,4.),vec2(horn,5.)); d=mn(d,vec2(ell(q-vec3(.18,.09,.30),vec3(.10,.035,.08)),2.));
    for(int i=0;i<3;i++){ float f=float(i); d=mn(d,vec2(cap(q,vec3(.36,-.1-f*.16,.12),vec3(.58+f*.05,-.16-f*.24,-.1),.06,.012),5.)); } d=mn(d,vec2(sh,5.)); }
  return d; }
void main(){ vec2 u=gl_FragCoord.xy/res*2.-1.; float s=variant<.5?1.:-1.; vec3 ro=vec3(1.5*s,.35,4.2); vec3 f=normalize(vec3(0.,-.02,0.)-ro), r=normalize(cross(f,vec3(0,1,0))), up=cross(r,f);
  vec3 rd=normalize(f*3.3+u.x*r+u.y*up); vec2 h=march(ro,rd); float fog=fbm(u*2.+variant*7.);
  vec3 bg=variant<.5?mix(vec3(.02,.03,.05),vec3(.42,.16,.09),smoothstep(.9,-.7,u.y+fog*.8)):mix(vec3(.05,.01,.02),vec3(.05,.10,.17),fog); vec3 col=bg*.55; vec3 lamp=variant<.5?vec3(.1,.75,1.):vec3(1.,.12,.16);
  if(h.x>0.){ vec3 p=ro+rd*h.x,n=nor(p); n=normalize(n+.10*(vec3(fbm(p.xy*14.),fbm(p.yz*14.),fbm(p.zx*14.))-.5)); vec3 q=reflect(rd,n); float k=ao(p,n);
    vec3 m=h.y<1.5?vec3(.46,.30,.17):h.y<3.5?vec3(.10,.12,.15):h.y<4.5?vec3(.72,.64,.58):vec3(.30,.035,.05); float gl=h.y>3.5&&h.y<4.5?.35:1.1;
    if(h.y>1.5&&h.y<2.5) col=lamp*2.2+.4; else { float key=max(dot(n,normalize(vec3(-.7*s,.8,.7))),0.); col=m*(.06+.9*key)*k+mix(vec3(.3),m*1.6,.6)*env(q)*gl*k; col+=lamp*.75*pow(1.-max(dot(n,-rd),0.),3.)*max(.2,n.x*s*-1.+.4); col+=m*pow(max(dot(q,normalize(vec3(-.5*s,.7,.6))),0.),20.)*1.4*k; } }
  col*=1.-.35*dot(u,u)*.6; o=vec4(tone(col*.85),1.); }`;

export const IMAGES = [
  { name: 'table', shader: TABLE, size: [2720, 1700], variant: 0, type: 'webp' },
  { name: 'star', shader: STAR, size: [240, 440], variant: 0 }, { name: 'star-lit', shader: STAR, size: [240, 440], variant: 1 },
  { name: 'mask-you', shader: MASK, size: [320, 320], variant: 0 }, { name: 'mask-house', shader: MASK, size: [320, 320], variant: 1 },
];
