/* Kern: eine Wolke aus Lichtpunkten, ein Zeichenaufruf. Zustände ändern nur ihre Bewegung, Hologramme sind dieselben
   Punkte an anderen Orten (16-holo). Ohne WebGL zeichnet eine 2D-Leinwand dieselbe Wolke mit weniger Punkten.
   Von außen: stoss (kurzer Anstoß), atem (gibt den Takt vor), restBogen (0 bis 1), welle(), mass(), farben(), zeichne(). */
const T=Math.PI*2;
let stoss=0,atem=null,restBogen=1;
const klemm=(v,a=0,b=1)=>v<a?a:v>b?b:v;
/* Feder ohne Überschwingen: jeder Übergang darf jederzeit unterbrochen werden */
const feder=(w=0,k=60)=>({w,v:0,k,auf(z,dt){this.v+=((z-this.w)*this.k-this.v*2*Math.sqrt(this.k))*dt;this.w+=this.v*dt;return this.w}});
const KERN=(()=>{
 const RUHE=MOBIL?4600:5400,N=MOBIL?6500:9000,BAND=14,TEILE=88,cv=$('bild'),glatt=u=>u*u*(3-2*u);
 /* eigener Zufall: Die Wolke sieht bei jedem Start gleich aus */
 let z0=7;const zuf=()=>(z0=z0*16807%2147483647)/2147483647;
 /* je Punkt Anfang (a) und Ziel (b): Ort und Helligkeit, dazu Farbe, Art der Bewegung, Anteil Kern (c, d) */
 const a=new Float32Array(N*4),b=new Float32Array(N*4),c=new Float32Array(N*3),d=new Float32Array(N*3),s=new Float32Array(N*4);
 for(let i=0;i<RUHE*4;i++)s[i]=zuf();
 /* die übrigen Punkte leuchten nur in Formen, feiner und mit eigenem Zufall: Der Kern selbst bleibt Punkt für Punkt, wie er ist */
 for(let i=RUHE*4,z=11;i<N*4;i++){z=z*16807%2147483647;s[i]=z/2147483647*(i%4===3?.6:1)}
 const K={N,RUHE,n:RUHE,mehr:0,ziel:b,karte:[1,0,0,0],fein:0,bahnen:null,D:1,W:0,H:0,x:0,y:0,r:0,m:1,tempo:.9,form:'',gl:null,mess:{js:0,takt:0,bilder:0,stufe:0},
  t:0,bahn:0,pegel:0,boot:ruhig?1:0,schub:0,dreh:0,neig:.42,strahl:0,suche:feder(0,30),spielt:feder(0,20),
  hoert:feder(0,55),denkt:feder(0,34),spricht:feder(0,55),stumm:feder(0,26),holo:feder(0,30),bogen:feder(1,14),
  px:feder(0,22),py:feder(0,22),zeiger:[0,0],band:[...Array(BAND)].map(()=>null)};

 /* die Ruheform: Hülle, wenige Punkte darunter, ein heller Kern und etwas Staub */
 const huelleP=i=>{const u=(i*.7548776662)%1,v=(i*.5698402910)%1,z=1-2*u,q=Math.sqrt(1-z*z),w=v*T,k=s[i*4+1],r=k<.62?1+(s[i*4+3]-.5)*.03:k<.76?.8+.18*s[i*4+3]:k<.91?.05+.36*s[i*4+3]**1.6:1.03+.13*s[i*4+3]**2;
  return[q*Math.cos(w)*r,z*r,q*Math.sin(w)*r,i>=RUHE?0:k<.62?.5+.5*s[i*4+2]:k<.76?.34:k<.91?.95-.8*s[i*4+3]:.3-.22*s[i*4+3],k>.76&&k<.91?1:s[i*4+2]>.93?1:0,0,1]};
 const fuelle=f=>{for(let i=0;i<N;i++){const p=f(i,s[i*4],s[i*4+1],s[i*4+2],s[i*4+3]);b[i*4]=p[0];b[i*4+1]=p[1];b[i*4+2]=p[2];b[i*4+3]=p[3];d[i*3]=p[4]||0;d[i*3+1]=p[5]||0;d[i*3+2]=p[6]||0}};

 /* dieselbe Bewegung wie im Schattierer, für die 2D-Leinwand und zum Einfrieren mitten im Flug */
 const q=[0,0,0,0];const dr=(i,j,w)=>{const c=Math.cos(w),e=Math.sin(w),u=q[i],v=q[j];q[i]=c*u-e*v;q[j]=e*u+c*v};
 /* Flächen kennen ihre Richtung (in d als negative Zahl verpackt): vorn zart, am Rand hell, hinten fast nichts. So wirken Körper fest. */
 const richt=[0,0,0];function sicht(n,eigen){let m=-n-1;const satt=m>131071.5;if(satt)m-=131072;const kante=m>65535.5;if(kante)m-=65536;const o=Math.floor(m/256+1e-4),w=(m-o*256)/256*T,v=Math.sin(o/255*Math.PI),h=[q[0],q[1],q[2]];q[0]=v*Math.sin(w);q[1]=Math.cos(o/255*Math.PI);q[2]=v*Math.cos(w);dr(0,2,eigen+K.dreh);dr(1,2,K.neig);dr(0,2,K.px.w);dr(1,2,K.py.w);const z=q[2];q[0]=h[0];q[1]=h[1];q[2]=h[2];if(satt)return.03+.97*glatt((z+.08)/.33);if(kante)return z>.1?1:z<-.4?.26:.26+.74*glatt((z+.4)/.5);const r=1-Math.abs(z);return z<0?.1+.3*r*r*r:.46+.95*r*r}
 function bewege(P,A,i,kern){const j=i*4,k=i*3,art=Math.round(A[k+1]),teil=A[k+1]-art,t=K.t,s0=s[j],s1=s[j+1],s2=s[j+2],s3=s[j+3];q[0]=P[j];q[1]=P[j+1];q[2]=P[j+2];q[3]=P[j+3];
  if(art===1){dr(0,2,K.dreh);dr(1,2,K.neig);if(K.suche.w>.01){const v=((Math.atan2(q[0],q[2])-K.strahl)%T+T*1.5)%T-T/2;q[3]*=1+K.suche.w*1.7*Math.exp(-v*v*7)}}
  else if(art===2||art===3){const o=.04,h=1.02,v=art===2?1.05+.5*s0:.17;q[1]=o-(((o-q[1]+t*v)%h)+h)%h;if(art===3)q[0]+=.045*Math.sin(q[1]*5+t*.9);q[3]*=klemm((q[1]+.98)*5)}
  else if(art===4)q[1]*=.1+.9*K.spielt.w*Math.abs(Math.sin(q[0]*4.6+t*2.3)*Math.sin(q[0]*2.7-t*1.4)*.8+.2*Math.sin(q[0]*11+t*5));
  else if(art===5){const g=1+.075*K.schlag();q[0]*=g;q[1]*=g;q[2]*=g}
  else if(art===6)dr(0,1,t*.14);
  else if(art===7){const u=t%2.7;q[3]*=u<.09||u>.17&&u<.32?1.5:.1}
  else if(art===8)q[0]+=.13*Math.sin(t*.42+q[1]*5);
  else if(art===9){const u=(t*.42+Math.floor(s2*3)/3)%1,g=1+u*.75;q[0]*=g;q[1]*=g;q[3]*=(1-u)*Math.min(1,u*6)}
  else if(art===10)dr(0,2,t*.5);
  /* 18: dreht zusätzlich für sich (Planeten, Rotor) */
  else if(art===18){dr(0,2,t*teil*8);dr(0,2,K.dreh);dr(1,2,K.neig)}
  /* 11 bis 17: Karte. Die Kugel dreht den Ort nach vorn, kommt näher und kippt zur Tafel. 11 Weltkugel, 12 Land, 13 Regen, 14 Schnee, 15 Blitz, 16 Wolke, 17 Säule */
  else if(art>10&&art<18){dr(0,2,K.dreh);dr(1,2,K.neig);const[g,v,kipp,wend]=K.karte,e=1-(g-v),u=q[2],m=Math.hypot(q[0],q[1])*g;q[0]*=g;q[1]*=g;q[2]=Math.max(-1.6,u*g-v);q[3]*=(1-glatt(klemm((m-1.2)/.24)))*(1+(glatt(klemm((u-.05)/.3))-1)*klemm((g-1)*1.5));if(m>1.7){q[0]*=1.7/m;q[1]*=1.7/m}
   if(art===11)q[3]*=1-.86*e;else if(art===12||art===17)q[3]*=.42+.58*e;else{q[3]*=e*e*e;if(art===13||art===14){const A=.24,y=A-(((A-q[2]+teil+t*(art===13?.3+.12*s0:.055))%A)+A)%A;q[2]=teil+y;q[3]*=klemm(y*30)*klemm((A-y)*30);if(art===14)q[0]+=.014*Math.sin(t*1.1+s1*T)}else if(art===15){const u=(t+teil*5)%3.1;q[3]*=u<.09||u>.17&&u<.32?1.5:.06}else if(art===16)q[0]+=.014*Math.sin(t*.5+teil*12)}
   dr(0,1,wend);dr(1,2,kipp)}
  if(A[k+2]<-.5)q[3]*=sicht(A[k+2],art===18?t*teil*8:0);
  if(kern&&A[k+2]>.001){const e=A[k+2],r=Math.hypot(q[0],q[1],q[2])+1e-4,x=q[0]/r,y=q[1]/r,z=q[2]/r,f=Math.sin(x*2.6+t*.7)*Math.sin(y*3.1-t*.5+1)*Math.sin(z*2.8+t*.6),g=Math.sin(x*3.4+t*2.3)*.5+Math.sin(y*3.9-t*1.9)*.3+Math.sin(z*3.6+t*2.6)*.2,H=K.hoert.w,S=K.spricht.w,p=K.pegel,alt=[q[0],q[1],q[2]];
   q[0]=x;q[1]=y;q[2]=z;dr(0,2,t*.14);const l=Math.sin(Math.acos(klemm(q[2],-1,1))*6.5-t*6*(S-H)),v=r*(1+.022*Math.sin(t*.9)+(.018+.05*(H+S)*p)*f+K.luft*.32-.13*H+H*p*(.13+.1*g+.05*l)+S*(p*(.1+.14*g+.06*l)+stoss*.05));if(r>.5)q[3]*=1+(H+S)*p*1.1*l;q[0]*=v;q[1]*=v;q[2]*=v;
   if(K.denkt.w>.001&&r>.5){const l=Math.floor(s1*37%4),w=s0*T+K.bahn*(.7+.5*s2)*(l%2*2-1),R=.66+.19*l+(s3-.5)*.05,B=[Math.cos(w)*R,(s2-.5)*.04,Math.sin(w)*R],h=[q[0],q[1],q[2]],m=glatt(klemm(K.denkt.w*1.35-s3*.35));q[0]=B[0];q[1]=B[1];q[2]=B[2];dr(1,2,.45+l*.78);dr(0,1,l*1.25+K.bahn*.07);for(let i=0;i<3;i++)q[i]=h[i]+(q[i]-h[i])*m}
   for(let i=0;i<3;i++)q[i]=alt[i]+(q[i]-alt[i])*e}
  return q}
 const anteil=i=>glatt(klemm(K.m*1.5-s[i*4]*.5));
 function friere(){for(let i=0;i<N;i++){const e=anteil(i),j=i*4,k=i*3;bewege(a,c,i);const u=[...q];bewege(b,d,i);for(let h=0;h<4;h++)a[j+h]=u[h]+(q[h]-u[h])*e;c[k]+=(d[k]-c[k])*e;const n=Math.max(0,c[k+2]);c[k+2]=n+(Math.max(0,d[k+2])-n)*e;c[k+1]=0}}
 /* neue Form: vom jetzigen Stand aus, auch mitten im Übergang */
 K.setze=(name,f,{dauer=1.15,sofort}={})=>{if(!f&&!K.form&&K.form===name)return;friere();fuelle(f||huelleP);K.form=name;K.m=ruhig||sofort?1:0;K.tempo=1/dauer;K.neu=true;if(ruhig)zeichne()};
 K.schlag=()=>{const u=K.t*1.05%1;return Math.exp(-((u-.12)**2)*160)+.6*Math.exp(-((u-.36)**2)*170)};

 /* ---- WebGL ---- */
 const KOPF=`precision highp float;uniform vec4 Z,Q,M,V,F,G,X;uniform mediump vec4 O;vec2 dr(vec2 p,float w){float c=cos(w),e=sin(w);return vec2(c*p.x-e*p.y,e*p.x+c*p.y);}
vec3 lage(vec3 p){p.xz=dr(p.xz,F.z);p.yz=dr(p.yz,F.w);return p;}
vec4 bild(vec3 p,out float f){f=3.6/(3.6-p.z);return vec4((V.xy+p.xy*vec2(1.,-1.)*V.z*f)/F.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}
vec3 ton(float k,float z){vec3 c=O.z>.5?mix(vec3(.02,.2,.66),vec3(.03,.36,.86),z):mix(vec3(.16,.44,1.),vec3(.34,.77,1.),z);c=mix(c,O.z>.5?vec3(.0,.13,.46):vec3(.82,.95,1.),clamp(k,0.,1.));c=mix(c,vec3(1.,.70,.36),clamp(k-1.,0.,1.));return mix(c,O.z>.5?vec3(.42,.47,.55):vec3(.58,.66,.77),Z.w*.92);}`;
 const PV=KOPF+`attribute vec4 a,b,s;attribute vec3 c,d;varying vec4 w;
float sicht(float n,float eigen){float m=-n-1.,j=step(131071.5,m);m-=j*131072.;float k=step(65535.5,m);m-=k*65536.;float o=floor(m/256.+.0001),v=(m-o*256.)/256.*6.28319;o*=.01231998;vec3 r=vec3(sin(o)*sin(v),cos(o),sin(o)*cos(v));r.xz=dr(r.xz,eigen+G.x);r.yz=dr(r.yz,G.y);r=lage(r);float a=1.-abs(r.z);if(j>.5)return mix(.03,1.,smoothstep(-.08,.25,r.z));if(k>.5)return mix(.26,1.,smoothstep(-.4,.1,r.z));return r.z<0.?.1+.3*a*a*a:.46+.95*a*a;}
vec3 lebt(vec4 P,vec3 A,inout float h){vec3 p=P.xyz;h=P.w;float t=Q.x,k=floor(A.y+.5),b=A.y-k;
if(k==1.){p.xz=dr(p.xz,G.x);p.yz=dr(p.yz,G.y);float v=mod(atan(p.x,p.z)-G.w+9.42478,6.28319)-3.14159;h*=1.+G.z*1.7*exp(-v*v*7.);}
else if(k==2.||k==3.){float v=k==2.?1.05+.5*s.x:.17;p.y=.04-mod(.04-p.y+t*v,1.02);if(k==3.)p.x+=.045*sin(p.y*5.+t*.9);h*=clamp((p.y+.98)*5.,0.,1.);}
else if(k==4.)p.y*=.1+.9*O.x*abs(sin(p.x*4.6+t*2.3)*sin(p.x*2.7-t*1.4)*.8+.2*sin(p.x*11.+t*5.));
else if(k==5.)p*=1.+.075*O.y;else if(k==6.)p.xy=dr(p.xy,t*.14);
else if(k==7.){float u=mod(t,2.7);h*=u<.09||(u>.17&&u<.32)?1.5:.1;}
else if(k==8.)p.x+=.13*sin(t*.42+p.y*5.);
else if(k==9.){float u=fract(t*.42+floor(s.z*3.)/3.);p.xy*=1.+u*.75;h*=(1.-u)*min(1.,u*6.);}
else if(k==10.)p.xz=dr(p.xz,t*.5);
else if(k==18.){p.xz=dr(p.xz,t*b*8.+G.x);p.yz=dr(p.yz,G.y);}
else if(k>10.5){p.xz=dr(p.xz,G.x);p.yz=dr(p.yz,G.y);float g=X.x,e=1.-(X.x-X.y),u=p.z,m=length(p.xy)*g;p.xy*=g;p.z=max(-1.6,u*g-X.y);h*=(1.-smoothstep(1.2,1.44,m))*mix(1.,smoothstep(.05,.35,u),clamp((g-1.)*1.5,0.,1.));if(m>1.7)p.xy*=1.7/m;
if(k==11.)h*=1.-.86*e;else if(k==12.||k==17.)h*=.42+.58*e;else{h*=e*e*e;
if(k<14.5){float y=.24-mod(.24-p.z+b+t*(k==13.?.3+.12*s.x:.055),.24);p.z=b+y;h*=clamp(y*30.,0.,1.)*clamp((.24-y)*30.,0.,1.);if(k==14.)p.x+=.014*sin(t*1.1+s.y*6.2832);}
else if(k==15.){float u=mod(t+b*5.,3.1);h*=u<.09||(u>.17&&u<.32)?1.5:.06;}else p.x+=.014*sin(t*.5+b*12.);}
p.xy=dr(p.xy,X.w);p.yz=dr(p.yz,X.z);}
if(A.z<-.5)h*=sicht(A.z,k==18.?t*b*8.:0.);
if(A.z>.001){float r=length(p)+1e-4;vec3 n=p/r;float f=sin(n.x*2.6+t*.7)*sin(n.y*3.1-t*.5+1.)*sin(n.z*2.8+t*.6),g=sin(n.x*3.4+t*2.3)*.5+sin(n.y*3.9-t*1.9)*.3+sin(n.z*3.6+t*2.6)*.2;
vec3 m=n;m.xz=dr(m.xz,t*.14);float y=sin(acos(clamp(m.z,-1.,1.))*6.5-t*6.*(Z.z-Z.x));h*=1.+(Z.x+Z.z)*Q.z*1.1*y*step(.5,r);
vec3 o=m*r*(1.+.022*sin(t*.9)+(.018+.05*(Z.x+Z.z)*Q.z)*f+M.y*.32-.13*Z.x+Z.x*Q.z*(.13+.1*g+.05*y)+Z.z*(Q.z*(.1+.14*g+.06*y)+Q.w*.05));
if(Z.y>.001&&r>.5){float l=floor(mod(s.y*37.,4.)),v=s.x*6.2832+Q.y*(.7+.5*s.z)*(mod(l,2.)*2.-1.),R=.66+.19*l+(s.w-.5)*.05;vec3 B=vec3(cos(v)*R,(s.z-.5)*.04,sin(v)*R);B.yz=dr(B.yz,.45+l*.78);B.xy=dr(B.xy,l*1.25+Q.y*.07);o=mix(o,B,smoothstep(0.,1.,Z.y*1.35-s.w*.35));}
p=mix(p,o,A.z);}return p;}
void main(){float e=clamp(M.x*1.5-s.x*.5,0.,1.),h,i,f;e=e*e*(3.-2.*e);vec3 p=lebt(a,c,h),r=lebt(b,d,i);p=mix(p,r,e);h=mix(h,i,e);
float u=sin(3.14159*e);p+=(s.yzw-.5)*vec3(1.5,1.2,1.5)*u*M.z;p.xz=dr(p.xz,u*.8*M.z);p=lage(p);gl_Position=bild(p,f);
float kern=mix(max(c.z,0.),max(d.z,0.),e);h*=mix(.2,1.,smoothstep(-1.05,.95,p.z));h*=1.+.35*u+kern*(.16+Z.x*.25+Z.z*Q.z*.7+Z.y*.35);h*=1.-Z.w*.42;h*=M.w*(O.z>.5?1.:1.22);
gl_PointSize=max(1.6,V.w*(2.8+4.4*s.w*s.w)*f*clamp(V.z/V.w/185.,.46,1.5)*(1.+kern*(.3+.3*Z.z*Q.z))*(1.-.34*O.w));float k=mix(c.x,d.x,e);w=vec4(ton(max(k,min(1.,k+kern*Z.z*Q.z*.35)),s.z),h);}`;
 const PF=`precision mediump float;uniform mediump vec4 O;varying vec4 w;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p),h=exp(-r*4.6)*w.a*(O.z>.5?1.25:1.);if(r>1.||h<.004)discard;h=min(h,1.);gl_FragColor=vec4(w.rgb*h,h);}`;
 /* Bänder: Lichtbögen, Suchstrahl, Fäden zu den Karten */
 const BV=KOPF+`attribute vec3 b;uniform vec4 A[${BAND}],B[${BAND}],C[${BAND}];varying vec4 w;varying float q;
vec3 ort(float t,vec4 p,vec4 r,vec4 o){if(r.w>1.5)return mix(p.xyz,o.xyz,t)+vec3(0.,p.w*sin(3.14159*t),0.);float v=p.w+t*r.x;vec3 k=vec3(cos(v)*p.x,sin(v)*p.x,0.);k.yz=dr(k.yz,p.y);k.xy=dr(k.xy,p.z);k.xz=dr(k.xz,o.x);k.y+=o.y;return k;}
void main(){int n=int(b.z+.5);vec4 p=A[n],r=B[n],o=C[n];q=b.y;if(r.z<.004){gl_Position=vec4(2.,2.,0.,1.);w=vec4(0.);return;}
float f,g;vec3 u=ort(b.x,p,r,o),v=ort(b.x+.01,p,r,o);if(r.w<1.5){u=lage(u);v=lage(v);}vec4 x=bild(u,f),y=bild(v,g);vec2 d=(y.xy-x.xy)*F.xy;d/=max(length(d),1e-4);x.xy+=vec2(-d.y,d.x)*b.y*r.y*V.w*2./F.xy;gl_Position=x;
float t=b.x,h=r.w<.5?t*t*smoothstep(1.,.97,t):r.w<1.5?1.:(.35+.65*exp(-pow(fract(r.x-t)*4.,2.)))*smoothstep(0.,.08,t);h*=r.z*mix(.3,1.,smoothstep(-1.2,.9,u.z));w=vec4(ton(r.w>1.5?.6:o.w,.8),h*M.w);}`;
 const BF=`precision mediump float;uniform mediump vec4 O;varying vec4 w;varying float q;void main(){float h=(exp(-q*q*26.)+.2*exp(-q*q*4.)*(1.-q*q))*w.a;h=min(h,1.);gl_FragColor=vec4(w.rgb*h,h);}`;
 let gl=null,punkte,baender,x2=null,leucht=null;
 function gib(){const g=gl,bau=(v,f)=>{const p=g.createProgram();for(const[t,q]of[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,f]]){const e=g.createShader(t);g.shaderSource(e,q);g.compileShader(e);if(!g.getShaderParameter(e,g.COMPILE_STATUS)&&!g.isContextLost())throw Error(g.getShaderInfoLog(e));g.attachShader(p,e)}g.linkProgram(p);const u={};for(const n of['Z','Q','M','V','F','G','X','O','A','B','C'])u[n]=g.getUniformLocation(p,n);return{p,u,o:n=>g.getAttribLocation(p,n)}};
  punkte=bau(PV,PF);baender=bau(BV,BF);const puffer=(D,art)=>{const v=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,v);g.bufferData(g.ARRAY_BUFFER,D,art);return v};
  punkte.l=[['a',4,a],['b',4,b],['c',3,c],['d',3,d],['s',4,s]].map(([n,w,D])=>({D,w,v:puffer(D,n==='s'?g.STATIC_DRAW:g.DYNAMIC_DRAW),o:punkte.o(n)}));
  const l=[];for(let n=0;n<BAND;n++)for(let i=0;i<TEILE;i++)for(const[t,q]of[[i,-1],[i,1],[i+1,-1],[i+1,-1],[i,1],[i+1,1]])l.push(t/TEILE,q,n);baender.v=puffer(new Float32Array(l),g.STATIC_DRAW);baender.a=baender.o('b');K.neu=true}
 function lade(){for(const p of punkte.l.slice(0,4)){gl.bindBuffer(gl.ARRAY_BUFFER,p.v);gl.bufferSubData(gl.ARRAY_BUFFER,0,p.D)}}
 try{gl=ohneGL()?null:cv.getContext('webgl',{alpha:true,antialias:false,depth:false,premultipliedAlpha:true,powerPreference:'default'});if(gl)gib()}catch(e){console.warn('Kern ohne WebGL: '+e.message);gl=null}
 function ohneGL(){try{return localStorage.getItem('ion.ohnegl')==='1'}catch{return false}}
 if(!gl){if(!(x2=cv.getContext('2d'))){const n=el('canvas',{id:'bild','aria-hidden':'true'});cv.replaceWith(n);x2=n.getContext('2d')}}else{cv.addEventListener('webglcontextlost',e=>{e.preventDefault();K.weg=true});cv.addEventListener('webglcontextrestored',()=>{gib();K.weg=false})}
 K.gl=!!gl;const flaeche=()=>$('bild');

 /* ---- Ausweichform ---- */
 const stern=f=>{const k=el('canvas',{width:24,height:24}),x=k.getContext('2d'),g=x.createRadialGradient(12,12,0,12,12,12);g.addColorStop(0,`rgba(${f},1)`);g.addColorStop(.34,`rgba(${f},.8)`);g.addColorStop(.62,`rgba(${f},.2)`);g.addColorStop(1,`rgba(${f},0)`);x.fillStyle=g;x.fillRect(0,0,24,24);return k};
 function male2(w){const D=K.D,R=K.r*D,X=K.W*D/2,Y=K.H*D/2,l=K.hell;leucht??={};const F=leucht[l+'|'+(K.stumm.w>.5)]??=(K.stumm.w>.5?['122,134,150','150,162,178','150,162,178']:l?['12,82,196','4,42,130','214,120,20']:['72,160,255','206,238,255','255,180,92']).map(stern);
  x2.setTransform(1,0,0,1,0,0);x2.clearRect(0,0,K.W*D,K.H*D);x2.globalCompositeOperation=l?'source-over':'screen';const g=[Math.cos(w[0]),Math.sin(w[0]),Math.cos(w[1]),Math.sin(w[1])];
  const lage=(p,x,y,z)=>{const u=g[0]*x-g[1]*z,o=g[1]*x+g[0]*z,v=g[2]*y-g[3]*o,t=g[3]*y+g[2]*o,f=3.6/(3.6-t);p[0]=X+u*R*f;p[1]=Y-v*R*f;p[2]=t;p[3]=f;return p},P=[0,0,0,0];
  for(let i=0;i<K.n;i++){const e=anteil(i),j=i*4,k=i*3;bewege(a,c,i,1);const x=q[0],y=q[1],z=q[2],h=q[3];if(e>0){bewege(b,d,i,1)}else{q[0]=x;q[1]=y;q[2]=z;q[3]=h}
   const u=Math.sin(Math.PI*e)*.55,H=(h+(q[3]-h)*e)*w[2];lage(P,x+(q[0]-x)*e+(s[j+1]-.5)*1.5*u,y+(q[1]-y)*e+(s[j+2]-.5)*1.2*u,z+(q[2]-z)*e+(s[j+3]-.5)*1.5*u);const al=klemm(H*(.24+.76*klemm((P[2]+1.05)/2))*(K.stumm.w>.5?.6:1));if(al<.02)continue;
   const m=Math.max(2.4,D*(2.8+4.4*s[j+3]*s[j+3])*P[3]*klemm(K.r/185,.46,1.5)*1.18*(1-.2*K.fein)),fa=c[k]+(d[k]-c[k])*e;x2.globalAlpha=al;x2.drawImage(F[fa>1.5?2:fa>.5?1:0],P[0]-m/2,P[1]-m/2,m,m)}
  x2.lineCap='butt';for(const v of K.band){if(!v||v.hell<.01)continue;const n=v.faden?18:46;let alt=null;for(let i=0;i<=n;i++){const t=i/n;let o;if(v.faden){o=[X+(v.von[0]+(v.bis[0]-v.von[0])*t)*R,Y-(v.von[1]+(v.bis[1]-v.von[1])*t+v.bug*Math.sin(Math.PI*t))*R]}
    else{const w=v.phase+t*v.laenge;q[0]=Math.cos(w)*v.radius;q[1]=Math.sin(w)*v.radius;q[2]=0;dr(1,2,v.nx||0);dr(0,1,v.nz||0);dr(0,2,v.ny||0);lage(P,q[0],q[1]+(v.y||0),q[2]);o=[P[0],P[1],P[2]]}
    if(alt){x2.globalAlpha=klemm(v.hell*(v.voll||v.faden?.8:t*t*(1.02-t>.03?1:0))*(o[2]===undefined?1:.3+.7*klemm((o[2]+1.2)/2.1))*w[2]);x2.strokeStyle=`rgb(${K.stumm.w>.5?'140,154,172':l?'16,90,205':v.farbe?'206,238,255':'92,200,255'})`;x2.lineWidth=D*(v.breite||5)*.32;x2.beginPath();x2.moveTo(alt[0],alt[1]);x2.lineTo(o[0],o[1]);x2.stroke()}alt=o}}x2.globalAlpha=1}

 /* ---- ein Bild ---- */
 const BOGEN=[{radius:1.17,nx:.16,nz:.1,laenge:2.3,v:.2},{radius:1.17,nx:.16,nz:.1,laenge:1.5,v:.2},{radius:1.26,nx:-.1,nz:-.14,laenge:1.9,v:-.13}],PH=[.5,3.75,2.4],wellen=[];
 K.welle=()=>{if(!ruhig&&wellen.length<3)wellen.push(0)};
 K.takt=dt=>{const st=B.z,ohr=B.ohr,o=B.o!==undefined||ohr==='offen',hz=st==='hoert'?1:st==='ruhe'&&ohr==='offen'?.6:0,st1=ohr==='stumm'&&st==='ruhe'?1:0;
  K.hoert.auf(hz,dt);K.denkt.auf(st==='denkt'?1:0,dt);K.spricht.auf(st==='spricht'?1:0,dt);K.stumm.auf(st1,dt);K.holo.auf(K.form?1:0,dt);K.bogen.auf(restBogen,dt);
  let p=0;if(st==='spricht')p=stimmPegel()||0;else if(hz){const e=typeof ohrPegel==='function'&&o?ohrPegel():null;p=e??klemm(.1+.05*Math.sin(K.t*2.1)+stoss*.8)}
  K.pegel+=(p-K.pegel)*Math.min(1,dt*(p>K.pegel?22:9));stoss*=Math.exp(-dt*4);
  const flott=(1+K.spricht.w*.7+K.hoert.w*.25)*(1-K.stumm.w*.86);K.t+=dt*flott;K.bahn+=dt*(.35+2.3*K.denkt.w);K.luft=atem?atem(performance.now()):0;
  K.boot=Math.min(1,K.boot+dt/1.5);if(K.m<1)K.m=Math.min(1,K.m+dt*K.tempo);
  for(let i=0;i<3;i++)PH[i]+=dt*BOGEN[i].v*flott*(1+5*K.denkt.w);for(let i=wellen.length;i--;)if((wellen[i]+=dt*.95)>1)wellen.splice(i,1);
  K.nachForm?.(dt);
  /* Zeiger gibt Tiefe, ohne ihn schwebt das Bild von selbst ein wenig */
  const z=K.form?1.35:1;K.px.auf(K.zeiger[0]*.3*z+.16*Math.sin(K.t*.31)*(K.form?1.3:.5),dt);K.py.auf(K.zeiger[1]*.2*z+.05*Math.sin(K.t*.23+1),dt)};
 const roh=[new Float32Array(BAND*4),new Float32Array(BAND*4),new Float32Array(BAND*4)];
 K.male=()=>{const R=K.r;if(R<8||K.weg)return;const L=K.band,h=1-klemm(K.holo.w*1.25),b0=glatt(klemm(K.boot*1.6-.5)),at=K.luft||0,p=K.pegel*(K.spricht.w+K.hoert.w*.5);
  for(let i=0;i<3;i++){const v=BOGEN[i];L[i]=h*b0>.01?{radius:v.radius*(1+at*.2+p*.07-K.hoert.w*.05),nx:v.nx,nz:v.nz+K.t*.02,phase:PH[i],laenge:v.laenge*(v.v<0?-1:1),breite:5.5,hell:h*b0*([.8,.55,.42][i]+K.denkt.w*.3+p*.4)*(1-K.stumm.w*.7),farbe:i?.25:.85}:null}
  if(K.bahnen&&K.form)for(let i=0;i<3;i++)L[i]=K.bahnen[i]||null;
  if(K.suche.w>.02)L[0]={radius:1.035,ny:T/4-K.strahl,phase:-T/4,laenge:T/2,breite:7,hell:.95*klemm(K.suche.w),voll:1,farbe:.9};
  const re=K.bogen.w<.995&&h>.01&&!K.uhrBogen;L[3]=re?{radius:1.56,nx:0,nz:0,phase:T/4,laenge:-T,breite:4,hell:.14*h,voll:1}:null;L[4]=re?{radius:1.56,nx:0,nz:0,phase:T/4,laenge:-T*Math.max(.002,K.bogen.w),breite:6,hell:.9*h,voll:1,farbe:.8}:K.uhrBogen||null;
  for(let i=0;i<2;i++){const u=wellen[i];L[5+i]=u===undefined?null:{radius:1+u*.95,nx:0,nz:0,phase:0,laenge:T,breite:5,hell:.55*(1-u)*(1-u)*Math.min(1,u*8),voll:1,farbe:.6}}
  const w=[K.px.w,K.py.w,b0,K.m<1?.55:0];if(x2)return male2(w);
  const[A,B1,C]=roh;for(let i=0;i<BAND;i++){const v=L[i],j=i*4;if(!v){B1[j+2]=0;continue}if(v.faden){A.set([...v.von,v.bug],j);B1.set([v.puls||0,v.breite||5,v.hell,2],j);C.set([...v.bis,0],j)}else{A.set([v.radius,v.nx||0,v.nz||0,v.phase],j);B1.set([v.laenge,v.breite,v.hell,v.voll?1:0],j);C.set([v.ny||0,v.y||0,0,v.farbe||0],j)}}
  const g=gl,D=K.D,Wp=K.W*D,Hp=K.H*D;if(K.neu){lade();K.neu=false}g.viewport(0,0,Wp,Hp);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);/* im Dunkeln wie Licht auf Glas: Überlagertes wird heller, behält aber sein Blau */
  if(K.hell)g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);else g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);
  const gem=u=>{g.uniform4f(u.Z,klemm(K.hoert.w),klemm(K.denkt.w),klemm(K.spricht.w),klemm(K.stumm.w));g.uniform4f(u.Q,K.t,K.bahn,K.pegel,stoss);g.uniform4f(u.M,K.m,at,w[3],b0);g.uniform4f(u.V,Wp/2,Hp/2,R*D,D);g.uniform4f(u.F,Wp,Hp,w[0],w[1]);g.uniform4f(u.G,K.dreh,K.neig,klemm(K.suche.w),K.strahl);g.uniform4f(u.X,...K.karte);g.uniform4f(u.O,klemm(K.spielt.w),K.schlag(),K.hell?1:0,K.fein)};
  g.useProgram(baender.p);gem(baender.u);g.uniform4fv(baender.u.A,A);g.uniform4fv(baender.u.B,B1);g.uniform4fv(baender.u.C,C);g.bindBuffer(g.ARRAY_BUFFER,baender.v);g.enableVertexAttribArray(baender.a);g.vertexAttribPointer(baender.a,3,g.FLOAT,false,0,0);g.drawArrays(g.TRIANGLES,0,BAND*TEILE*6);
  g.useProgram(punkte.p);gem(punkte.u);for(const v of punkte.l){g.bindBuffer(g.ARRAY_BUFFER,v.v);g.enableVertexAttribArray(v.o);g.vertexAttribPointer(v.o,v.w,g.FLOAT,false,0,0)}g.drawArrays(g.POINTS,0,K.n);if(K.mehr&&(K.form||K.m<1))g.drawArrays(g.POINTS,RUHE,K.mehr)};

 /* wo ein Punkt der Form gerade auf dem Bildschirm steht: für Namen, die mitwandern */
 const wP=new Float32Array(4),wA=new Float32Array(3);K.wo=(p,art=12)=>{wP.set(p);wP[3]=1;wA[1]=art;bewege(wP,wA,0);dr(0,2,K.px.w);dr(1,2,K.py.w);const f=3.6/(3.6-q[2]);return[K.x+q[0]*f*K.r,K.y-q[1]*f*K.r,q[2],q[3]]};

 /* Ort und Größe folgen gefedert der Bühne, die Leinwand wandert als Ganzes mit */
 const fx=feder(0,48),fy=feder(0,48),fr=feder(0,48),schein=$('schein'),kegel=$('kegel');
 K.ort=dt=>{const b=$('buehne'),k=B.form==='klein',X=b.offsetLeft+b.offsetWidth/2+(k?0:K.schub),Y=b.offsetTop+b.offsetHeight*(K.form&&!k?.445:.5),R=k?Math.min(b.offsetWidth,b.offsetHeight)*.3:Math.min(b.offsetWidth*.36,b.offsetHeight*(K.form?.325:.345),innerWidth<1000?210:innerWidth<1800?250:340);
  if(!fr.w||ruhig){fx.w=X;fy.w=Y;fr.w=R}else{fx.auf(X,dt);fy.auf(Y,dt);fr.auf(R,dt)}K.x=fx.w;K.y=fy.w;K.r=Math.max(0,fr.w);K.gleitet=Math.abs(X-fx.w)+Math.abs(Y-fy.w)+Math.abs(R-fr.w)>.6;
  flaeche().style.transform=`translate(${K.x-K.W/2}px,${K.y-K.H/2}px)`;const p=K.pegel*(K.spricht.w+.6*K.hoert.w),a=K.luft||0;schein.style.transform=`translate(${K.x}px,${K.y}px) scale(${K.r/100*(1+p*.22+a*.3)})`;if(K.form)kegel.style.transform=`translate(${K.x}px,${K.y}px) scale(${K.r/100})`;schein.style.opacity=klemm((.62+p*.5+K.denkt.w*.12+K.holo.w*.05)*(1-K.stumm.w*.72)*klemm(K.boot*1.4))};
 const STUFEN=[[1,2],[.72,1.75],[.52,1.5],[.38,1.25],[.26,1]];
 K.masse=()=>{const W=$('app').offsetWidth,H=$('app').offsetHeight,k=B.form==='klein',R=k?Math.min(W,H)*.32:Math.min(W*.42,H*.24,W<1800?250:340);K.D=Math.min(devicePixelRatio||1,STUFEN[K.mess.stufe][1]);K.W=k?Math.min(W,H)*1.1:Math.ceil(Math.min(W+60,Math.max(R*4.7,420)));K.H=k?Math.min(W,H)*1.1:Math.ceil(Math.min(H+60,Math.max(R*3.9,460)));
  const f=flaeche();f.width=Math.round(K.W*K.D);f.height=Math.round(K.H*K.D);f.style.width=K.W+'px';f.style.height=K.H+'px';const g=(k?.45:1)*STUFEN[K.mess.stufe][0];K.n=Math.round((x2?2300:RUHE)*g);K.mehr=x2||k?0:Math.round((N-RUHE)*g)};
 /* Dauert ein Bild zu lange, werden Punkte und Auflösung stufenweise weniger. Hilft das nicht, drosselt das Gerät selbst
    (Stromsparen): dann zurück zum schönen Bild und eine Weile Ruhe geben. */
 /* eine neue Größe leert die Fläche: im selben Bild wieder füllen, sonst ist einen Augenblick lang nichts zu sehen */const neu=()=>{K.masse();K.male()};let lang=0,zahl=0,summe=0,davor=0,pause=0;K.miss=(js,takt)=>{const m=K.mess;m.js+=(js-m.js)*.08;m.takt+=(takt-m.takt)*.08;m.bilder++;if(m.bilder<20)return;zahl++;summe+=takt;if(js>12||takt>24)lang++;if(zahl<45)return;
  const s=summe/zahl;if(davor&&s>davor*.86&&m.js<12){m.stufe--;davor=0;pause=90;neu()}else if(pause)pause--;else if(lang>27&&m.stufe<STUFEN.length-1){davor=s;m.stufe++;neu()}else davor=0;zahl=lang=summe=0};
 K.start=()=>{fuelle(huelleP);for(let i=0;i<N;i++){const j=i*4;a[j]=b[j]*(1.9+1.6*s[j]);a[j+1]=b[j+1]*(1.9+1.6*s[j+1]);a[j+2]=b[j+2]*(1.6+s[j+2]);a[j+3]=0;c[i*3]=d[i*3];c[i*3+1]=0;c[i*3+2]=1}K.m=ruhig?1:0;K.tempo=1/1.9;K.neu=true};K.start();
 K.zuf=zuf;return K})();
