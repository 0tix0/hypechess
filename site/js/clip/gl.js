// Hypechess — the film studio: a chess board in three dimensions, lit and filmed (AGPL-3.0-or-later)
// Every picture is the average of several, each with the camera, the light and the moment moved a little. That is how motion blur, depth of
// field, soft shadows and smooth edges come about here, all at once. What is where at a moment is decided in film.js.
// Pieces: "A Beautiful Game" by the Academy Software Foundation, CC BY 4.0, made lighter (tools/clip/mesh.py).

// ---------- small maths: 4x4 matrices, column by column ----------
export const V = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(...a), norm: a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix: (a, b, t) => a.map((x, i) => x + (b[i] - x) * t) };
const mm = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const persp = (fy, asp, n, f, jx = 0, jy = 0) => { const t = 1 / Math.tan(fy / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[8] = jx; o[9] = jy; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; };
const lookAt = (e, a, up) => { const z = V.norm(V.sub(e, a)), x = V.norm(V.cross(up, z)), y = V.cross(z, x); return { m: new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]), x, y, z }; };
const ortho = (s, n, f) => { const o = new Float32Array(16); o[0] = o[5] = 1 / s; o[10] = 2 / (n - f); o[14] = (f + n) / (n - f); o[15] = 1; return o; };
// where a piece stands: at p, turned by yaw, tipped by tilt towards the direction dir, scaled
export function place({ p, yaw = 0, tilt = 0, dir = 0, s = 1, sy = 1, spin = null }) {
  const c = Math.cos(yaw), n = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), ax = [Math.cos(dir), 0, -Math.sin(dir)]; // the axis it tips around lies in the board
  const R = [ct + ax[0] * ax[0] * (1 - ct), ax[2] * st, ax[0] * ax[2] * (1 - ct), -ax[2] * st, ct, ax[0] * st, ax[0] * ax[2] * (1 - ct), -ax[0] * st, ct + ax[2] * ax[2] * (1 - ct)], Y = [c * s, 0, -n * s, 0, s * sy, 0, n * s, 0, c * s], M = new Float32Array(16);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i * 4 + j] = R[j] * Y[i * 3] + R[3 + j] * Y[i * 3 + 1] + R[6 + j] * Y[i * 3 + 2]; M[12] = p[0]; M[13] = p[1]; M[14] = p[2]; M[15] = 1; return M;
}

