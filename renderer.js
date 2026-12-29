/* WebGL2 renderer. Every pixel is a light ray, followed backwards from the camera through the
   Kerr metric with 4th-order Runge-Kutta steps (same equations as physics.js), then:
   accumulate -> bloom -> tone map. */
var GLSL = (() => {
  const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.); }`;

  const TRACE = `
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
uniform vec2 uRes, uJit;
uniform vec3 uCam;                 // camera, Kerr-Schild Cartesian
uniform vec4 uE0, uE1, uE2, uE3;   // camera frame, covariant: velocity, right, up, forward
uniform float uTan, uA, uSig, uM, uRp, uRi, uRmin, uRcap, uFar, uT0, uStep, uSeed, uDop, uPix;
uniform int uSteps, uMode, uSky, uRings;
uniform float uRin, uRout, uTpk, uRef, uTurb, uTau, uThick, uPer;
uniform vec4 uStar;                // cylinder radius, phase, angular speed, size
uniform vec2 uStarT;               // temperature, u^t
uniform vec3 uRg;                  // guide rings: ISCO, photon orbit with the spin, against it
uniform sampler2D uLut, uImg;
uniform sampler3D uNoise;
out vec4 outc;

float hash1(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; return float(v.x>>8)*(1./16777216.); }
vec4 hash4(uvec4 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.w; v.y+=v.z*v.x; v.z+=v.x*v.y; v.w+=v.y*v.z; v^=v>>16u;
  v.x+=v.y*v.w; v.y+=v.z*v.x; v.z+=v.x*v.y; v.w+=v.y*v.z; return vec4(v>>8u)*(1./16777216.); }

// ---- spacetime
float gR;
void deriv(vec3 x, vec3 p, float pt, out vec3 v, out vec3 dp, out float dt){
  float a2=uA*uA, b=dot(x,x)-a2, D=sqrt(b*b+4.*a2*x.z*x.z), r2=max(.5*(b+D),1e-7), r=sqrt(r2), S=r2+a2, f=uM*2.*r/D, sa=uSig*uA;
  float xp=dot(x.xy,p.xy), num=r*xp+sa*(x.y*p.x-x.x*p.y);
  float k=num/S+x.z*p.z/r-uSig*pt, fk=f*k;
  vec3 l=vec3((r*x.xy+sa*vec2(x.y,-x.x))/S, x.z/r);
  vec3 dr=vec3(r*x.xy, S*x.z/r)/D;
  vec3 df=(2.*uM*dr-f*(2.*b*x+vec3(0.,0.,4.*a2*x.z))/D)/D;
  dt=-pt+uSig*fk;
  v=p-fk*l;
  dp=.5*k*k*df+fk*(dr*(xp/S-2.*r*num/(S*S)-x.z*p.z/r2)+vec3((r*p.xy+sa*vec2(-p.y,p.x))/S, p.z/r));
  gR=r;
}
float psi(float r){ return uA/(uRp-uRi)*log(abs((r-uRp)/(r-uRi))); }
float tau(float r){ return 2./(uRp-uRi)*(uRp*log(abs(r-uRp))-(uRi>1e-6?uRi*log(abs(r-uRi)):0.)); }

// ---- colour
vec4 lut(float T){ float u=log(clamp(T,400.,2e5)/400.)/6.2146081; return textureLod(uLut,vec2((u*511.+.5)/512.,.25),0.); }
vec3 planck(float T, float ref){ vec4 c=lut(T); return c.rgb*exp(clamp(c.a-ref,-60.,6.)); }
float profile(float r){ float s=sqrt(clamp((r-uRin)/(uRout-uRin),0.,1.)); return textureLod(uLut,vec2((s*511.+.5)/512.,.75),0.).r; }
vec3 shiftmap(float g){ float x=clamp(log2(max(g,.01)),-1.,1.); vec3 n=vec3(.62,.6,.58);
  return x<0.?mix(n,vec3(.62,.03,.015),pow(-x,.75)):mix(n,vec3(.02,.13,.8),pow(x,.75)); }

