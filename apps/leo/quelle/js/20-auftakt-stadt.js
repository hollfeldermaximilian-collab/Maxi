/* Der zweite Teil des Auftakts, nach der Weltkugel: Die Kamera stürzt durch die Wolken, darunter liegt nachts eine Stadt aus Licht. Mit dem Schlagzeug schießen die Häuser hoch, jeder Schlag treibt sie weiter,
   der Flug geht flach über den Fluss, unter zwei Brücken hindurch, und mit dem letzten Schlag steil nach oben: Von dort sieht die Stadt aus wie ein Schaltkreis, und ihre Lichter werden zu L.E.O.
   Alles ist gerechnet, nichts geladen. Ein Häuserblock misst 1, Höhe ist y, geflogen wird nach z. Wo alles steht, hängt allein an der Zeit.
   auftaktStadt() gibt alles her, passend zu den Anschlägen, die gerade gelten: flug(t) sagt, wo die Kamera ist; kasten() und lichter(n) geben die Häuser und die Lichtpunkte; GRUND, HAUSV, HAUSF, HIMMEL und WOLKEN sind die Schattierer dazu. 20-auftakt-bild.js malt damit. */
function auftaktStadt(){const S=AUFTAKTSCHLAG,TEMPO=10,ZIELZ=31,/* ab hier gilt die Stadt statt der Weltkugel; der Wechsel liegt mitten in den Wolken */WECHSEL=Math.min(AUFTAKTSOG+.80,S[6]-.16),
 klein=x=>x<0?0:x>1?1:x,weich=x=>x*x*(3-2*x),teil=(t,a,b)=>klein((t-a)/(b-a)),schlag=(t,s,v)=>t<s?0:Math.exp(-(t-s)*v),
 /* der Fluss: seine Mitte und seine halbe Breite bei z; am Ziel teilt er sich um eine Insel */
 mitte=z=>1.9*Math.sin(z*.21)+1.1*Math.sin(z*.09+1.3),breite=z=>1.22+2.9*Math.exp(-(((z-ZIELZ)/3.6)**2)),INSEL=2.35,MX=mitte(ZIELZ),
 wasser=(x,z)=>Math.abs(x-mitte(z))<breite(z)&&Math.hypot(x-MX,z-ZIELZ)>INSEL,
 zAuf=t=>TEMPO*(t-S[8])+.22*[9,10,11].reduce((a,i)=>a+(t<S[i]?0:1-Math.exp(-(t-S[i])*9)),0),BRUECKEN=[zAuf(S[9])+.55,zAuf(S[11])+.55];
 /* Die Kamera: Ort, Schwenk, Neigung, Rollen */
 const flug=t=>{const a=S[8],b=S[12],lang=AUFTAKTZERFALL-b;let x,y,z,w,n,r=0;
  if(t<a){const u=klein((t-WECHSEL)/(a-WECHSEL)),v=1-u;z=TEMPO*.42*(Math.exp((t-a)/.42)-1);y=.80+92*v**2.35;x=mitte(z)+1.2*v;n=-1.5708*(1-weich(teil(u,.34,1)))+.02;w=-.55*v+Math.atan(1.9*.21*Math.cos(z*.21)+.099*Math.cos(z*.09+1.3))*weich(teil(u,.5,1));r=.22*v}
  else{const u=t<b?0:(t-b)/lang,v=klein(u);z=t<b?zAuf(t):zAuf(b)+(ZIELZ-zAuf(b))*((3*v*v-2*v*v*v)+(TEMPO*lang/(ZIELZ-zAuf(b)))*(v*v*v-2*v*v+v));
   const tief=BRUECKEN.reduce((s,q)=>s+Math.exp(-(((z-q)/1.9)**2)),0);y=.80-.16*tief+.05*Math.sin(t*3.1);if(t>b)y+=21*(1-(1-v)**2.1)+1.2*Math.max(0,u-1);
   const k=q=>Math.atan(1.9*.21*Math.cos(q*.21)+.099*Math.cos(q*.09+1.3)),e=weich(v);x=t<b?mitte(z):mitte(z)*(1-e)+MX*e;w=k(z)*(1-e)+.34*u;r=-1.5*(k(z+.9)-k(z-.9))*(1-e)*Math.min(1,(t-a)*4);n=.015-.05*Math.exp(-(t-a)*5)-(1.5708-.015)*weich(klein(v*1.12))}
  return{x,y,z,w,n,r}};
 /* gleichbleibender Zufall: Die Stadt steht jedes Mal gleich da */
 const wurf=s=>()=>(s=s*16807%2147483647)/2147483647;
 let HAEUSER=null;
 const haeuser=()=>{if(HAEUSER)return HAEUSER;const z=wurf(7919),L=[];
  for(let j=-26;j<64;j++)for(let i=-36;i<36;i++){const x=i+.5,y=j+.5,d=Math.abs(x-mitte(y)),f=Math.hypot(x-MX,y-ZIELZ),q=[z(),z(),z(),z(),z()];if(f<INSEL+.4||d<breite(y)+.52)continue;/* Plätze und Parks bleiben frei */if(q[0]<.07)continue;
   const nah=Math.exp(-((Math.max(0,d-1.4)/5.2)**2)),kern=Math.exp(-((f/9)**2)),h=(.34+2.5*nah+3.0*kern)*(.30+1.25*q[1]**1.6),hx=.27+.13*q[2],hz=.27+.13*q[3],art=q[4]<.42?0:q[4]<.66?1:q[4]<.84?2:3,fern=Math.min(d,f*.9);
   L.push({x,z:y,hx,hz,y0:0,y1:h,s:q[2]*7.1+q[3],art,fern,fuss:1});
   if(h>1.5&&q[3]>.35){const k=.58+.2*q[1];L.push({x,z:y,hx:hx*k,hz:hz*k,y0:h,y1:h*(1.18+.22*q[2]),s:q[1]*5.3+q[2],art,fern});if(h>2.6&&q[2]>.45)L.push({x,z:y,hx:.018,hz:.018,y0:h*1.18,y1:h*(1.5+.25*q[1]),s:q[0],art:5,fern})}}
  /* das höchste Haus steht auf der Insel: Aus seiner Spitze wird der Kern */
  [[1.02,0,.35],[.78,.35,4.2],[.62,4.2,7.2],[.46,7.2,9.4],[.30,9.4,11],[.045,11,13.4]].forEach(([b,u,o],i)=>L.push({x:MX,z:ZIELZ,hx:b,hz:b,y0:u,y1:o,s:i*3.3+.5,art:i>4?5:4,fern:-9,fuss:!i,fest:1}));
  /* zwei Brücken, darunter geht es mit je einem Schlag hindurch */
  for(const q of BRUECKEN){const m=mitte(q),b=breite(q)+.62;L.push({x:m,z:q,hx:b,hz:.17,y0:1.10,y1:1.15,s:.3,art:6,fern:-8,fest:1});for(const v of[-1,1])for(const t of[-1,1])L.push({x:m+v*(b-.46),z:q+t*.15,hx:.022,hz:.022,y0:0,y1:2.5,s:.6,art:5,fern:-8,fest:1});for(const v of[-1,1])L.push({x:m+v*(b-.46),z:q,hx:.03,hz:.17,y0:2.28,y1:2.34,s:.7,art:5,fern:-8,fest:1})}
  L.sort((a,b)=>a.fern-b.fern);return HAEUSER=L};
 /* je Kasten acht Werte: Mitte, halbe Maße | unten, oben, Saat, Art; feste Kästen tragen ihre Art negativ */
 const kasten=()=>{const L=haeuser(),F=new Float32Array(L.length*8);L.forEach((h,i)=>F.set([h.x,h.z,h.hx,h.hz,h.y0,h.y1,h.s,h.fest?-h.art:h.art],i*8));return F};
 /* ein Würfel ohne Boden: Ecke und Seite (0 und 1 quer, 2 und 3 längs, 4 oben) */
 const wuerfel=()=>{const V=[],f=(n,e)=>{for(const k of[0,1,2,2,1,3])V.push(...e[k],n)};f(0,[[-1,0,1],[1,0,1],[-1,1,1],[1,1,1]]);f(1,[[1,0,-1],[-1,0,-1],[1,1,-1],[-1,1,-1]]);f(2,[[1,0,1],[1,0,-1],[1,1,1],[1,1,-1]]);f(3,[[-1,0,-1],[-1,0,1],[-1,1,-1],[-1,1,1]]);f(4,[[-1,1,1],[1,1,1],[-1,1,-1],[1,1,-1]]);return new Float32Array(V)};
 /* Lichtpunkte: an Kanten und Dächern (w 0), im Verkehr (1), in der Luft (2). Ist i klein, steht er nah am Weg: Auch wenige ergeben das Bild. */
 const lichter=(n,F,ab=0)=>{const L=haeuser().filter(h=>h.art!==6&&!(h.fest&&h.hx<.05&&h.fern>-9)),zuf=Math.random,nah=L.length;for(let i=ab;i<n;i++){const k=i*4,a=i%8;
   if(a<5){const h=L[Math.floor(nah*zuf()**1.7)],u=zuf(),sx=zuf()<.5?-1:1,sz=zuf()<.5?-1:1;let x=sx,z=sz,y=h.y0+(h.y1-h.y0)*zuf();if(u<.42);else if(u<.72){y=h.y1;if(zuf()<.5)x=zuf()*2-1;else z=zuf()*2-1}else if(zuf()<.5)x=zuf()*2-1;else z=zuf()*2-1;F[k]=h.x+x*h.hx*1.004;F[k+1]=Math.max(y,.004);F[k+2]=h.z+z*h.hz*1.004;F[k+3]=h.fest?.25:0}
   else if(a<7){const laengs=zuf()<.55,r=zuf()<.5?-1:1;F[k]=(laengs?Math.round((zuf()+zuf()-1)*26):Math.round(-20+zuf()*78))+r*.055;F[k+1]=zuf();F[k+2]=laengs?r:2*r;F[k+3]=1}
   else{F[k]=zuf();F[k+1]=zuf();F[k+2]=zuf();F[k+3]=2}}return F};
 /* für die kleine Fassung ohne Grafikchip: nur die Häuser am Weg, ihre Kanten als Punktlinien, dazu beide Ufer */
 const umriss=()=>{const V=[];for(const h of haeuser()){if(h.fern>3.4||h.z<-3||h.z>39||h.y1-h.y0<.08)continue;const n=Math.max(3,Math.round((h.y1-h.y0)*6)),q=h.hx<.05?1:4;for(const[a,b]of[[-1,-1],[1,-1],[1,1],[-1,1]])for(let i=0;i<=n;i++)V.push(h.x+a*h.hx,h.y0+(h.y1-h.y0)*i/n,h.z+b*h.hz,0);for(let i=1;i<q;i++){const u=2*i/q-1;V.push(h.x+u*h.hx,h.y1,h.z-h.hz,0,h.x+u*h.hx,h.y1,h.z+h.hz,0,h.x-h.hx,h.y1,h.z+u*h.hz,0,h.x+h.hx,h.y1,h.z+u*h.hz,0)}}
  for(let z=-26;z<56;z+=.16)for(const s of[-1,1])V.push(mitte(z)+s*breite(z),.01,z,3);for(let i=0;i<60;i++)V.push(MX+Math.cos(i*.1047)*INSEL,.01,ZIELZ+Math.sin(i*.1047)*INSEL,3);for(let i=0;i<500;i++)V.push(0,(i*.6180339887)%1,i%2?1:-1,1);for(let i=0;i<V.length;i+=4)if(V[i+3]===1)V[i]=Math.round((((i*.137)%1)-.5)*40)+V[i+2]*.055;return Float32Array.from(V)};
 const Z=i=>S[i].toFixed(3),
 /* F: Ort der Kamera und Brennweite in Bildpunkten. X, Y, V: rechts, oben, voraus. O: Zeit, Lautstärke, Vergehen am Ende, Durchsicht zur Seite. */
 KAMERA=`uniform vec4 F,X,Y,V,O;
const float NAH=.04,FERN=420.;
vec3 sicht(vec3 p){p-=F.xyz;return vec3(dot(X.xyz,p),dot(Y.xyz,p),dot(V.xyz,p));}
float tiefe(float z){return (FERN+NAH)/(FERN-NAH)-2.*FERN*NAH/((FERN-NAH)*z);}
float wurf(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float mitte(float z){return 1.9*sin(z*.21)+1.1*sin(z*.09+1.3);}
/* wie weit p im Wasser liegt; unter 0 an Land */
float wasser(vec2 p){float e=(p.y-${ZIELZ}.)/3.6;return min(1.22+2.9*exp(-e*e)-abs(p.x-mitte(p.y)),length(p-vec2(${MX.toFixed(4)},${ZIELZ}.))-${INSEL});}
/* Die Häuser wachsen mit den Schlägen: ein Teil sofort, der Rest mit einem der nächsten; sie schießen etwas über und kommen zur Ruhe */
float feder(float x){return x<=0.?0.:1.-exp(-x*8.)*cos(x*13.);}
float wuchs(vec2 z){float h=wurf(z+3.7),k=wurf(z*1.7+11.),t=F.w>0.?O.x:0.,s=min(length(z-vec2(mitte(0.),2.))*.006,.16),a=h<.45?1.:.30+.3*k,n=k<.36?${Z(9)}:k<.72?${Z(10)}:${Z(11)};return .010+.03*smoothstep(${Z(7)},${Z(8)},t)+.96*(a*feder(t-${Z(8)}-s)+(1.-a)*feder(t-n-s*.5));}
/* jeder Schlag schickt eine Welle aus Licht durch die Straßen */
float wellen(vec2 p){float s=0.;
#define W(z,o,v,m) {float t=O.x-z;if(t>0.&&t<1.4){float d=length(p-o)-v*t;s+=m*exp(-d*d*(d>0.?3.:.45))*exp(-t*2.2);}}
${[[6,26,1.1],[7,30,.9],[8,30,1.6],[9,26,1],[10,26,1],[11,26,1]].map(([i,v,m])=>`W(${Z(i)},vec2(${mitte(i<8?0:zAuf(S[i])).toFixed(3)},${(i<8?0:zAuf(S[i])+1).toFixed(3)}),${v}.,${m.toFixed(1)})`).join(' ')} W(${Z(12)},vec2(${MX.toFixed(3)},${ZIELZ}.),30.,2.0) W(${(S[12]+.27).toFixed(3)},vec2(${MX.toFixed(3)},${ZIELZ}.),30.,1.5) W(${(S[12]+.54).toFixed(3)},vec2(${MX.toFixed(3)},${ZIELZ}.),30.,1.2)
if(O.x>${(S[12]+.35).toFixed(3)}){float m=length(p-vec2(${MX.toFixed(3)},${ZIELZ}.));for(int i=0;i<3;i++){float r=(${(AUFTAKTZERFALL+.05).toFixed(3)}-float(i)*.16-O.x)*34.,d=m-r;if(r>0.&&r<26.)s+=1.5*exp(-d*d*(d<0.?2.5:.35));}}
return s;}
/* Blau wie überall auf der Seite: dunkel, hell, weiß */
vec3 blau(float i){return mix(vec3(.09,.31,.84),vec3(.44,.80,1.),clamp(i,0.,1.))*i+vec3(.93,.98,1.)*max(i-.8,0.)*.7;}
const vec3 DUNST=vec3(.020,.056,.135),GOLD=vec3(1.,.70,.36);
float dicht(float l){return 1.-exp(-max(l-1.5,0.)*.026*mix(1.,.30,smoothstep(2.,14.,F.y)));}
`,LICHT=`vec4 fertig(vec3 k,vec2 u,sampler2D s,float schimmer){k=1.-exp(-(k+texture(s,u).rgb*schimmer)*(1.-O.z));k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.*(1.-O.w);return vec4(max(k,0.),max(1.-O.w,max(k.r,max(k.g,k.b))));}
`,
 /* Ein Haus. G.x: 1 = gespiegelt im Wasser, G.y: wie viel Schimmer dazukommt, G.z: Helligkeit, wo es keinen gibt */
 HAUSV=`in vec4 p,a,b;uniform vec4 G;out vec3 w;out vec2 q;flat out vec4 M,J;void main(){float fest=step(b.w,-.5),g=fest>.5?min(feder((O.x-${Z(8)})*.8),1.02)+.006:wuchs(a.xy);vec3 v=vec3(a.x+p.x*a.z,mix(b.x,b.y,p.y)*g,a.y+p.z*a.w);w=v;float seite=p.w<1.5?a.z:a.w;q=p.w>3.5?vec2(p.x*a.z,p.z*a.w):vec2((p.w<1.5?p.x:p.z)*seite,v.y);M=vec4(p.w>3.5?a.z:seite,p.w>3.5?a.w:b.y*g,b.x*g,p.w);J=vec4(b.z,abs(b.w),wurf(a.xy*1.3+5.),g);if(G.x>.5)v.y=-v.y;
v=sicht(v);gl_Position=vec4((C.xy/R.xy*vec2(2.,-2.)+vec2(-1.,1.))*v.z+v.xy*F.w*2./R.xy,((FERN+NAH)*v.z-2.*FERN*NAH)/(FERN-NAH),v.z);}`,
 HAUSF=`uniform sampler2D S;uniform vec4 G;in vec3 w;in vec2 q;flat in vec4 M,J;out vec4 f;
float li(float x,float b,float p){return clamp((b-abs(x))/p+.5,0.,1.)*min(1.,b/(.5*p));}
void main(){vec2 px=max(fwidth(q),vec2(1e-5));float weit=length(w*vec3(1.,G.x>.5?-1.:1.,1.)-F.xyz),welle=wellen(w.xz),i=0.;vec3 k=vec3(0.);int art=int(J.y+.5);float e=O.y;
if(M.w>3.5){/* das Dach: Rand, darauf Leitungen wie auf einem Baustein */vec2 h=M.xy,d=h-abs(q);float s=min(d.x,d.y),rand=li(s-.012,.007,max(px.x,px.y))*.95+.20*exp(-s*22.);vec2 c=q/h;float z=J.z,ra=max(px.x,px.y),inn=li(max(abs(c.x),abs(c.y))*min(h.x,h.y)-min(h.x,h.y)*(.42+.3*z),.005,ra)*.5+li(c.x*h.x-h.x*.2*(z-.5),.004,px.x)*step(abs(c.y),.62)*.28;i=(rand+inn*step(h.x,.6)*(art==5?0.:1.))*mix(1.,.30,smoothstep(.10,.45,ra/min(h.x,h.y)));k=vec3(.005,.013,.030)+blau(i*(.42+.62*z*z+1.5*welle));}
else{float y=w.y,oben=M.y-y,ecke=M.x-abs(q.x),hell=.35+.65*J.z;
 /* Glas: unten fällt das Licht der Straße darauf, seitlich spiegelt sich der Dunst */k=vec3(.005,.013,.030)+vec3(.045,.115,.25)*exp(-y*3.2)*.55+DUNST*.35*(M.w<1.5?.5:1.);
 if(art<4){vec2 zelle=art==1?vec2(.125,.060):art==2?vec2(.042,.155):vec2(.045,.056),g=q/zelle+vec2(J.x*9.,0.),n=floor(g),r=abs(fract(g)-.5);float z=wurf(n+J.x*31.+M.w*17.),z2=wurf(n.yx*1.9+J.x*7.),an=step(art==3?.80:.50,z),p=max(px.x/zelle.x,px.y/zelle.y);
  float form=clamp((.34-r.x)/(px.x/zelle.x)+.5,0.,1.)*clamp(((art==2?.44:.27)-r.y)/(px.y/zelle.y)+.5,0.,1.),nahe=smoothstep(.10,.03,p),licht=mix(form*an*(.30+.9*z2*z2)*mix(1.,(.55+.75*smoothstep(.5,-.4,fract(g.y)-.5))*(1.-.45*clamp((.035-abs(fract(g.x)-.5))/(px.x/zelle.x)+.5,0.,1.)),nahe),.135*(art==3?.4:1.),smoothstep(.45,1.3,p));/* manche schalten im Takt der Musik */licht*=.72+.75*e*step(.6,wurf(n+41.))+.9*welle;
  vec3 farbe=mix(vec3(.34,.68,1.),vec3(.86,.95,1.),z2);if(wurf(n*1.3+77.)>.955)farbe=GOLD*1.1;k+=farbe*licht*hell*1.10;}
 else if(art==4){/* das Haus auf der Insel: leuchtende Rippen und Ringe, das Licht läuft hinauf */float r=abs(fract(q.x/.155)-.5)*.155,lauf=pow(.5+.5*sin(y*2.1-O.x*13.),6.);k+=blau(li(r,.0055,px.x)*(.55+1.5*lauf+.8*e)+li(abs(fract(y/.42)-.5)*.42,.005,px.y)*.42)+vec3(.05,.16,.40)*(.25+lauf*.5);}
 /* Kanten: der holografische Rand; solange das Haus wächst, glüht seine Oberkante */
 float senk=li(ecke-.008,.0055,px.x),quer=li(oben-.008,.006,px.y),neu=smoothstep(.02,.5,abs(J.w-1.))*step(.05,J.w);i=(senk*.62+quer*.85)*hell*(.8+1.6*welle)+exp(-oben*9.)*(.55*neu+.05)+(art==4?senk*.7+quer*.8:0.)+(art>4?1.0:0.)+.12*welle*exp(-ecke*14.);if(art==6)i=li(oben-.016,.014,px.y)*1.7+.10;k+=blau(i);}
k=mix(k,DUNST*(1.+.8*welle),dicht(weit));
if(G.x>.5){/* gespiegelt: wo der Blick die Oberfläche trifft, bricht ihn das Wasser */vec3 P=vec3(w.x,-w.y,w.z);vec2 o=mix(F.xyz,P,F.y/max(F.y-P.y,1e-4)).xz;float r=.5+.5*sin(o.y*19.+O.x*3.+sin(o.x*13.+O.x*1.7)*2.3);k*=(.62+.55*r)*exp(-w.y*.16);}
f=fertig(k*G.z,gl_FragCoord.xy/R.xy,S,G.y);}`,
 /* Boden und Himmel in einem: Straßen mit Verkehr, der Fluss mit seinen Ufern, darüber Dunst und Sterne. Wo sich etwas spiegelt, ist der Boden durchsichtig. */
 HIMMEL=`uniform sampler2D S;uniform vec4 G;out vec4 f;
float li(float x,float b,float p){return clamp((b-abs(x))/p+.5,0.,1.)*min(1.,b/(.5*p));}
/* eine Spur: Lichter, die hintereinander fahren */
float spur(float d,float s,float n,float r,float p,float q){float v=.9+1.1*wurf(vec2(n,r+3.)),u=s*1.7*r-O.x*v*1.7+n*7.31,k=floor(u),x=fract(u)-.5,da=step(.38,wurf(vec2(k,n*3.1+r)));float a=exp(-x*x/(.0042+q*q*2.9))*.0648/sqrt(.0042+q*q*2.9);return li(d,.020,p)*mix(da*a,.26,smoothstep(.15,.5,q*1.7));}
void main(){vec2 s=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/F.w;vec3 d=normalize(s.x*X.xyz+s.y*Y.xyz+V.xyz);vec3 k;float deck=1.;
 if(d.y<-.0005){float l=-F.y/d.y;vec2 P=F.xz+d.xz*l,p=max(vec2(abs(dFdx(P.x))+abs(dFdy(P.x)),abs(dFdx(P.y))+abs(dFdy(P.y)))*.75,vec2(1e-4));if(l>300.)p=vec2(3.);float gp=max(p.x,p.y),hoch=smoothstep(.02,.12,gp),welle=wellen(P),nass=wasser(P),um=length((P-vec2(0.,14.))*vec2(1.,.75)),stadt=exp(-pow(um/62.,2.))+.12*exp(-um/80.);
  /* große und kleine Viertel: von oben ist nicht alles gleich hell */vec2 v=P*.085;float vier=.35+.65*sin(v.x*1.7+sin(v.y*2.3)*1.4)*sin(v.y*1.9+sin(v.x*1.3)*1.7),netz=.42+.85*max(vier,0.);
  vec2 n=floor(P+.5),x=P-n;vec2 haupt=step(abs(mod(n+600.,6.)-3.),vec2(.5));
  float an=smoothstep(${(WECHSEL+.1).toFixed(3)},${Z(6)},O.x+.35-um*.006),sx=(spur(x.x-.055,P.y,n.x,1.,p.x,p.y)+spur(x.x+.055,P.y,n.x,-1.,p.x,p.y)),sz=(spur(x.y-.055,P.x,n.y+91.,1.,p.y,p.x)+spur(x.y+.055,P.x,n.y+91.,-1.,p.y,p.x)),
   bord=(li(abs(x.x)-.125,.0045,p.x)*(1.+2.2*haupt.x)*step(.13,abs(x.y))+li(abs(x.y)-.125,.0045,p.y)*(1.+2.2*haupt.y)*step(.13,abs(x.x)))*.30,schein=(exp(-abs(x.x)*17.)*(1.+1.5*haupt.x)+exp(-abs(x.y)*17.)*(1.+1.5*haupt.y))*mix(.085,.15,hoch);
  float ende=1.+1.6*smoothstep(${Z(12)},${(AUFTAKTZERFALL-.1).toFixed(3)},O.x),str=(sx*mix(1.+.9*haupt.x,.42+3.6*haupt.x,hoch)+sz*mix(1.+.9*haupt.y,.42+3.6*haupt.y,hoch))*1.25+bord*(1.-.5*hoch)+schein*.55*mix(1.,.55,hoch);
  k=vec3(.004,.011,.026)+blau(str*ende*(.95+2.1*welle+.35*O.y)*mix(1.,1.45,hoch))*netz;k+=GOLD*(sx*step(x.x,0.)+sz*step(0.,x.y))*.55*netz*step(wurf(n+17.),.55);
  /* aus der Höhe ist jedes Haus ein Lichtpunkt */vec2 h=P*3.+.5,hn=floor(h);float hz=wurf(hn);k+=mix(vec3(.30,.62,1.),vec3(.95,.97,1.),wurf(hn+9.))*step(.62,hz)*exp(-dot(fract(h)-.5,fract(h)-.5)*16.)*hoch*(1.-smoothstep(.25,.9,gp)*.45)*netz*1.05*(1.-.85*smoothstep(${Z(8)},${Z(9)},O.x)*step(abs(P.x),36.)*step(abs(P.y-19.),45.));
  k*=stadt*an*mix(1.,1.9,hoch);
  /* das Wasser, am Ufer eine Lichterkette */float w=smoothstep(-gp,gp,nass),kette=exp(-pow((abs(nass)-.035)/max(.014,gp*.6),2.))*min(1.,.014/gp*1.6+.12)*(.55+.75*step(.5,fract((P.y+P.x)*4.))*(1.-hoch));vec3 see=vec3(.004,.014,.036)+DUNST*1.1*pow(1.+d.y,4.)+vec3(.20,.50,1.)*.05*pow(max(sin(P.y*17.+O.x*2.6+sin(P.x*9.-O.x*1.3)*2.1),0.),14.)*(1.-hoch)*stadt;k=mix(k,see,w);k+=blau(kette*(.95+1.6*welle+.5*O.y)*ende)*an*min(stadt*1.6,1.);
  /* in der Mitte der Insel bündelt sich alles */float zi=length(P-vec2(${MX.toFixed(4)},${ZIELZ}.));k+=blau((li(zi-1.55,.012,gp)+li(zi-1.95,.006,gp)*.7)*1.1*ende)*an;
  float dunst=dicht(l)*mix(1.,.12,smoothstep(-.12,-.7,d.y));dunst=max(dunst,smoothstep(-.05,-.001,d.y));k=mix(k,DUNST*(1.+.8*welle)+(DUNST*.35+vec3(.05,.14,.34)*.36)*exp(d.y*30.),dunst);deck=1.-mix(.13,.74,w)*(1.-hoch)*G.x*(1.-dunst);}
 else{float h=d.y;k=DUNST*(exp(-h*5.5)*1.25+.10)+vec3(.05,.14,.34)*exp(-h*30.)*.36;vec2 a=vec2(atan(d.x,d.z)*90.,d.y*130.),n=floor(a),r=fract(a)-.5;float z=wurf(n+400.);k+=vec3(.75,.88,1.)*step(.975,z)*exp(-dot(r,r)*60.)*smoothstep(.06,.35,h)*.9;}
 f=fertig(k*G.z,gl_FragCoord.xy/R.xy,S,G.y);f*=deck;}`,
 /* Der Überzug: die Wolken, durch die alles hindurchstürzt, der Riss darin mit der Gitarre, und am Ende der Kern, der über der Mitte aufgeht. E: Ort, Maß und Stärke des Kerns. */
 WOLKEN=`uniform vec4 O,E;out vec4 f;
float w2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float rau(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(w2(i),w2(i+vec2(1.,0.)),f.x),mix(w2(i+vec2(0.,1.)),w2(i+1.),f.x),f.y);}
float bausch(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*rau(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
void main(){vec2 p=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y)*2.;float l=length(p),t=O.x;vec3 k=vec3(0.);float a=0.;
 /* vier Schichten, jede kommt von weit unten heran und fliegt vorbei */
 const float AN=${(AUFTAKTSOG+.27).toFixed(3)},AUS=${(S[6]+.30).toFixed(3)};if(t>AN&&t<AUS+.5){for(int i=0;i<5;i++){float fi=float(i),u=(t-AN-fi*.135)/.58;if(u<=0.||u>=1.)continue;float gr=mix(7.,.55,1.-pow(1.-u,1.6)),dichte=bausch(p*gr*(1.+.12*l)+fi*17.3),rand=mix(.56,.34,smoothstep(0.,.5,u)),b=smoothstep(rand,rand+.30,dichte)*smoothstep(0.,.28,u)*(1.-smoothstep(.72,1.,u));
   float tl=bausch(p*gr*(1.+.12*l)+fi*17.3+vec2(.16,-.20));vec3 w=mix(vec3(.022,.070,.19),vec3(.95,1.15,1.40),clamp((dichte-tl)*3.2+.30,0.,1.))*(.42+.70*dichte);k=mix(k,w,b);a=a+b*(1.-a);}
  /* im dichtesten Augenblick ist alles Nebel */float voll=smoothstep(${(WECHSEL-.30).toFixed(3)},${(WECHSEL-.05).toFixed(3)},t)*(1.-smoothstep(${(WECHSEL+.03).toFixed(3)},${(S[6]+.10).toFixed(3)},t-l*.10+.05));vec2 zq=p*mix(2.6,.7,clamp((t-AN)/.9,0.,1.))+5.;float d1=bausch(zq),d2=bausch(zq+vec2(.14,-.18));vec3 n=mix(vec3(.022,.070,.19),vec3(.95,1.15,1.40),clamp((d1-d2)*2.8+.42*d1+.05,0.,1.))*(.40+.55*d1);k=mix(k,n,voll);a=max(a,voll);}
 k*=a;/* der Kern */float m=length((gl_FragCoord.xy-vec2(E.x,R.y-E.y))/E.z);k+=E.w*(vec3(.93,.98,1.)*exp(-m*m*30.)*1.3+vec3(.44,.80,1.)*exp(-m*5.)*.55+vec3(.10,.31,.84)*exp(-m*1.7)*.20);k=1.-exp(-k*1.05);f=vec4(k,max(a,0.));}`;
 /* die Spitze des höchsten Hauses: Dort geht der Kern auf */
 return{SPITZE:[MX,13.2,ZIELZ],WECHSEL,flug,kasten,wuerfel,lichter,umriss,KAMERA,LICHT,HAUSV,HAUSF,HIMMEL,WOLKEN,ZIEL:[MX,ZIELZ]}}