// ---------- shaders ----------
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DShadow;
`, NOISE = `
float h1(vec3 p){p=fract(p*.3183099+vec3(.1,.17,.13));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vn(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h1(i),h1(i+vec3(1,0,0)),f.x),mix(h1(i+vec3(0,1,0)),h1(i+vec3(1,1,0)),f.x),f.y),mix(mix(h1(i+vec3(0,0,1)),h1(i+vec3(1,0,1)),f.x),mix(h1(i+vec3(0,1,1)),h1(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}
`, LIGHT = `
uniform vec3 uEye,uKey,uKeyC,uAmbU,uAmbD,uLA,uLB,uFlash,uFlashC;uniform mat4 uSM;uniform sampler2DShadow uShadow;uniform vec2 uSJ;
float soft(vec2 q,vec2 a,float r){vec2 e=vec2(.03+r*.55);vec2 d=smoothstep(a+e,a-e,abs(q));return d.x*d.y;}
// the studio around the board: one big soft light above, a tall strip on either side
vec3 env(vec3 d,float r){vec3 c=mix(uAmbD,uAmbU,smoothstep(-.4,.9,d.y))*.5;
 if(d.y>.02)c+=uKeyC*.55*soft(vec2(d.x+.25,d.z-.15)/d.y,vec2(.62,.34),r);
 float k=dot(d,normalize(vec3(-1.,.25,-.35)));if(k>.02)c+=uLA*soft(vec2(dot(d,normalize(vec3(-.33,0.,.94))),d.y-.35)/k,vec2(.14,1.1),r);
 k=dot(d,normalize(vec3(1.,.25,-.45)));if(k>.02)c+=uLB*soft(vec2(dot(d,normalize(vec3(.41,0.,.91))),d.y-.35)/k,vec2(.12,1.2),r);return c;}
float lit(vec3 p,vec3 n){vec4 q=uSM*vec4(p+n*.035,1.);vec3 s=q.xyz/q.w*.5+.5;if(s.x<0.||s.y<0.||s.x>1.||s.y>1.||s.z>1.)return 1.;float t=1./2048.,v=0.;s.z-=.0012;
 v+=texture(uShadow,vec3(s.xy+uSJ*t+vec2(-.7,-.7)*t,s.z));v+=texture(uShadow,vec3(s.xy+uSJ*t+vec2(.7,-.7)*t,s.z));v+=texture(uShadow,vec3(s.xy+uSJ*t+vec2(-.7,.7)*t,s.z));v+=texture(uShadow,vec3(s.xy+uSJ*t+vec2(.7,.7)*t,s.z));return v*.25;}
float ggx(float nh,float a){float a2=a*a,d=nh*nh*(a2-1.)+1.;return a2/(3.1416*d*d);}
vec3 shade(vec3 P,vec3 N,vec3 V,vec3 base,float rough,float f0,float ao,float coat){
 vec3 L=normalize(uKey-P);float nl=max(dot(N,L),0.),nv=max(dot(N,V),.02),sh=nl>0.?lit(P,N):0.,spot=smoothstep(.80,.94,dot(-L,normalize(vec3(0.,.2,0.)-uKey)));vec3 H=normalize(L+V);float a=rough*rough+.01,nh=max(dot(N,H),0.),vh=max(dot(V,H),0.);
 float F=f0+(1.-f0)*pow(1.-vh,5.),G=.25/(mix(nl,1.,a*.5)*mix(nv,1.,a*.5)+.02);vec3 c=(base/3.1416*(1.-F)+vec3(ggx(nh,a)*F*G))*nl*sh*spot*uKeyC*5.;
 vec3 d=mix(uAmbD,uAmbU,N.y*.5+.5);d+=uLA*.05*max(dot(N,normalize(vec3(-1.,.3,-.35))),0.)+uLB*.05*max(dot(N,normalize(vec3(1.,.3,-.45))),0.);c+=base*d*ao;
 float Fv=f0+(max(1.-rough,f0)-f0)*pow(1.-nv,5.);c+=env(reflect(-V,N),rough)*Fv*mix(ao,1.,.5)*coat;
 vec3 fl=uFlash-P;float r2=dot(fl,fl);vec3 fd=fl/sqrt(r2);c+=(base+.25*pow(max(dot(N,normalize(fd+V)),0.),40.))*max(dot(N,fd),0.)*uFlashC/(1.+r2*.7);return c;}
`;
const SRC = {
  man: [`layout(location=0) in vec3 aP;layout(location=1) in vec2 aN;layout(location=2) in vec2 aT;uniform vec3 uLo;uniform float uS;uniform mat4 uM,uVP;out vec3 vP,vN,vL;out vec2 vT;
vec3 oct(vec2 e){vec3 v=vec3(e,1.-abs(e.x)-abs(e.y));if(v.z<0.)v.xy=(1.-abs(v.yx))*vec2(v.x>=0.?1.:-1.,v.y>=0.?1.:-1.);return normalize(v);}
void main(){vT=aT*2.;vL=uLo+aP*uS;vec4 w=uM*vec4(vL,1.);vP=w.xyz;vN=mat3(uM)*oct(aN);gl_Position=uVP*w;}`, null],
  shard: [`layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aC;uniform mat4 uM,uVP;uniform float uT,uPow,uDrop;uniform vec3 uHit;out vec3 vP,vN,vL;out vec2 vT;
mat3 rot(vec3 a,float t){float c=cos(t),s=sin(t),k=1.-c;return mat3(c+a.x*a.x*k,a.x*a.y*k+a.z*s,a.x*a.z*k-a.y*s,a.x*a.y*k-a.z*s,c+a.y*a.y*k,a.y*a.z*k+a.x*s,a.x*a.z*k+a.y*s,a.y*a.z*k-a.x*s,c+a.z*a.z*k);}
void main(){vT=vec2(0.);vL=aP;vec4 w=uM*vec4(aP,1.),c0=uM*vec4(aC.xyz,1.);vec3 r=fract(sin(vec3(aC.w,aC.w+3.1,aC.w+7.7)*vec3(43.7,91.3,57.1))*vec3(4375.5,2371.7,9137.1));vec3 o=c0.xyz-uHit;float d=length(o);
 vec3 v=normalize(o+(r-.5)*.9+vec3(0.,.35,0.))*(1.6+3.6*r.x)*uPow/(1.+.35*d);mat3 R=rot(normalize(r-.5),uT*(3.+13.*r.y)*uPow);vec3 c=c0.xyz+v*uT*(1.-.18*uT)+vec3(0.,-4.6*uT*uT*uDrop,0.);if(c.y<.05)c.y=.05+.0*c.y;
 vP=c+R*(w.xyz-c0.xyz);vN=R*mat3(uM)*aN;gl_Position=uVP*vec4(vP,1.);}`, null],
  manF: [`${LIGHT}${NOISE}in vec3 vP,vN,vL;in vec2 vT;uniform sampler2D uNT;uniform mat4 uM;uniform float uTexOn;uniform vec3 uBase,uBase2,uGlow;uniform vec3 uGhostC;uniform float uTwo,uRough,uF0,uMorph,uGhost,uClip,uHeat,uTime,uAmount;out vec4 o;
void main(){if(uClip>0.&&vP.y<0.)discard;vec3 N=normalize(vN),V=normalize(uEye-vP);float hid=1.;if(uTexOn>0.){vec3 t=texture(uNT,vT).rgb;vec2 e=(t.xy*255.-128.)/127.;vec3 k=vec3(e,1.-abs(e.x)-abs(e.y));if(k.z<0.)k.xy=(1.-abs(k.yx))*vec2(k.x>=0.?1.:-1.,k.y>=0.?1.:-1.);N=normalize(mat3(uM)*normalize(k));hid=t.b;}if(uTwo>0.&&dot(N,V)<0.)N=-N;vec3 b=uBase;float f0=uF0,ro=uRough,edge=0.;
 if(uMorph>0.){float n=fbm(vL*3.4)*.75+vL.y*.16,k=uMorph*1.25-.08;if(n<k)b=uBase2;edge=smoothstep(.055,0.,abs(n-k))*step(.001,uMorph)*step(uMorph,.999);}
 b*=.88+.24*fbm(vL*vec3(9.,2.,9.));float ao=mix(.32,1.,smoothstep(0.,.75,vL.y))*mix(.25,1.,hid);vec3 c=shade(vP,N,V,b,ro,f0,ao,mix(.35,1.,hid));float nv=max(dot(N,V),0.);
 if(uGhost>0.){float fr=pow(1.-nv,1.6),w=.5+.5*sin(vL.y*9.-uTime*7.+fbm(vL*3.+uTime)*5.);vec3 g=uGhostC*(fr*1.7+.10+.16*w);o=vec4(mix(c,g,uGhost),mix(1.,clamp(fr*.95+.10,0.,1.),uGhost)*uAmount);return;}
 float crack=0.;if(uHeat>0.){float n=abs(fbm(vL*5.+3.)-.47);crack=smoothstep(.045*uHeat,0.,n)*uHeat;}
 c+=uGlow*(edge*7.+crack*6.)+uGlow*pow(1.-nv,2.5)*uHeat*.9;o=vec4(c,1.);}`],
  board: [`layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;uniform mat4 uVP;out vec3 vP,vN;void main(){vP=aP;vN=aN;gl_Position=uVP*vec4(aP,1.);}`, `${LIGHT}${NOISE}in vec3 vP,vN;uniform vec3 uLight,uDark,uHiC[2];uniform vec4 uHi;uniform sampler2D uMirror,uAO;uniform vec2 uRes,uMJ;uniform float uShock;uniform vec3 uShockP;out vec4 o;
void main(){vec3 N=normalize(vN),V=normalize(uEye-vP);vec2 q=vP.xz+4.;bool in8=N.y>.5&&q.x>0.&&q.y>0.&&q.x<8.&&q.y<8.;vec3 b;float ro=.34,f0=.045,line=0.;
 if(in8){vec2 c=floor(q),f=fract(q);bool li=mod(c.x+c.y,2.)<.5;b=li?uLight:uDark;float id=h1(vec3(c,3.));vec3 g=vec3(f.x*(li?1.5:1.1)+id*9.,f.y*13.+id*31.,id*17.);b*=.84+.30*fbm(g*vec3(1.,1.,1.))+.06*vn(g*vec3(3.,5.,1.));vec2 e=min(f,1.-f);float m=min(e.x,e.y);line=smoothstep(.022,.006,m);b*=1.-.62*line;ro+=line*.4;
  vec2 bev=vec2(f.x<.5?-1.:1.,f.y<.5?-1.:1.)*smoothstep(.034,.012,e);N=normalize(N+vec3(bev.x,0.,bev.y)*.22);
  for(int i=0;i<2;i++){vec2 h=i==0?uHi.xy:uHi.zw;if(h.x>=0.&&c==h){float w=smoothstep(.0,.16,m);b=mix(b,uHiC[i],.62);b+=uHiC[i]*(1.-w)*.5;}}}
 else{b=uDark*.20*(.7+.5*fbm(vP*vec3(2.,9.,2.)));ro=.26;}
 float ao=N.y>.5?texture(uAO,(vP.xz+5.)/10.).r:1.;vec3 c=shade(vP,N,V,b,ro,f0,ao,0.);
 if(vN.y>.5){float nv=max(dot(N,V),0.),F=.035+.72*pow(1.-nv,4.2);vec2 uv=(gl_FragCoord.xy+uMJ*(6.+20.*line)*uRes.y/1920.)/uRes;vec4 m=texture(uMirror,uv);vec3 e=env(reflect(-V,N),ro*.6);c+=mix(e,m.rgb,m.a)*F*(1.-line*.7);}
 if(uShock>0.){float d=length(vP.xz-uShockP.xz);c+=vec3(1.,.55,.22)*smoothstep(.55,0.,abs(d-uShock))*exp(-uShock*.34)*2.4;}
 o=vec4(c,1.);}`],
  // fire, smoke, sparks, dust: squares that face the camera
  puff: [`layout(location=0) in vec2 aQ;layout(location=1) in vec4 iP;layout(location=2) in vec4 iC;layout(location=3) in vec4 iD;uniform mat4 uVP;uniform vec3 uX,uY,uEye;out vec2 vQ;out vec4 vC;out vec4 vD;out vec3 vP;
void main(){vQ=aQ;vC=iC;vD=iD;vec3 X=uX,Y=uY;if(iD.y>0.){vec3 dir=vec3(iD.zw,0.);vec3 d=normalize(uX*iD.z+uY*iD.w);Y=d*(1.+iD.y);X=normalize(cross(d,cross(uX,uY)));}vec3 p=iP.xyz+(X*aQ.x+Y*aQ.y)*iP.w;vP=p;gl_Position=uVP*vec4(p,1.);}`, `${NOISE}in vec2 vQ;in vec4 vC;in vec4 vD;in vec3 vP;uniform float uTime;out vec4 o;
void main(){float r=length(vQ);if(r>1.)discard;float a;vec3 c=vC.rgb;if(vD.x<.5){a=pow(1.-r,2.2);o=vec4(c*a*vC.a,0.);}
 else if(vD.x<1.5){float n=fbm(vec3(vQ*1.7+vD.z*7.,vD.w+uTime*.7));a=smoothstep(1.,.25,r+n*.75-.2)*vC.a;o=vec4(c*a*(.55+.7*n),a);}
 else{float n=fbm(vec3(vQ*2.1+vD.z*9.,vD.w+uTime*1.6)),h=clamp(1.35-r*1.25-n*.55,0.,1.);vec3 f=mix(vec3(.9,.13,.02),vec3(1.,.55,.12),smoothstep(.1,.5,h));f=mix(f,vec3(1.,.93,.7),smoothstep(.5,.95,h));a=smoothstep(.02,.35,h)*vC.a;o=vec4(f*(.25+h*h*3.4)*vC.a,a*.6);}}`],
  blob: [`layout(location=0) in vec2 aQ;layout(location=1) in vec4 iP;out vec2 vQ;out float vA;void main(){vQ=aQ;vA=iP.w;gl_Position=vec4((iP.xy+aQ*iP.z)/5.,0.,1.);}`, `in vec2 vQ;in float vA;out vec4 o;void main(){float r=length(vQ);o=vec4(vec3(1.-vA*pow(max(1.-r,0.),1.35)),1.);}`],
  sky: [`layout(location=0) in vec2 aQ;out vec2 vQ;void main(){vQ=aQ;gl_Position=vec4(aQ,.9999,1.);}`, `in vec2 vQ;uniform vec3 uBgA,uBgB;uniform vec2 uBgC;out vec4 o;void main(){float d=length((vQ-uBgC)*vec2(.62,.8));o=vec4(mix(uBgB,uBgA,exp(-d*2.4)),1.);}`],
  copy: [`layout(location=0) in vec2 aQ;out vec2 vU;void main(){vU=aQ*.5+.5;gl_Position=vec4(aQ,0.,1.);}`, `in vec2 vU;uniform sampler2D uT;uniform float uK,uMx;out vec4 o;void main(){o=min(texture(uT,vU),vec4(uMx))*uK;}`],
  blur: [null, `in vec2 vU;uniform sampler2D uT;uniform vec2 uD;uniform float uCut;out vec4 o;void main(){vec3 c=vec3(0.);float w=0.;for(int i=-6;i<=6;i++){float g=exp(-float(i*i)/14.);vec3 t=texture(uT,vU+uD*float(i)).rgb;if(uCut>0.){float l=max(t.r,max(t.g,t.b));t*=smoothstep(uCut,uCut*2.4,l);}c+=t*g;w+=g;}o=vec4(c/w,1.);}`],
  post: [null, `${NOISE}in vec2 vU;uniform sampler2D uT,uB1,uB2,uText;uniform vec2 uRes,uCen;uniform float uTime,uExp,uBloom,uCA,uZoom,uGlitch,uVig,uGrain,uSat,uCon,uInv,uDuo,uFlashA,uWarp,uWarpR,uTextOn,uTextCA,uTextGl;uniform vec3 uDuoA,uDuoB,uFlashK,uTint;out vec4 o;
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
vec3 pick(vec2 u){vec3 c=vec3(0.);if(uZoom>.001){for(int i=0;i<10;i++){float k=1.-uZoom*(float(i)+h1(vec3(gl_FragCoord.xy,uTime)))/10.;vec2 q=uCen+(u-uCen)*k;c+=texture(uT,q).rgb;}return c*.1;}return texture(uT,u).rgb;}
void main(){vec2 u=vU,asp=vec2(uRes.x/uRes.y,1.);
 if(uWarp>0.){vec2 d=(u-uCen)*asp;float l=length(d),k=l-uWarpR;u-=normalize(d+1e-5)/asp*uWarp*exp(-k*k*260.)*sign(k)*.5;}
 if(uGlitch>0.){float b=floor(u.y*(14.+26.*h1(vec3(floor(uTime*24.),1.,2.)))),n=h1(vec3(b,floor(uTime*24.),5.));if(n<uGlitch*.55)u.x+=(h1(vec3(b,floor(uTime*24.),9.))-.5)*.22*uGlitch;}
 vec2 c=u-uCen;float ca=uCA*(.35+dot(c,c)*2.4)+uGlitch*.012;vec3 x;x.r=pick(u+c*ca).r;x.g=pick(u).g;x.b=pick(u-c*ca).b;
 vec3 bl=texture(uB1,u).rgb*.6+texture(uB2,u).rgb;x+=bl*uBloom;x*=uExp*uTint;x=aces(x);float l=dot(x,vec3(.25,.6,.15));x=mix(vec3(l),x,uSat);x=mix(vec3(.5),x,uCon);x=clamp(x,0.,1.);
 l=dot(x,vec3(.3,.55,.15));x=mix(x,mix(uDuoA,uDuoB,smoothstep(.02,.72,l)),uDuo);x=mix(x,1.-x,uInv);
 vec2 vq=(vU-.5)*vec2(1.25,1.);x*=1.-uVig*smoothstep(.22,.78,length(vq));x=pow(x,vec3(1./2.2));x+=(h1(vec3(gl_FragCoord.xy*.71,fract(uTime)*61.))-.5)*uGrain;x=mix(x,uFlashK,uFlashA);
 if(uTextOn>0.){vec2 tu=vec2(vU.x,1.-vU.y);if(uTextGl>0.){float b=floor(tu.y*30.),n=h1(vec3(b,floor(uTime*30.),3.));if(n<uTextGl*.6)tu.x+=(h1(vec3(b,floor(uTime*30.),8.))-.5)*.16*uTextGl;}
  vec2 k=vec2(uTextCA,0.);vec4 a=texture(uText,tu),r=texture(uText,tu+k),b=texture(uText,tu-k);x=x*(1.-a.a)+a.rgb;if(uTextCA>0.){x.r=max(x.r*(1.-r.a)+r.r,x.r*.0+r.r*(1.-a.a)+a.r);x.b=max(x.b*(1.-b.a)+b.b,b.b*(1.-a.a)+a.b);}}
 o=vec4(x,1.);}`],
};
SRC.sign = [`layout(location=0) in vec2 aQ;uniform mat4 uM,uVP;out vec2 vU;out vec3 vP;void main(){vU=vec2(aQ.x*.5+.5,.5-aQ.y*.5);vec4 w=uM*vec4(aQ,0.,1.);vP=w.xyz;gl_Position=uVP*w;}`, `in vec2 vU;in vec3 vP;uniform sampler2D uT;uniform vec3 uC;uniform float uA,uClip;out vec4 o;void main(){if(uClip>0.&&vP.y<0.)discard;float a=texture(uT,vU).a*uA;if(a<.004)discard;o=vec4(uC*a,a);}`];
SRC.man[1] = SRC.shard[1] = SRC.manF[0]; SRC.blur[0] = SRC.post[0] = SRC.copy[0]; delete SRC.manF;
const DEEP = `out vec4 o;void main(){o=vec4(1.);}`, HAL = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export async function studio(canvas, { w = 1080, h = 1920, scale = 1, samples = 8 } = {}) {
  canvas.width = w; canvas.height = h; const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('This browser cannot draw in three dimensions.'); gl.getExtension('OES_texture_float_linear');
  const W = Math.round(w * scale / 2) * 2, H = Math.round(h * scale / 2) * 2, prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, HEAD + s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) + '\n' + s.slice(0, 300)); gl.attachShader(p, x); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = [gl.getUniformLocation(p, a.name), a.type]; } return { p, u }; };
  const P = Object.fromEntries(Object.entries(SRC).map(([k, [v, f]]) => [k, prog(v, f)])); P.manD = prog(SRC.man[0], DEEP); P.shardD = prog(SRC.shard[0], DEEP);
  let cur = null; const use = p => { cur = p; gl.useProgram(p.p); }, set = o => { for (const [k, v] of Object.entries(o)) { const u = cur.u[k]; if (!u) continue; const [l, t] = u; if (t === gl.FLOAT) gl.uniform1f(l, v); else if (t === gl.FLOAT_VEC2) gl.uniform2fv(l, v); else if (t === gl.FLOAT_VEC3) gl.uniform3fv(l, v.flat ? v.flat() : v); else if (t === gl.FLOAT_VEC4) gl.uniform4fv(l, v); else if (t === gl.FLOAT_MAT4) gl.uniformMatrix4fv(l, false, v); else gl.uniform1i(l, v); } };
  const tex = (tw, th, int, fmt, type, fil = gl.LINEAR) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, int, tw, th, 0, fmt, type, null); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, fil); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return t; };
  const target = (tw, th, deep, int = gl.RGBA16F, type = gl.HALF_FLOAT) => { const f = gl.createFramebuffer(), t = tex(tw, th, int, gl.RGBA, type); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); if (deep) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, tw, th); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); } return { f, t, w: tw, h: th }; };
  const one = target(W, H, true), sum = target(W, H, false), mir = target(W >> 1, H >> 1, true), ao = target(256, 256, false, gl.RGBA8, gl.UNSIGNED_BYTE), b1 = target(W >> 2, H >> 2, false), b1b = target(W >> 2, H >> 2, false), b2 = target(W >> 4, H >> 4, false), b2b = target(W >> 4, H >> 4, false);
  const SN = 2048, shT = tex(SN, SN, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT), shF = gl.createFramebuffer(); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.bindFramebuffer(gl.FRAMEBUFFER, shF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shT, 0); gl.drawBuffers([gl.NONE]);
  const txT = tex(w, h, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE), sgT = tex(1024, 512, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE); let sgKey = null; const bind = (i, t) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); };

  // ---------- the pieces ----------
  const raw = await (await fetch(new URL('../../clip/men.bin', import.meta.url))).arrayBuffer(), hl = new DataView(raw).getUint32(0, true), IX = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, hl))), base = 4 + hl, MEN = {}, SH = {};
  const vbo = (data, tgt = gl.ARRAY_BUFFER, how = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(tgt, b); gl.bufferData(tgt, data, how); return b; };
  for (const [k, m] of Object.entries(IX)) { const va = gl.createVertexArray(); gl.bindVertexArray(va); const st = m.uv ? 12 : 8; vbo(new Uint8Array(raw, base + m.vo, m.vn * st)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, st, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.BYTE, true, st, 6); if (m.uv) { gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, true, st, 8); } vbo(new Uint16Array(raw, base + m.io, m.n), gl.ELEMENT_ARRAY_BUFFER); MEN[k] = { va, n: m.n, lo: m.lo, s: m.s, uv: m.uv }; }
  const nt = gl.createTexture(); { const im = await createImageBitmap(await (await fetch(new URL('../../clip/knight.jpg', import.meta.url))).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); gl.bindTexture(gl.TEXTURE_2D, nt); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); im.close(); }
  // a piece in bits: triangles that belong to the same bit fly together
  function bits(k) {
    if (SH[k]) return SH[k]; const m = IX[k], st = m.uv ? 12 : 8, dv = new DataView(raw, base), I = new Uint16Array(raw, base + m.io, m.n), pos = i => [0, 1, 2].map(j => m.lo[j] + dv.getUint16(m.vo + i * st + j * 2, true) / 65535 * m.s), nor = i => { const e = [dv.getInt8(m.vo + i * st + 6) / 127, dv.getInt8(m.vo + i * st + 7) / 127]; let z = 1 - Math.abs(e[0]) - Math.abs(e[1]), [x, y] = e; if (z < 0) { const a = (1 - Math.abs(e[1])) * (e[0] >= 0 ? 1 : -1), b = (1 - Math.abs(e[0])) * (e[1] >= 0 ? 1 : -1); x = a; y = b; } return V.norm([x, y, z]); };
    const n = m.n / 3, out = new Float32Array(m.n * 10), S = []; let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, cen = t => { const a = pos(I[t * 3]), b = pos(I[t * 3 + 1]), c = pos(I[t * 3 + 2]); return [0, 1, 2].map(j => (a[j] + b[j] + c[j]) / 3); }; for (let i = 0; i < 46; i++) S.push({ c: cen(Math.floor(rnd() * n)), r: rnd() * 10 });
    for (let t = 0; t < n; t++) { const c = cen(t); let bi = 0, bd = 1e9; for (let i = 0; i < S.length; i++) { const d = (c[0] - S[i].c[0]) ** 2 + (c[1] - S[i].c[1]) ** 2 + (c[2] - S[i].c[2]) ** 2; if (d < bd) { bd = d; bi = i; } } for (let j = 0; j < 3; j++) { const i = I[t * 3 + j]; out.set([...pos(i), ...nor(i), ...S[bi].c, S[bi].r], (t * 3 + j) * 10); } }
    const va = gl.createVertexArray(); gl.bindVertexArray(va); vbo(out); for (const [l, s, o] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, 40, o); } return SH[k] = { va, n: m.n };
  }
  // ---------- the board: the top, and a frame around it ----------
  const quad = [], face = (a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) quad.push(...p, ...n); }, e = 4.42, t = -.55; face([-4, 0, 4], [4, 0, 4], [4, 0, -4], [-4, 0, -4], [0, 1, 0]);
  for (const [ax, az, bx, bz, nx, nz] of [[-1, 1, 1, 1, 0, 1], [1, 1, 1, -1, 1, 0], [1, -1, -1, -1, 0, -1], [-1, -1, -1, 1, -1, 0]]) { face([ax * e, -.02, az * e], [bx * e, -.02, bz * e], [bx * 4, 0, bz * 4], [ax * 4, 0, az * 4], [0, 1, 0]); face([ax * e, t, az * e], [bx * e, t, bz * e], [bx * e, -.02, bz * e], [ax * e, -.02, az * e], [nx, 0, nz]); }
  const bva = gl.createVertexArray(); gl.bindVertexArray(bva); vbo(new Float32Array(quad)); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  const qva = gl.createVertexArray(); gl.bindVertexArray(qva); const qb = vbo(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const MAXP = 900, pva = gl.createVertexArray(); gl.bindVertexArray(pva); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); const pb = vbo(new Float32Array(MAXP * 12), gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW); for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(1 + i, 1); }
  const ova = gl.createVertexArray(); gl.bindVertexArray(ova); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); const ob = vbo(new Float32Array(40 * 4), gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(1, 1);

  // ---------- one look at the scene ----------
  // S: { cam: { eye, at, fov, roll, focus, lens }, men: [{ k, M, mat, bits, morph … }], puffs, light …, hi: squares, post … }
  function men(S, deep, lod, ghosts) {
    for (const m of S.men) { if (!!m.ghost !== !!ghosts || (deep && m.ghost > .5)) continue; const g = m.bits ? bits(m.k) : MEN[m.k + (lod && !m.close ? '_' : '')], pr = m.bits ? (deep ? P.shardD : P.shard) : deep ? P.manD : P.man; if (cur !== pr) { use(pr); set(shared); }
      set({ uM: m.M, uLo: g.lo || [0, 0, 0], uS: g.s || 1, uTwo: m.bits ? 1 : 0, uTexOn: g.uv && !deep ? 1 : 0, uNT: 7 }); if (m.bits) set({ uT: m.bits.t, uPow: m.bits.pow ?? 1, uHit: m.bits.hit, uDrop: m.bits.drop ?? 1 }); if (!deep) { const A = S.mats[m.mat], C = S.mats[m.to ?? m.mat]; set({ uBase: A.c, uBase2: C.c, uRough: A.r, uF0: A.f, uMorph: m.morph || 0, uGhost: m.ghost || 0, uAmount: m.show ?? 1, uHeat: m.heat || 0, uGlow: m.glow || [1, .4, .1], uGhostC: m.gc || [.55, .78, 1] }); }
      gl.bindVertexArray(g.va); if (m.bits) gl.drawArrays(gl.TRIANGLES, 0, g.n); else gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0); } cur = null;
  }
  let shared = {};
  // S.sign: { key, canvas (1024 x 512), p, x, y (half its width and height as directions), c, a }
  const sign = (S, vp, clip) => { const g = S.sign; if (!g || !(g.a > 0)) return; const M = new Float32Array(16); M.set(g.x, 0); M.set(g.y, 4); M.set(V.cross(g.x, g.y), 8); M.set(g.p, 12); M[15] = 1; use(P.sign); bind(3, sgT); set({ uM: M, uVP: vp, uT: 3, uC: g.c, uA: g.a, uClip: clip }); gl.bindVertexArray(qva); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disable(gl.BLEND); gl.depthMask(true); cur = null; };
  function look(S, i, n, time) {
    const a = HAL(i + 1, 2) - .5, b = HAL(i + 1, 3) - .5, r = Math.sqrt(HAL(i + 1, 5)), q = HAL(i + 1, 7) * 6.2832, la = r * Math.cos(q), lb = r * Math.sin(q), C = S.cam, f = V.norm(V.sub(C.at, C.eye)); let up = [0, 1, 0]; if (Math.abs(f[1]) > .985) up = C.up || [0, 0, -1];
    const L0 = lookAt(C.eye, C.at, up), cr = Math.cos(C.roll || 0), sr = Math.sin(C.roll || 0), U = V.add(V.mul(L0.y, cr), V.mul(L0.x, sr)), R = V.add(V.mul(L0.x, cr), V.mul(L0.y, -sr)), F = C.focus || V.len(V.sub(C.at, C.eye)), ap = (C.lens ?? .05) * .8, eye = V.add(C.eye, V.add(V.mul(R, la * ap), V.mul(U, lb * ap))), at = V.add(C.eye, V.mul(f, F)), L = lookAt(eye, at, U), pr = persp(C.fov, w / h, .12, 90, a * 2 / W, b * 2 / H + (C.sy || 0)), VP = mm(pr, L.m);
    const kj = V.add(S.key, [la * S.soft, 0, lb * S.soft]), KL = lookAt(kj, [0, 0, 0], [0, 0, 1]), KM = mm(ortho(7.4, 1, 40), KL.m);
    // shadows
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, shF); gl.viewport(0, 0, SN, SN); gl.clear(gl.DEPTH_BUFFER_BIT); shared = { uVP: KM }; cur = null; men(S, true, true, false);
    // what is dark because a piece stands on it
    gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, ao.f); gl.viewport(0, 0, 256, 256); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); const D = []; for (const m of S.men) if (!m.bits && !(m.ghost > .5)) { const y = Math.max(0, m.M[13]); D.push(m.M[12], m.M[14], .62 + y * .5, .62 / (1 + y * 3)); } if (D.length) { use(P.blob); gl.bindVertexArray(ova); gl.bindBuffer(gl.ARRAY_BUFFER, ob); gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(D.slice(0, 160))); gl.enable(gl.BLEND); gl.blendFunc(gl.DST_COLOR, gl.ZERO); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.min(40, D.length / 4)); gl.disable(gl.BLEND); }
    bind(0, shT); bind(1, mir.t); bind(2, ao.t); bind(7, nt); const li = { uEye: eye, uKey: kj, uKeyC: S.keyC, uAmbU: S.ambU, uAmbD: S.ambD, uLA: S.rimA, uLB: S.rimB, uFlash: S.flash || [0, 1, 0], uFlashC: S.flashC || [0, 0, 0], uSM: KM, uShadow: 0, uSJ: [la * 1.6, lb * 1.6], uTime: time, uClip: 0 };
    // the board is polished: the pieces once more, upside down
    gl.enable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, mir.f); gl.viewport(0, 0, mir.w, mir.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); const FL = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); shared = { ...li, uVP: mm(VP, FL), uEye: [eye[0], -eye[1], eye[2]] }; cur = null; men(S, false, true, false); sign(S, shared.uVP, 0);
    // the picture
    gl.bindFramebuffer(gl.FRAMEBUFFER, one.f); gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthMask(false); use(P.sky); set({ uBgA: S.bgA, uBgB: S.bgB, uBgC: S.bgC || [0, .2] }); gl.bindVertexArray(qva); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.depthMask(true);
    use(P.board); set({ ...li, uVP: VP, uLight: S.squares[0], uDark: S.squares[1], uHi: S.hi || [-1, -1, -1, -1], uHiC: S.hiC || [[0, 0, 0], [0, 0, 0]], uMirror: 1, uAO: 2, uRes: [W, H], uMJ: [la, lb], uShock: S.shock || 0, uShockP: S.shockP || [0, 0, 0] }); gl.bindVertexArray(bva); gl.drawArrays(gl.TRIANGLES, 0, quad.length / 6);
    shared = { ...li, uVP: VP }; cur = null; men(S, false, false, false); sign(S, VP, 1); if (S.men.some(m => m.ghost)) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE); men(S, false, false, true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); }
    if (S.puffs && S.puffs.length) { const z = S.puffs.slice(0, MAXP), dat = new Float32Array(z.length * 12); z.sort((x, y) => V.dot(V.sub(y.p, eye), f) - V.dot(V.sub(x.p, eye), f)); z.forEach((x, k) => dat.set([...x.p, x.s, ...x.c, x.a, x.k || 0, x.long || 0, x.long ? V.dot(x.d, L.x) : x.r || 0, x.long ? V.dot(x.d, L.y) : x.q || 0], k * 12)); use(P.puff); set({ uVP: VP, uX: L.x, uY: L.y, uEye: eye, uTime: time }); gl.bindVertexArray(pva); gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, dat); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, z.length); gl.disable(gl.BLEND); gl.depthMask(true); }
    // add it to the others
    gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, sum.f); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); use(P.copy); bind(3, one.t); set({ uT: 3, uK: 1 / n, uMx: S.peak || 5 }); gl.bindVertexArray(qva); gl.drawArrays(gl.TRIANGLES, 0, 6); gl.disable(gl.BLEND);
  }
  const pass = (p, to, tx, o) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : w, to ? to.h : h); use(p); bind(3, tx); set({ uT: 3, ...o }); gl.bindVertexArray(qva); gl.drawArrays(gl.TRIANGLES, 0, 6); };
  return {
    gl, bits,
    // at(k): the scene at the k-th part of this picture (0 … 1) · text: a canvas with the words, or null
    draw(at, time, text, n = samples) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sum.f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); let S = null; { const g = at(.5).sign; if (g && g.key !== sgKey) { sgKey = g.key; bind(3, sgT); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, g.canvas); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); } } for (let i = 0; i < n; i++) { const s = at((i + .5) / n); if (i === n >> 1) S = s; look(s, i, n, time); }
      pass(P.blur, b1, sum.t, { uD: [2 / W, 0], uCut: .9 }); pass(P.blur, b1b, b1.t, { uD: [0, 4 / H], uCut: 0 }); pass(P.blur, b2, b1b.t, { uD: [10 / W, 0], uCut: 0 }); pass(P.blur, b2b, b2.t, { uD: [0, 16 / H], uCut: 0 });
      if (text) { bind(6, txT); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, text); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
      bind(4, b1b.t); bind(5, b2b.t); bind(6, txT); pass(P.post, null, sum.t, { uB1: 4, uB2: 5, uText: 6, uRes: [w, h], uCen: [.5, .5], uTime: time, uExp: 1, uBloom: .5, uCA: .004, uZoom: 0, uGlitch: 0, uVig: .55, uGrain: .05, uSat: 1.12, uCon: 1.08, uInv: 0, uDuo: 0, uDuoA: [0, 0, 0], uDuoB: [1, 1, 1], uFlashA: 0, uFlashK: [1, 1, 1], uTint: [1, 1, 1], uWarp: 0, uWarpR: 0, uTextOn: text ? 1 : 0, uTextCA: 0, uTextGl: 0, ...S.post }); return S;
    },
    end() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
  };
}