// ---- gas
float noise(vec3 p){ vec3 i=floor(p), f=p-i; f=f*f*(3.-2.*f); return textureLod(uNoise,(i+f+.5)/64.,0.).r; }
float fbm(vec3 p, int n){ float s=0., w=.5, t=0.; for(int i=0;i<n;i++){ s+=w*noise(p); t+=w; w*=.56; p=p*2.07+vec3(3.1,7.7,1.3); } return s/t; }
// Turbulence carried round by the orbiting gas. Two copies, half a cycle apart, are cross-faded so
// that the shear between neighbouring orbits never winds the pattern up without limit.
float gas(float r, float ph, float t, float z, int oct){
  float om=1./(r*sqrt(r)+uA), q=t/uPer, s=0., w2=0.;
  for(int i=0;i<2;i++){
    float c=q+.5*float(i), k=floor(c), fr=c-k, w=1.-abs(2.*fr-1.), an=ph-om*(fr+.35)*uPer, sd=mod(k,16.)*3.7+float(i)*31.3;
    vec3 p=vec3(cos(an)*1.5,sin(an)*1.5,log(r)*9.+sd)+z*vec3(.35,.2,.5);
    float n=fbm(p,oct);
    s+=w*(n-.5); w2+=w*w;
  }
  float n=.5+s/sqrt(w2);
  return clamp(pow(max(n,0.)*1.75,3.2),0.,4.);
}

// ---- sky
const mat3 GAL=mat3(-.939,-.280,.200, .003,.575,.818, -.344,.769,-.539); // columns: galactic centre, sideways, pole
vec3 stars(vec3 d, float fw, float g){
  vec3 ad=abs(d), q; uint face;
  if(ad.x>=ad.y&&ad.x>=ad.z){ q=vec3(d.y,d.z,d.x); face=0u; } else if(ad.y>=ad.z){ q=vec3(d.x,d.z,d.y); face=2u; } else { q=vec3(d.x,d.y,d.z); face=4u; }
  if(q.z<0.) face+=1u;
  vec2 uv=q.xy/abs(q.z); vec3 col=vec3(0.);
  float s0=max(uPix*.75,.00045);
  for(int L=0;L<3;L++){
    float N=L==0?17.:L==1?52.:140., cell=2./N;
    vec2 c=(uv*.5+.5)*N, ic=floor(c);
    vec4 h=hash4(uvec4(uvec2(ic),face,uint(L)));
    float amp=(L==0?.42:L==1?.075:.026)*pow(max(h.x,.0015),-.8);
    vec4 h2=hash4(uvec4(uvec2(ic)+977u,face,uint(L)+9u));
    if(h2.x>(L==0?.45:L==1?.55:.7)) continue;
    vec2 sp=((ic+.25+.5*h.yz)/N)*2.-1.;
    vec3 sd=normalize(vec3(sp,1.)); vec3 pd=normalize(vec3(uv,1.));
    float s=max(s0,fw*.6), lim=cell*.075, fade=clamp(2.-s/lim,0.,1.); s=min(s,lim);
    float e=dot(pd-sd,pd-sd)/(2.*s*s);
    if(e>14.||fade<=0.) continue;
    float T=mix(3200.,13000.,h.w*h.w*h.w+.18*h2.y); vec4 a=lut(T), b=lut(T*g);
    col+=b.rgb*exp(clamp(b.a-a.a,-20.,3.5))*amp*exp(-e)*fade*min((s0*s0)/(s*s),1.);
  }
  return col;
}
vec3 milky(vec3 d, float g){
  vec3 q=d*GAL; float b=q.z, c=.5+.5*q.x;
  vec3 p=q*2.3+4.; float n1=fbm(p,4), n2=fbm(q*7.+n1*1.6+9.,5), n3=fbm(q*22.+20.,3);
  float w=.05+.09*c*c, band=exp(-b*b/(2.*w*w))*(.25+.75*c);
  float core=exp(-(b*b*42.+(1.-q.x)*9.));
  float cloud=band*mix(.45,1.35,smoothstep(.3,.72,n2))*(.75+.5*n3)+core*(.5+.9*n2);
  float lane=smoothstep(.44,.66,.55*n2+.45*fbm(vec3(q.xy*5.,b*17.)+31.,4))*exp(-b*b/(.0032+.004*c));
  cloud*=(1.-.92*lane*smoothstep(.0,.25,c))*(.55+.9*n3);
  vec3 tint=mix(vec3(.62,.74,1.),vec3(1.,.80,.58),clamp(core*1.3+c*.45,0.,1.));
  vec3 col=tint*cloud*.12+vec3(.75,.22,.3)*band*pow(max(n1*n3*2.2-.42,0.),2.)*.5+vec3(.0022,.0026,.0042);
  vec4 A=lut(5600.), B=lut(5600.*g);
  return col*(B.rgb/max(A.rgb,.01))*exp(clamp(B.a-A.a,-20.,3.5));
}
vec3 grid(vec3 d, float fw){
  float lo=atan(d.y,d.x), la=asin(clamp(d.z,-1.,1.)), st=radians(15.);
  float cw=max(cos(la),.02), w=max(fw*.9,.0035);
  float a=abs(fract(lo/st+.5)-.5)*st*cw, b=abs(fract(la/st+.5)-.5)*st;
  float ln=max(smoothstep(w*1.6,w*.4,a),smoothstep(w*1.6,w*.4,b))*clamp(.02/w,0.,1.);
  vec3 q=lo<0.?(la<0.?vec3(.10,.23,.62):vec3(.62,.12,.10)):(la<0.?vec3(.60,.42,.06):vec3(.07,.42,.25));
  float chk=mod(floor(lo/st)+floor(la/st),2.);
  return q*(.28+.16*chk)+ln*.5;
}
vec3 sky(vec3 d, float fw, float g){
  if(uSky==4) return vec3(0.);
  if(uSky==2) return grid(d,fw);
  if(uSky==3){ vec2 sz=vec2(textureSize(uImg,0)); vec2 uv=vec2(fract(.5-atan(d.y,d.x)*.15915494),acos(clamp(d.z,-1.,1.))*.31830989);
    vec3 c=textureLod(uImg,uv,max(log2(max(fw,1e-6)*sz.y*.31830989),0.)).rgb; c=pow(c,vec3(2.2)); vec4 A=lut(5600.),B=lut(5600.*g);
    return c*(B.rgb/max(A.rgb,.01))*exp(clamp(B.a-A.a,-20.,3.5)); }
  vec3 c=stars(d,fw,g);
  if(uSky==0) c+=milky(d,g);
  return c;
}