const welle=()=>KERN.welle(),mass=()=>KERN.masse();
const farben=()=>{const l=E.ansicht==='hell'||E.ansicht==='auto'&&matchMedia('(prefers-color-scheme:light)').matches;document.documentElement.dataset.a=l?'hell':'';KERN.hell=l;document.querySelector('meta[name=theme-color]').content=l?'#e9f0f9':'#03060c';zeichne()};
addEventListener('resize',()=>{mass();zeichne()});
/* Zeiger für die Tiefe, nur mit Maus: Finger verdecken das Bild ohnehin */
addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&KERN.r)KERN.zeiger=[klemm((e.clientX-KERN.x)/(innerWidth*.5),-1,1),klemm((e.clientY-KERN.y)/(innerHeight*.5),-1,1)]},{passive:true});document.documentElement.addEventListener('pointerleave',()=>KERN.zeiger=[0,0]);
/* höchstens 60 Bilder, in Ruhe die Hälfte: das schont den Akku */
let vor=0;const lauf=ms=>{requestAnimationFrame(lauf);if(document.hidden)return;const t=ms/1e3,k=KERN,still=B.z==='ruhe'&&k.boot===1&&k.m===1&&!atem&&!k.gleitet&&!k.form&&k.hoert.w<.02&&k.spricht.w<.02&&k.denkt.w<.02;if(t-vor<(still?.029:.0145))return;
 const takt=(t-vor)*1e3,dt=Math.min(.05,Math.max(.001,t-vor)),t0=performance.now();vor=t;k.ort(dt);k.takt(dt);k.male();if(!still&&takt<200)k.miss(performance.now()-t0,takt)};
/* Standbild: für ruhige Bewegung und kurz nach jeder Änderung */
function zeichne(){if(!ruhig||!KERN.W)return;const k=KERN;for(const[f,z]of[[k.hoert,B.z==='hoert'?1:0],[k.denkt,B.z==='denkt'?.75:0],[k.spricht,B.z==='spricht'?1:0],[k.stumm,B.ohr==='stumm'&&B.z==='ruhe'?1:0],[k.holo,k.form?1:0],[k.bogen,restBogen]]){f.w=z;f.v=0}k.pegel=B.z==='spricht'?.45:B.z==='hoert'?.3:0;k.luft=0;k.boot=1;k.m=1;k.ort(.02);k.male()}