// ---- disk
// photon energy in the gas frame, for gas on circular orbits; the camera frame has energy 1
float gasEnergy(vec3 X, vec3 P, float pt, float r){
  float s=sqrt(r), om=1./(r*s+uA), ut=(1.+uA/(r*s))/sqrt(max(1.-3./r+2.*uA/(r*s),1e-4));
  return ut*(pt+om*(X.x*P.y-X.y*P.x));
}
vec3 emit(float T, float g, float r){
  if(uMode==1) return shiftmap(g);
  if(uMode==2) return vec3(g*g*g*pow(uRin/r,1.6)*2.);
  return planck(T*(uDop>.5?g:1.),uRef);
}
float edges(float r){ return smoothstep(uRout,uRout*.72,r); }
void crossDisk(vec3 X, vec3 P, float pt, float t, inout vec3 col, inout float tr){
  float r=sqrt(max(dot(X.xy,X.xy)-uA*uA,0.));
  if(uRings==1){ // guide rings lie in the equatorial plane and are bent like everything else
    float w=.012*r+.8*uPix*abs(t);
    vec3 e=vec3(exp(-pow((r-uRg.x)/w,2.)),exp(-pow((r-uRg.y)/w,2.)),exp(-pow((r-uRg.z)/w,2.)));
    col+=tr*(e.x*vec3(.9,.9,.85)+e.y*vec3(.12,.45,1.4)+e.z*vec3(1.4,.2,.1))*1.4;
  }
#if DISK==1
  if(r<=uRin||r>=uRout) return;
  float en=gasEnergy(X,P,pt,r), g=1./max(en,1e-3), mu=clamp(abs(P.z)*g,.04,1.);
  float ph=atan(X.y,X.x)-atan(uSig*uA,r)-uSig*psi(r), tb=uT0+t-uSig*tau(r);
  float d=mix(1.,gas(r,ph,tb,0.,5),uTurb)*edges(r);
  float T=uTpk*profile(r);
  if(uMode==2){ col+=tr*emit(T,g,r)*d*min(1./mu,4.)*.5; return; }
  float al=1.-exp(-uTau*d/mu);
  if(uMode==1){ al=edges(r)*.97; col+=tr*al*emit(T,g,r)*mix(1.,clamp(.7+.3*d,.6,1.2),uTurb); }
  else col+=tr*al*emit(T,g,r)*mix(1.,.45+.55*d,uTurb);
  tr*=1.-al;
#endif
}

void main(){
  vec2 uv=((gl_FragCoord.xy+uJit)/uRes*2.-1.)*vec2(uRes.x/uRes.y,1.)*uTan;
  vec3 n=normalize(vec3(uv,1.));
  vec4 P4=-uE0+n.x*uE1+n.y*uE2+n.z*uE3;
  float pt=P4.x, t=0., tr=1., rnd=hash1(uvec3(uvec2(gl_FragCoord.xy),uint(uSeed)));
  vec3 p=P4.yzw, x=uCam, col=vec3(0.), dir=vec3(0.), v, dp; float dt; int fate=0;
  deriv(x,p,pt,v,dp,dt); float r=gR;
#if STAR
  vec3 c0=vec3(cos(uStar.y),sin(uStar.y),0.)*uStar.x;
#endif
  // Camera inside the horizon: light with the wrong sign of this conserved quantity never was outside.
  if(uM>.5&&r<uRp&&-pt*(uRp*uRp+uA*uA)-uA*(x.x*p.y-x.y*p.x)>0.) fate=1;
  for(int i=0;i<600;i++){
    if(i>=uSteps||fate==1) break;
    if(r<uRmin){ fate=1; break; }
    // Below the innermost light orbit nothing that heads inwards can turn round again.
    bool inward=r*r*dot(x.xy,v.xy)+(r*r+uA*uA)*x.z*v.z<0.;
    if(uM>.5&&inward&&r<uRcap){ fate=1; break; }
    float sp=length(v);
    if(r>uFar&&dot(x,v)>0.){ fate=2; dir=v/sp; break; }
    float len=uStep*r*(1.+1.4*smoothstep(12.,70.,r));
    if(uSig>0.&&inward) len=min(len,max(.35*(r-uRp),.004*r)); // in this chart it piles up at the horizon
#if DISK==2
    { float H=uThick*r, dz=abs(x.z)-3.*H; if(r<uRout*1.15&&r>uRin*.8) len=min(len,max(dz*.8,.42*H)); }
#endif
#if STAR
    len=min(len,max(.45*(distance(x,c0)-uStar.w),.3*uStar.w));
#endif
#if DISK==2
    if(i==0) len*=.4+.6*rnd; else len*=.88+.24*fract(rnd+float(i)*.618034);
#endif
    // The second limit matters near the horizon, where light can almost stand still in these coordinates
    // while its momentum changes fast.
    float h=min(len/sp,.3*length(p)/max(length(dp),1e-12));
    vec3 v2,v3,v4,a2,a3,a4; float d2,d3,d4;
    deriv(x+.5*h*v,p+.5*h*dp,pt,v2,a2,d2);
    deriv(x+.5*h*v2,p+.5*h*a2,pt,v3,a3,d3);
    deriv(x+h*v3,p+h*a3,pt,v4,a4,d4);
    vec3 x1=x+h/6.*(v+2.*v2+2.*v3+v4), p1=p+h/6.*(dp+2.*a2+2.*a3+a4);
    float t1=t+h/6.*(dt+2.*d2+2.*d3+d4);
    vec3 w1,b1; float dt1; deriv(x1,p1,pt,w1,b1,dt1); float r1=gR;

    float sStar=2.;
#if STAR
    float ph1=uStar.y+uStar.z*t1; vec3 c1=vec3(cos(ph1),sin(ph1),0.)*uStar.x;
    vec3 q0=x-c0, dq=(x1-c1)-q0; float A=dot(dq,dq), B=dot(q0,dq), Cc=dot(q0,q0)-uStar.w*uStar.w, disc=B*B-A*Cc;
    if(disc>0.){ float s=(-B-sqrt(disc))/A; if(s>=0.&&s<=1.) sStar=s; }
#endif
    if((x.z<0.)!=(x1.z<0.)){ // equator crossed: locate it on the cubic through both ends of the step
      float s=x.z/(x.z-x1.z), z0=x.z, z1=x1.z, m0=h*v.z, m1=h*w1.z;
      for(int k=0;k<2;k++){ float u=1.-s;
        float zz=(1.+2.*s)*u*u*z0+s*u*u*m0+s*s*(3.-2.*s)*z1-s*s*u*m1;
        float dz=6.*s*u*(z1-z0)+u*(1.-3.*s)*m0+s*(3.*s-2.)*m1;
        if(abs(dz)>1e-9) s=clamp(s-zz/dz,0.,1.); }
      if(s<sStar){ float u=1.-s, a=(1.+2.*s)*u*u, b=s*u*u, c=s*s*(3.-2.*s), d=-s*s*u;
        crossDisk(a*x+b*h*v+c*x1+d*h*w1, a*p+b*h*dp+c*p1+d*h*b1, pt, mix(t,t1,s), col, tr); }
    }
#if DISK==2
    { vec3 X=.5*(x+x1)+.125*h*(v-w1), Pm=.5*(p+p1); float rm=.5*(r+r1), H=uThick*rm, zn=X.z/H;
      if(rm>uRin&&rm<uRout&&abs(zn)<3.2){
        float en=gasEnergy(X,Pm,pt,rm), g=1./max(en,1e-3), ph=atan(X.y,X.x)-atan(uSig*uA,rm)-uSig*psi(rm), tb=uT0+.5*(t+t1)-uSig*tau(rm);
        float d=exp(-.5*zn*zn)*mix(1.,gas(rm,ph,tb,zn,4),uTurb)*edges(rm)*smoothstep(uRin,uRin*1.12,rm);
        float dl=en*h*min(sStar,1.), T=uTpk*profile(rm);
        if(uMode==2) col+=tr*emit(T,g,rm)*d*dl/H*.5;
        else { float al=1.-exp(-uTau*d*dl/(H*2.5066)); col+=tr*al*emit(T,g,rm)*(uMode==1?1.:mix(1.,.6+.4*min(d,2.),uTurb)); tr*=1.-al; }
      } }
#endif
#if STAR
    if(sStar<=1.){ vec3 X=mix(x,x1,sStar), c=mix(c0,c1,sStar), Pm=mix(p,p1,sStar), nn=normalize(X-c);
      float g=1./max(uStarT.y*(pt+uStar.z*(X.x*Pm.y-X.y*Pm.x)),1e-3), mu=max(-dot(nn,normalize(v)),0.);
      float gr=.9+.25*fbm(nn*5.+3.,4);
      if(uMode==1) col+=tr*shiftmap(g)*(.4+.6*mu);
      else if(uMode==0) col+=tr*planck(uStarT.x*(uDop>.5?g:1.),uRef)*(.35+.65*mu)*gr*.5;
      fate=1; break; }
    c0=c1;
#endif
    if(tr<.004){ fate=1; break; }
    x=x1; p=p1; t=t1; v=w1; dp=b1; dt=dt1; r=r1;
  }
  // footprint of this pixel on the sky, for antialiasing the lensed stars
  float fw=clamp(max(length(dFdx(dir)),length(dFdy(dir))),uPix*.2,.5);
  if(fate==2&&uMode!=2) col+=tr*sky(dir,fw,uDop>.5?1./max(pt,1e-3):1.)*(uMode==1?.35:1.);
  if(!(dot(col,vec3(1.))<1e9)) col=vec3(0.);
  outc=vec4(min(col,vec3(60.)),1.);
}`;

  const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D uTex, uTex2; uniform vec2 uPx; out vec4 o;
`;
  const DOWN = HEAD + `uniform vec2 uOut;
void main(){ vec2 u=gl_FragCoord.xy*uOut; vec2 p=uPx; // uPx: texel of the source
  vec3 a=textureLod(uTex,u+p*vec2(-2,2),0.).rgb,b=textureLod(uTex,u+p*vec2(0,2),0.).rgb,c=textureLod(uTex,u+p*vec2(2,2),0.).rgb;
  vec3 d=textureLod(uTex,u+p*vec2(-2,0),0.).rgb,e=textureLod(uTex,u,0.).rgb,f=textureLod(uTex,u+p*vec2(2,0),0.).rgb;
  vec3 g=textureLod(uTex,u+p*vec2(-2,-2),0.).rgb,h=textureLod(uTex,u+p*vec2(0,-2),0.).rgb,i=textureLod(uTex,u+p*vec2(2,-2),0.).rgb;
  vec3 j=textureLod(uTex,u+p*vec2(-1,1),0.).rgb,k=textureLod(uTex,u+p,0.).rgb,l=textureLod(uTex,u-p,0.).rgb,m=textureLod(uTex,u+p*vec2(1,-1),0.).rgb;
  o=vec4(e*.125+(a+c+g+i)*.03125+(b+d+f+h)*.0625+(j+k+l+m)*.125,1.); }`;
  const UP = HEAD + `uniform vec2 uOut; uniform float uW;
void main(){ vec2 u=gl_FragCoord.xy*uOut, p=uPx; vec3 s=textureLod(uTex,u,0.).rgb*4.;
  s+=(textureLod(uTex,u+vec2(p.x,0),0.).rgb+textureLod(uTex,u-vec2(p.x,0),0.).rgb+textureLod(uTex,u+vec2(0,p.y),0.).rgb+textureLod(uTex,u-vec2(0,p.y),0.).rgb)*2.;
  s+=textureLod(uTex,u+p,0.).rgb+textureLod(uTex,u-p,0.).rgb+textureLod(uTex,u+vec2(p.x,-p.y),0.).rgb+textureLod(uTex,u+vec2(-p.x,p.y),0.).rgb;
  o=vec4(s/16.*uW,1.); }`;
  const BLUR = HEAD + `uniform vec2 uDir; uniform float uS;
void main(){ vec2 u=gl_FragCoord.xy*uPx; vec3 s=vec3(0.); float w=0.; for(int i=-24;i<=24;i++){ float k=exp(-.5*float(i*i)/(uS*uS)); s+=k*textureLod(uTex,u+uDir*float(i),0.).rgb; w+=k; } o=vec4(s/w,1.); }`;
  const FINAL = HEAD + `uniform float uExp, uBloom, uGlow, uSeed; uniform int uMode;
vec3 aces(vec3 x){ return clamp(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0.,1.); }
vec3 enc(vec3 c){ return mix(12.92*c,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c)); }
float rnd(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; return float(v.x>>8)*(1./16777216.); }
void main(){ vec2 u=gl_FragCoord.xy*uPx; vec3 c;
  if(uMode==2){ float v=textureLod(uTex2,u,0.).r*uExp; v=1.-exp(-v); c=clamp(vec3(2.*v,2.*v-.5,2.*v-1.),0.,1.); }
  else { c=textureLod(uTex,u,0.).rgb; vec3 b=textureLod(uTex2,u,0.).rgb;
    if(uMode==1) c=enc(clamp(c,0.,1.)); else c=enc(aces(mix(c,b*uGlow,uBloom)*uExp*.8)); }
  c+=(rnd(uvec3(uvec2(gl_FragCoord.xy),uint(uSeed)))-.5)/255.;
  o=vec4(c,1.); }`;
  return { VERT, TRACE, DOWN, UP, BLUR, FINAL };
})();

function createRenderer(canvas) {
  'use strict';
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return { error: 'This browser has no WebGL2, which the simulator needs. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration switched on.' };

  let ext, timer, programs, tex, fb, vao, lost = false, accum = null, chain = [], blurT = [];
  let scale = .5, count = 0, cooldown = 0, gpuMs = 0, query = null, queryPixels = 0, perPixel = 0, seed = 0, lastKey = '', profileKey = '';
  let pbo = null, fence = null, meterSize = 0, userImage = null, current = null, stillScale = 0, lastFrameAt = 0, frameGap = 16;
  const api = { error: null, gl, stats: {} };

  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const program = fs => {
    const p = gl.createProgram(), v = shader(gl.VERTEX_SHADER, GLSL.VERT), f = shader(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v); gl.attachShader(p, f); gl.linkProgram(p);
    const o = { p, u: null, done: false, failed: null };
    o.ready = wait => {
      if (o.done) return !o.failed;
      if (!wait && ext && !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) return false;
      o.done = true;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { if (!gl.isContextLost()) { o.failed = gl.getShaderInfoLog(f) || gl.getProgramInfoLog(p) || 'link failed'; console.error(o.failed); api.error = 'The graphics driver could not build the ray tracer: ' + o.failed.slice(0, 300); } return false; }
      o.u = {};
      for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) { const a = gl.getActiveUniform(p, i); o.u[a.name] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
      return true;
    };
    return o;
  };
  const set = (prog, vals) => {
    gl.useProgram(prog.p);
    for (const k in vals) {
      const u = prog.u[k]; if (!u) continue; const v = vals[k];
      switch (u.type) {
        case gl.FLOAT: gl.uniform1f(u.at, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.at, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.at, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.at, v); break;
        default: gl.uniform1i(u.at, v);
      }
    }
  };
  const texture = (w, h) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const target = (w, h) => {
    const t = { w, h, t: texture(w, h), f: gl.createFramebuffer() };
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.t, 0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return t;
  };
  const drop = t => { if (t) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); } };
  const bind = (unit, kind, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind, t); };
  const draw = (t, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); };

  const uploadImage = () => {
    gl.bindTexture(gl.TEXTURE_2D, tex.img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    if (userImage) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, userImage);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };

  const init = () => {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) { api.error = 'This graphics chip cannot render to high-range colour buffers, which the simulator needs.'; return; }
    ext = gl.getExtension('KHR_parallel_shader_compile');
    timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    programs = { trace: {}, down: program(GLSL.DOWN), up: program(GLSL.UP), blur: program(GLSL.BLUR), final: program(GLSL.FINAL) };
    tex = { lut: gl.createTexture(), noise: gl.createTexture(), img: gl.createTexture() };
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.DITHER);
    accum = null; chain = []; blurT = []; query = null; current = null; pbo = null; fence = null; profileKey = ''; lastKey = ''; count = 0;
    // 64^3 lattice of random values; trilinear filtering turns it into smooth value noise
    const N = 64, d = new Uint8Array(N ** 3); let s = 0x9e3779b9;
    for (let i = 0; i < d.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = s >>> 24; }
    gl.bindTexture(gl.TEXTURE_3D, tex.noise);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, N, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, d);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    uploadImage();
  };

  // row 0: blackbody colour against temperature. row 1: disk temperature / peak against radius.
  const bbRow = new Float32Array(512 * 4);
  for (let i = 0; i < 512; i++) { const b = BH.blackbody(400 * Math.exp(6.2146081 * i / 511)); bbRow.set([...b.rgb, b.lnY], i * 4); }
  const uploadProfile = (a, rin, rout) => {
    const key = a + '/' + rin + '/' + rout; if (key === profileKey) return; profileKey = key;
    const d = new Float32Array(512 * 8); d.set(bbRow);
    const pk = BH.diskPeak(a).flux;
    for (let i = 0; i < 512; i++) { const s = i / 511, r = rin + s * s * (rout - rin); d[2048 + i * 4] = Math.min((BH.diskFlux(r, a) / pk) ** .25, 1); }
    gl.bindTexture(gl.TEXTURE_2D, tex.lut);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 512, 2, 0, gl.RGBA, gl.FLOAT, d);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  };

  const buffers = (w, h) => {
    if (accum && accum.w === w && accum.h === h) return;
    drop(accum); chain.forEach(drop); blurT.forEach(drop); blurT = [];
    accum = target(w, h); chain = []; count = 0;
    for (let i = 0, x = w, y = h; i < 7; i++) { x = Math.max(x >> 1, 1); y = Math.max(y >> 1, 1); if (Math.min(x, y) < 4) break; chain.push(target(x, y)); }
  };

  const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

  /* p: { uniforms, disk (0|1|2), star (bool), key (changes when the picture must restart),
          live (time is running), force (draw even if finished), quality, exposure, bloom, mode, beam (blur sigma / height) } */
  api.frame = p => {
    if (lost || api.error) return false;
    const now = performance.now(); frameGap += (Math.min(now - lastFrameAt, 400) - frameGap) * .1; lastFrameAt = now;
    if (query && timer && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) { gpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6; perPixel = gpuMs / queryPixels; }
      gl.deleteQuery(query); query = null;
    }
    const want = p.disk + '' + +p.star;
    if (!programs.trace[want]) programs.trace[want] = program(`#version 300 es\n#define DISK ${p.disk}\n#define STAR ${+p.star}\n` + GLSL.TRACE);
    const helpers = [programs.down, programs.up, programs.blur, programs.final].every(q => q.ready());
    if (programs.trace[want].ready() && current !== programs.trace[want]) { current = programs.trace[want]; lastKey = ''; } // never blend two variants
    if (!current || !helpers) return false;
    uploadProfile(p.uniforms.uA, p.uniforms.uRin, p.uniforms.uRout);

    // resolution: a fixed share, or whatever keeps the frame rate up
    const W = canvas.width, H = canvas.height, fixed = { low: .4, medium: .65, high: 1, ultra: 1 }[p.quality];
    const still = !p.live && p.key === lastKey;
    let sc = fixed || scale;
    if (!fixed && !still && cooldown-- <= 0) {
      const ms = perPixel ? perPixel * W * H * scale * scale : frameGap > 22 ? frameGap : frameGap < 18 ? 6 : 11;
      if (ms > 15 || ms < 7.5) {
        const next = Math.min(1, Math.max(.3, scale * Math.min(1.35, Math.max(.6, Math.sqrt(11 / ms)))));
        if (Math.abs(next - scale) > .045) { scale = sc = next; }
        cooldown = 30;
      }
    }
    if (!still) stillScale = 0;
    else if (!fixed) sc = stillScale = stillScale || (perPixel ? Math.min(1, Math.max(scale, Math.sqrt(120 / (perPixel * W * H)))) : Math.max(scale, .8)); // sharpen a still picture, once
    const w = Math.max(16, Math.round(W * sc)), h = Math.max(16, Math.round(H * sc));
    buffers(w, h);
    if (p.key !== lastKey) { count = 0; lastKey = p.key; }
    if (!p.live && count >= 64 && !p.force) return true; // finished picture

    seed = (seed + 1) % 4096;
    const alpha = p.live ? Math.max(1 / (count + 1), .22) : 1 / (count + 1), k = seed % 64 + 1;
    const U = Object.assign({}, p.uniforms, {
      uRes: [w, h], uJit: [halton(k, 2) - .5, halton(k, 3) - .5], uSeed: seed, uPix: 2 * p.uniforms.uTan / h, uMode: p.mode,
      uLut: 0, uImg: 1, uNoise: 2,
      uStep: { low: .19, medium: .15, high: .11, ultra: .07 }[p.quality] || .13,
      uSteps: { low: 200, medium: 280, high: 380, ultra: 600 }[p.quality] || 320,
    });
    set(current, U);
    bind(0, gl.TEXTURE_2D, tex.lut); bind(1, gl.TEXTURE_2D, tex.img); bind(2, gl.TEXTURE_3D, tex.noise);
    gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, alpha); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    const timed = timer && !query;
    if (timed) { query = gl.createQuery(); queryPixels = w * h; gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
    draw(accum, w, h);
    if (timed) gl.endQuery(timer.TIME_ELAPSED_EXT);
    gl.disable(gl.BLEND);
    count++;

    // glow: shrink step by step, then add back up
    set(programs.down, { uTex: 0 });
    let src = accum;
    for (const t of chain) { set(programs.down, { uPx: [1 / src.w, 1 / src.h], uOut: [1 / t.w, 1 / t.h] }); bind(0, gl.TEXTURE_2D, src.t); draw(t, t.w, t.h); src = t; }
    let second = chain[0];
    if (p.mode === 2) {
      const px = Math.max(p.beam * h, 1), lv = Math.min(chain.length - 1, Math.max(0, Math.floor(Math.log2(px / 7)))), s = chain[lv];
      if (!blurT[0] || blurT[0].w !== s.w || blurT[0].h !== s.h) { blurT.forEach(drop); blurT = [target(s.w, s.h), target(s.w, s.h)]; }
      const sg = Math.min(px / 2 ** (lv + 1), 9);
      set(programs.blur, { uTex: 0, uPx: [1 / s.w, 1 / s.h], uS: sg, uDir: [1 / s.w, 0] }); bind(0, gl.TEXTURE_2D, s.t); draw(blurT[0], s.w, s.h);
      set(programs.blur, { uDir: [0, 1 / s.h] }); bind(0, gl.TEXTURE_2D, blurT[0].t); draw(blurT[1], s.w, s.h);
      second = blurT[1];
    } else {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = chain.length - 2; i >= 0; i--) {
        const s = chain[i + 1], t = chain[i];
        set(programs.up, { uTex: 0, uPx: [1 / s.w, 1 / s.h], uOut: [1 / t.w, 1 / t.h], uW: .9 }); bind(0, gl.TEXTURE_2D, s.t); draw(t, t.w, t.h);
      }
      gl.disable(gl.BLEND);
    }
    // the chain now holds a weighted sum of blurred copies; uGlow turns it back into an average
    const glow = .1 / (1 - .9 ** chain.length);
    set(programs.final, { uTex: 0, uTex2: 1, uPx: [1 / W, 1 / H], uExp: p.exposure, uBloom: p.bloom, uGlow: glow, uSeed: seed, uMode: p.mode });
    bind(0, gl.TEXTURE_2D, accum.t); bind(1, gl.TEXTURE_2D, second.t);
    draw(null, W, H);
    api.stats = { scale: sc, w, h, gpuMs, count };
    return true;
  };

  // mean brightness of the picture, read back without stalling; used to adapt the exposure in free fall
  api.meter = () => {
    const t = chain[chain.length - 1]; if (!t) return null; let mean = null;
    if (fence) {
      const st = gl.clientWaitSync(fence, 0, 0); if (st === gl.TIMEOUT_EXPIRED) return null;
      gl.deleteSync(fence); fence = null; const d = new Float32Array(meterSize); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, d); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      mean = 0; for (let i = 0; i < d.length; i += 4) mean += .2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]; mean *= 4 / d.length;
    }
    meterSize = t.w * t.h * 4; if (!pbo) pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, meterSize * 4, gl.STREAM_READ);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    return mean;
  };
  api.setImage = img => { userImage = img; uploadImage(); lastKey = ''; };
  api.resize = (w, h) => { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; lastKey = ''; } };
  api.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  // linear colour of the accumulated picture, bottom row first (used by the tests)
  api.read = () => { const d = new Float32Array(accum.w * accum.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, accum.f); gl.readPixels(0, 0, accum.w, accum.h, gl.RGBA, gl.FLOAT, d); return { w: accum.w, h: accum.h, d }; };
  api.restart = () => { lastKey = ''; };

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; init(); });
  init();
  return api;
}
