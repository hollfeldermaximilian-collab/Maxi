/* Der zweite Teil des Auftakts, nach der Weltkugel: Auf einem runden Projektortisch steht eine Stadt als Hologramm, mitten in einem dunklen Raum. Die Kamera kreist darum, in die Stadt hinein fliegt sie nie.
   Mit dem Schlagzeug wachsen die Häuser aus dem Plan, und Schlag für Schlag kommen die Teile des höchsten Hauses herangeflogen und rasten ein; wo sie hingehören, steht vorher schon die Zeichnung.
   Zuletzt setzt sich der Reaktor obenauf und zündet: Von ihm aus läuft der Strom durch die Straßen, und überall gehen die Lichter an. Dann steigt die Kamera senkrecht darüber, und aus dem Licht wird L.E.O.
   Alles ist gerechnet, nichts geladen. Ein Häuserblock misst 1, Höhe ist y, das höchste Haus steht im Ursprung. Wo alles steht, hängt allein an der Zeit.
   auftaktStadt() gibt alles her, passend zu den Anschlägen, die gerade gelten: flug(t) sagt, wo die Kamera ist; kasten() und lichter(n) geben die Häuser und die Lichtpunkte; HAUSV, HAUSF, TISCHF und LICHTF sind die Schattierer dazu. 20-auftakt-bild.js malt damit. */
function auftaktStadt(){const S=AUFTAKTSCHLAG,/* Halbmesser des Tisches und Höhe des Reaktors */TISCH=13,HOCH=11.4,/* ab hier gilt die Stadt statt der Weltkugel; der Wechsel liegt kurz vor dem Anschlag, mitten im Flug der Punkte */WECHSEL=S[6]-.03,/* so lange vorher und nachher fliegen die Punkte der Erde auf ihre Plätze im Plan */VOR=.42,NACH=.26,/* mit diesem Schlag zündet der Reaktor */ZUEND=S[17],
 klein=x=>x<0?0:x>1?1:x,aus=x=>1-(1-klein(x))**4,
 /* der Fluss: seine Mitte und seine halbe Breite bei z; in der Mitte teilt er sich um eine Insel */
 mitte=z=>1.9*Math.sin(z*.21)+1.1*(Math.sin(z*.09+1.3)-Math.sin(1.3)),breite=z=>1.15+2.7*Math.exp(-((z/3.4)**2)),INSEL=2.35;
 /* Die Fahrt der Kamera: Zeit, Abstand von der Mitte, Höhe, Höhe des Punkts, auf den sie schaut, Brennweite. Dazwischen läuft sie in einem weichen Bogen durch. */
 const FAHRT=[[WECHSEL,5,50,0,.66],[S[7],19,34,.6,.74],[S[8]+.08,29.5,21,2.6,.74],[S[10],32.5,15,4.1,.73],[S[13],29,13.2,5.3,.76],[S[15],21.5,14,7.8,.80],[S[17],15,17,9.3,.78],[S[18]+.22,8.6,22.6,8.8,.68],[S[19]+.24,1.5,27,6,.56],[AUFTAKTZERFALL+.9,.01,29,0,.52]],
  STEIG=FAHRT.map((k,i,F)=>{const a=F[Math.max(0,i-1)],b=F[Math.min(F.length-1,i+1)];return k.map((_,j)=>i===F.length-1?0:(b[j]-a[j])/(b[0]-a[0]))});
 /* hochkant ist weniger Platz zur Seite, da steht sie weiter weg. Jeder Schlag dreht den Tisch um eine kleine Raste weiter. */
 const flug=(t,eng=false)=>{let i=0;while(i<FAHRT.length-2&&t>FAHRT[i+1][0])i++;const A=FAHRT[i],B=FAHRT[i+1],d=B[0]-A[0],u=klein((t-A[0])/d),u2=u*u,u3=u2*u,h=j=>A[j]*(2*u3-3*u2+1)+STEIG[i][j]*d*(u3-2*u2+u)+B[j]*(3*u2-2*u3)+STEIG[i+1][j]*d*(u3-u2);
  let w=.35+.36*(t-S[8])-.9*Math.exp(-Math.max(0,t-WECHSEL)*1.7);for(let k=8;k<18;k++)if(t>S[k])w+=.055*(1-Math.exp(-(t-S[k])*9));const fern=eng?1.42:1,r=Math.max(.01,h(1))*fern,ty=h(3),y=ty+(h(2)-ty)*fern;
  return{x:-r*Math.sin(w),y,z:-r*Math.cos(w),w,n:-Math.atan2(y-ty,r),r:0,f:h(4)}},
  /* wie weit der Plan der Stadt schon aufgedeckt ist */
  weite=t=>TISCH*aus((t-WECHSEL)/.85);
 /* gleichbleibender Zufall: Die Stadt steht jedes Mal gleich da */
 const wurf=s=>()=>(s=s*16807%2147483647)/2147483647;
 let HAEUSER=null;
 const haeuser=()=>{if(HAEUSER)return HAEUSER;const z=wurf(7919),L=[];
  for(let j=-14;j<14;j++)for(let i=-14;i<14;i++){const x=i+.5,y=j+.5,d=Math.abs(x-mitte(y)),f=Math.hypot(x,y),q=[z(),z(),z(),z(),z()];if(f<INSEL+.4||f>TISCH-.55||d<breite(y)+.52)continue;/* Plätze und Parks bleiben frei */if(q[0]<.06)continue;
   const nah=Math.exp(-((Math.max(0,d-1.4)/4.6)**2)),kern=Math.exp(-((f/7.5)**2)),h=(.34+1.25*nah+1.9*kern)*(.34+1.15*q[1]**1.5),hx=.27+.13*q[2],hz=.27+.13*q[3],art=q[4]<.42?0:q[4]<.66?1:q[4]<.84?2:3;
   L.push({x,z:y,hx,hz,y0:0,y1:h,s:q[2]*7.1+q[3],art,fern:f});
   if(h>1.1&&q[3]>.35){const k=.58+.2*q[1];L.push({x,z:y,hx:hx*k,hz:hz*k,y0:h,y1:h*(1.18+.22*q[2]),s:q[1]*5.3+q[2],art,fern:f});if(h>1.9&&q[2]>.45)L.push({x,z:y,hx:.016,hz:.016,y0:h*1.18,y1:h*(1.5+.25*q[1]),s:q[0],art:5,fern:f})}}
  /* Das höchste Haus, Teil für Teil: der Schlag, mit dem es einrastet, halbe Breiten, unten, oben, Art und, wenn es nicht in der Mitte sitzt, wo */
  const T=(k,hx,hz,y0,y1,art=4,x=0,z=0)=>L.push({x,z,hx,hz,y0,y1,s:L.length*.37%7,art,fern:-9,k});
  T(8,1.28,1.28,0,.34);T(8,1.05,1.05,.34,.52,5);T(9,.80,.80,.52,3.5);for(const a of[-1,1])for(const b of[-1,1])T(10,.13,.13,.34,4.7,4,a*.92,b*.92);T(11,.64,.64,3.62,6.4);T(11,.98,.98,3.5,3.62,5);for(const a of[-1,1]){T(12,.10,.42,4.5,8.1,4,a*.80,0);T(12,.42,.10,4.5,8.1,4,0,a*.80)}
  T(13,.48,.48,6.52,9.0);T(13,.84,.84,6.4,6.52,5);T(14,.34,.34,9.1,10.7);T(14,.66,.66,9.0,9.1,5);for(const a of[-1,1]){T(15,.05,.16,9.1,HOCH-.05,5,a*.52,0);T(15,.16,.05,9.1,HOCH-.05,5,0,a*.52)}T(16,.20,.20,10.7,11.2,5);T(16,.032,.032,11.2,13.3,5);
  L.sort((a,b)=>a.fern-b.fern);return HAEUSER=L};
 /* je Kasten acht Werte: Mitte, halbe Maße | unten, oben, Saat, Art; die Teile des höchsten Hauses tragen Schlag und Art in einer negativen Zahl */
 const kasten=()=>{const L=haeuser(),F=new Float32Array(L.length*8);L.forEach((h,i)=>F.set([h.x,h.z,h.hx,h.hz,h.y0,h.y1,h.s,h.k?-(h.k*10+h.art):h.art],i*8));return F},teile=()=>haeuser().filter(h=>h.k).length;
 /* ein Würfel ohne Boden: Ecke und Seite (0 und 1 quer, 2 und 3 längs, 4 oben) */
 const wuerfel=()=>{const V=[],f=(n,e)=>{for(const k of[0,1,2,2,1,3])V.push(...e[k],n)};f(0,[[-1,0,1],[1,0,1],[-1,1,1],[1,1,1]]);f(1,[[1,0,-1],[-1,0,-1],[1,1,-1],[-1,1,-1]]);f(2,[[1,0,1],[1,0,-1],[1,1,1],[1,1,-1]]);f(3,[[-1,0,-1],[-1,0,1],[-1,1,-1],[-1,1,1]]);f(4,[[-1,1,1],[1,1,1],[-1,1,-1],[1,1,-1]]);return new Float32Array(V)};
 /* Lichtpunkte: an Kanten und Dächern (w unter .5, am höchsten Haus mit dem Schlag darin), im Verkehr (1), in der Luft (2), im Reaktor und im Strom hinauf zu ihm (3). Die ersten paar Tausend allein ergeben schon das Bild. */
 const lichter=(n,F,ab=0)=>{const L=haeuser().filter(h=>!(h.k&&h.hx<.04)),zuf=Math.random,nah=L.length;for(let i=ab;i<n;i++){const k=i*4,a=i%16;
   if(a<10){const h=L[Math.floor(nah*zuf()**1.5)],u=zuf(),sx=zuf()<.5?-1:1,sz=zuf()<.5?-1:1;let x=sx,z=sz,y=h.y0+(h.y1-h.y0)*zuf();if(u<.42);else if(u<.72){y=h.y1;if(zuf()<.5)x=zuf()*2-1;else z=zuf()*2-1}else if(zuf()<.5)x=zuf()*2-1;else z=zuf()*2-1;F[k]=h.x+x*h.hx*1.004;F[k+1]=Math.max(y,.004);F[k+2]=h.z+z*h.hz*1.004;F[k+3]=h.k?.1+h.k*.01:0}
   else if(a<12){const laengs=zuf()<.5,r=zuf()<.5?-1:1;F[k]=Math.round((zuf()+zuf()-1)*12)+r*.055;F[k+1]=zuf();F[k+2]=laengs?r:2*r;F[k+3]=1}
   else if(a<14){const oben=zuf()<.45;F[k]=oben?.95+.34*(zuf()+zuf()-1):.35+.9*zuf();F[k+1]=zuf()*6.2832;F[k+2]=oben?-zuf()*.99:zuf()*.999+.001;F[k+3]=3}
   else{F[k]=zuf();F[k+1]=zuf();F[k+2]=zuf();F[k+3]=2}}return F};
 /* für die kleine Fassung ohne Grafikchip: die Kanten der Häuser als Punktlinien, beide Ufer, die Ringe des Tisches und oben der Reaktor (w 4) */
 const umriss=()=>{const V=[];for(const h of haeuser()){if(!h.k&&(h.y1-h.y0<.5||h.fern>10.5))continue;const w=h.k?.1+h.k*.01:0,n=Math.max(2,Math.round((h.y1-h.y0)*(h.k?7:3.4))),q=h.hx<.05?1:h.k?5:3;for(const[a,b]of h.hx<.05?[[0,0]]:[[-1,-1],[1,-1],[1,1],[-1,1]])for(let i=0;i<=n;i++)V.push(h.x+a*h.hx,h.y0+(h.y1-h.y0)*i/n,h.z+b*h.hz,w);for(let i=1;i<q;i++){const u=2*i/q-1;V.push(h.x+u*h.hx,h.y1,h.z-h.hz,w,h.x+u*h.hx,h.y1,h.z+h.hz,w,h.x-h.hx,h.y1,h.z+u*h.hz,w,h.x+h.hx,h.y1,h.z+u*h.hz,w)}}
  const kreis=(r,n,y,w)=>{for(let i=0;i<n;i++)V.push(Math.cos(i*6.2832/n)*r,y,Math.sin(i*6.2832/n)*r,w)};for(let z=-13;z<13;z+=.17)for(const s of[-1,1]){const x=mitte(z)+s*breite(z);if(Math.hypot(x,z)<TISCH)V.push(x,.01,z,0)}kreis(INSEL,70,.01,0);kreis(TISCH+.2,420,0,0);kreis(TISCH+1.6,200,0,0);kreis(TISCH+3.4,120,0,0);for(const r of[.6,.95,1.3])kreis(r,40+r*30|0,HOCH,4);return Float32Array.from(V)};
 const Z=i=>S[i].toFixed(3),
 /* F: Ort der Kamera und Brennweite in Bildpunkten. X, Y, V: rechts, oben, voraus. O: Zeit, Lautstärke, Vergehen am Ende, Durchsicht zur Seite. W: wie lange die letzten drei Schläge her sind, und wie weit der Plan reicht. */
 KAMERA=`uniform vec4 F,X,Y,V,O,W;
const float NAH=.05,FERN=160.,ZEIT[20]=float[20](${S.slice(0,20).map(s=>s.toFixed(3)).join()});
vec3 sicht(vec3 p){p-=F.xyz;return vec3(dot(X.xyz,p),dot(Y.xyz,p),dot(V.xyz,p));}
float tiefe(float z){return (FERN+NAH)/(FERN-NAH)-2.*FERN*NAH/((FERN-NAH)*z);}
vec4 schirm(vec3 v){return vec4((C.xy/R.xy*vec2(2.,-2.)+vec2(-1.,1.))*v.z+v.xy*F.w*2./R.xy,((FERN+NAH)*v.z-2.*FERN*NAH)/(FERN-NAH),v.z);}
float wurf(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float mitte(float z){return 1.9*sin(z*.21)+1.1*(sin(z*.09+1.3)-${Math.sin(1.3).toFixed(6)});}
/* wie weit p im Wasser liegt; unter 0 an Land */
float wasser(vec2 p){float e=p.y/3.4;return min(1.15+2.7*exp(-e*e)-abs(p.x-mitte(p.y)),length(p)-${INSEL});}
/* Die Häuser wachsen mit den Schlägen: ein Teil sofort, der Rest mit einem der nächsten; sie schießen etwas über und kommen zur Ruhe */
float feder(float x){return x<=0.?0.:1.-exp(-x*8.)*cos(x*13.);}
float wuchs(vec2 z){float h=wurf(z+3.7),k=wurf(z*1.7+11.),t=O.x,s=length(z)*.013,a=h<.45?1.:.30+.3*k,n=k<.4?${Z(9)}:k<.7?${Z(10)}:${Z(12)};return .012+.03*smoothstep(${Z(7)},${Z(8)},t)+.96*(a*feder(t-${Z(8)}-s)+(1.-a)*feder(t-n-s*.5));}
/* jeder Schlag schickt eine Welle aus Licht durch die Straßen; am Ende laufen sie in der Mitte zusammen */
float welle(float t,float d){if(t<0.||t>1.1)return 0.;float e=d-21.*t;return exp(-e*e*(e>0.?3.:.35))*exp(-t*2.6);}
float wellen(vec2 p){float d=length(p),s=welle(W.x,d)+welle(W.y,d)+welle(W.z,d);if(O.x>${Z(18)})for(int i=0;i<3;i++){float r=(${(AUFTAKTZERFALL+.04).toFixed(3)}-float(i)*.17-O.x)*22.,e=d-r;if(r>0.&&r<14.)s+=1.3*exp(-e*e*(e<0.?2.5:.35));}return s;}
/* wohin der Strom schon gekommen ist, seit der Reaktor läuft; 1: dort brennt Licht */
float strom(float d){return smoothstep(-.9,.9,(O.x-${ZUEND.toFixed(3)})*19.-d);}
float front(float d){float e=(O.x-${ZUEND.toFixed(3)})*19.-d;return O.x<${ZUEND.toFixed(3)}?0.:exp(-e*e*.9);}
/* Blau wie überall auf der Seite: dunkel, hell, weiß */
vec3 blau(float i){return mix(vec3(.09,.31,.84),vec3(.44,.80,1.),clamp(i,0.,1.))*i+vec3(.93,.98,1.)*max(i-.8,0.)*.7;}
const vec3 GOLD=vec3(1.,.70,.36);
float li(float x,float b,float p){return clamp((b-abs(x))/p+.5,0.,1.)*min(1.,b/(.5*p));}
`,LICHT=`vec4 fertig(vec3 k,vec2 u,sampler2D s,float schimmer){k=1.-exp(-(k+texture(s,u).rgb*schimmer)*(1.-O.z));k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.*(1.-O.w);return vec4(max(k,0.),max(1.-O.w,max(k.r,max(k.g,k.b))));}
`,
 /* Ein Haus oder ein Teil. G.x: 1 = nur die Zeichnung, durchsichtig; G.y: wie viel Schimmer dazukommt; G.z: Helligkeit, wo es keinen gibt. I: Blitz beim Einrasten, wie weit das Teil noch weg ist. */
 HAUSV=`in vec4 p,a,b;uniform vec4 G;out vec3 w;out vec2 q;flat out vec4 M,J;flat out vec2 I;void main(){float fest=step(b.w,-.5),code=abs(b.w),k=fest*floor(code/10.+.001),g=1.,da=1.;I=vec2(0.);float seite=p.w<1.5?a.z:a.w;
vec3 v=vec3(a.x+p.x*a.z,mix(b.x,b.y,p.y),a.y+p.z*a.w);
if(fest>.5){float t=O.x-ZEIT[int(k)],u=clamp(1.+t/.58,0.,1.),weg=1.-pow(u,1.7);if(G.x>.5&&G.x<1.5){weg=0.;da=O.x<${Z(6)}?0.:t<0.?smoothstep(${Z(6)},${Z(7)},O.x-b.x*.03):0.;}else da=step(.001,u);
 q=p.w>3.5?vec2(p.x*a.z,p.z*a.w):vec2((p.w<1.5?p.x:p.z)*seite,v.y);
 /* es kommt von außen, dreht sich dabei ein und sitzt genau auf dem Schlag */float wi=weg*1.5*(mod(k,2.)<.5?1.:-1.),c=cos(wi),s=sin(wi);vec2 ri=length(a.xy)>.1?normalize(a.xy):vec2(cos(k*2.4),sin(k*2.4));v.xz=mat2(c,s,-s,c)*v.xz+ri*weg*8.5;v.y+=weg*(1.2+2.6*fract(k*.37));I=vec2(t>0.?exp(-t*4.2):0.,weg);}
else{g=wuchs(a.xy);v.y*=g;q=p.w>3.5?vec2(p.x*a.z,p.z*a.w):vec2((p.w<1.5?p.x:p.z)*seite,v.y);da=step(length(a.xy),W.w-.4)*(G.x>.5&&G.x<1.5?0.:1.);}
w=v;M=vec4(p.w>3.5?a.z:seite,p.w>3.5?a.w:b.y*g,b.x*g,p.w);J=vec4(b.z,code-10.*k,wurf(a.xy*1.3+5.+b.z),fest>.5?1.:g);gl_Position=da<.01?vec4(9.,9.,9.,1.):schirm(sicht(v));if(G.x>.5)I.x=G.x>1.5?da*.34*smoothstep(${Z(8)},${Z(9)},O.x):da;}`,
 HAUSF=`uniform sampler2D S;uniform vec4 G;in vec3 w;in vec2 q;flat in vec4 M,J;flat in vec2 I;out vec4 f;
void main(){vec2 px=max(fwidth(q),vec2(1e-5));int art=int(J.y+.5);float ra=max(px.x,px.y),i=0.,e=O.y;
/* die Zeichnung: nur die Kanten und feine Schnittlinien; so scheinen auch die verdeckten Kanten schwach durch */
if(G.x>.5){if(M.w>3.5){vec2 d=M.xy-abs(q);i=li(min(d.x,d.y)-.006,.006,ra);}else i=max(li(M.x-abs(q.x)-.006,.006,px.x),max(li(M.y-q.y-.006,.006,px.y),li(q.y-M.z-.006,.006,px.y)*.7))+(G.x>1.5?0.:.22)*li(abs(fract(q.y/.36+O.x*.25)-.5)*.36,.004,px.y);f=vec4(blau(i*1.05*I.x)*(1.-O.z)*G.z,0.);return;}
float mi=length(w.xz),weit=length(w-F.xyz),wl=wellen(w.xz),st=strom(mi),fr=front(mi),bau=step(3.5,J.y);vec3 k=vec3(.003,.009,.022);
if(M.w>3.5){/* das Dach: Rand, darauf Leitungen wie auf einem Baustein */vec2 h=M.xy,d=h-abs(q),c=q/h;float s=min(d.x,d.y),z=J.z,rand=li(s-.012,.007,ra)*.95+.20*exp(-s*22.),inn=li(max(abs(c.x),abs(c.y))*min(h.x,h.y)-min(h.x,h.y)*(.42+.3*z),.005,ra)*.5+li(c.x*h.x-h.x*.2*(z-.5),.004,px.x)*step(abs(c.y),.62)*.28;i=(rand+inn*(art==5?0.:1.))*mix(1.,.34,smoothstep(.10,.45,ra/min(h.x,h.y)))*(.85+.60*z*z+.2*st+1.3*wl+1.6*fr+.5*bau);}
else{float y=q.y,oben=M.y-y,ecke=M.x-abs(q.x),hell=.45+.55*J.z;
 /* die Wand selbst: ein Hauch Blau, unten heller vom Licht der Straße */k+=vec3(.030,.090,.21)*exp(-y*2.2)*.55+vec3(.004,.016,.042)*(M.w<1.5?1.:1.7);
 if(art<4){vec2 zelle=art==1?vec2(.125,.060):art==2?vec2(.042,.155):vec2(.045,.056),g=q/zelle+vec2(J.x*9.,0.),n=floor(g),r=abs(fract(g)-.5);float z=wurf(n+J.x*31.+M.w*17.),z2=wurf(n.yx*1.9+J.x*7.),an=step(art==3?.80:.46,z),p=max(px.x/zelle.x,px.y/zelle.y);
  float form=clamp((.34-r.x)/(px.x/zelle.x)+.5,0.,1.)*clamp(((art==2?.44:.27)-r.y)/(px.y/zelle.y)+.5,0.,1.),licht=mix(form*an*(.30+.9*z2*z2),.145*(art==3?.4:1.),smoothstep(.45,1.3,p));/* manche schalten im Takt der Musik; richtig hell wird es erst mit dem Strom */licht*=(.72+.75*e*step(.6,wurf(n+41.)))*(.16+1.02*st)+.5*wl*.4+2.2*fr;
  vec3 farbe=mix(vec3(.26,.60,1.),vec3(.80,.93,1.),z2);if(wurf(n*1.3+77.)>.86)farbe=GOLD*1.25;k+=farbe*licht*hell*1.15;
  /* vorher zeigt die Zeichnung nur die Geschosse */k+=blau(li(abs(fract(y/.17)-.5)*.17,.0035,px.y)*.42*(1.-st));}
 else if(art==4){/* das höchste Haus: leuchtende Rippen und Ringe; seit der Reaktor läuft, schießt das Licht hinauf */float r=abs(fract(q.x/.155)-.5)*.155,lauf=pow(.5+.5*sin(y*2.1-O.x*13.),6.)*(.35+.9*st);k+=blau(li(r,.0055,px.x)*(.42+1.5*lauf+.8*e)+li(abs(fract(y/.42)-.5)*.42,.005,px.y)*.38)+vec3(.05,.16,.40)*(.16+lauf*.6+.35*st);}
 else k+=vec3(.05,.16,.40)*(.25+.5*st);
 /* Kanten: der holografische Rand; solange das Haus wächst, glüht seine Oberkante */
 float senk=li(ecke-.008,.0060,px.x),quer=li(oben-.008,.006,px.y),neu=smoothstep(.02,.5,abs(J.w-1.))*step(.05,J.w);i=(senk*1.05+quer*1.45)*hell*(.95+1.5*wl+.3*st)+exp(-oben*9.)*(.60*neu+.05)+bau*(senk*.75+quer*.85)+.12*wl*exp(-ecke*14.)+(art==5&&M.x<.06?.25+.85*bau:0.);}
/* auf dem Weg hierher leuchtet ein Teil bernsteinfarben, im Augenblick des Einrastens weiß */
/* ein Blatt aus Licht fährt von unten herauf und zeichnet an allem, was es schneidet, den Umriss */{float e=w.y-fract((O.x-${Z(8)})/1.05)*17.+.6;i+=(exp(-e*e*90.)*1.1+(e<0.?exp(e*2.2)*.22:0.))*step(${Z(8)},O.x)*(M.w>3.5?.25:1.);}
vec3 kante=blau(i);if(bau>.5){kante=mix(kante,GOLD*(i*4.2+.05),smoothstep(.0,.10,I.y));k=mix(k,GOLD*dot(k,vec3(.16)),smoothstep(0.,.12,I.y));kante+=vec3(.50,.78,1.)*I.x*(.42+1.1*i);}k+=kante;
k*=(1.35-.35*st)*mix(1.,.75,smoothstep(18.,46.,weit));f=fertig(k*G.z,gl_FragCoord.xy/R.xy,S,G.y);}`,
 /* Der Raum: schwarz, darin der Tisch mit dem Plan der Stadt, ihren Straßen, dem Verkehr und dem Fluss. Um ihn herum glimmt der Boden. */
 TISCHF=`uniform sampler2D S;uniform vec4 G;out vec4 f;
/* eine Spur: Lichter, die hintereinander fahren */
float spur(float d,float s,float n,float r,float p,float q){float v=.9+1.1*wurf(vec2(n,r+3.)),u=s*1.7*r-O.x*v*1.7+n*7.31,k=floor(u),x=fract(u)-.5,da=step(.38,wurf(vec2(k,n*3.1+r)));float a=exp(-x*x/(.0042+q*q*2.9))*.0648/sqrt(.0042+q*q*2.9);return li(d,.020,p)*mix(da*a,.26,smoothstep(.15,.5,q*1.7));}
void main(){vec2 s=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/F.w;vec3 d=normalize(s.x*X.xyz+s.y*Y.xyz+V.xyz);float rad=W.w;vec3 k=vec3(.0030,.0070,.0145)*(.5+.5*exp(-dot(s,s)*1.5));
 if(d.y<-.0005){float l=-F.y/d.y;vec2 P=F.xz+d.xz*l,p=max(vec2(abs(dFdx(P.x))+abs(dFdy(P.x)),abs(dFdx(P.y))+abs(dFdy(P.y)))*.75,vec2(1e-4));if(l>140.)p=vec2(3.);float gp=max(p.x,p.y),zi=length(P),drin=clamp((rad-zi)/gp+.5,0.,1.),da=smoothstep(${WECHSEL.toFixed(3)},${Z(7)},O.x);
  /* der Boden rund um den Tisch */float a=max(zi-rad,0.);k+=(vec3(.025,.085,.22)*exp(-a*.34)*.60+vec3(.05,.17,.42)*exp(-a*2.2)*.35)*(1.-drin)*(.75+.5*O.y)*da;
  if(drin>0.){float hoch=smoothstep(.02,.12,gp),wl=wellen(P),nass=wasser(P),st=strom(zi),fr=front(zi);vec2 v=P*.11;float netz=.55+.6*max(.35+.65*sin(v.x*1.7+sin(v.y*2.3)*1.4)*sin(v.y*1.9+sin(v.x*1.3)*1.7),0.);
   vec2 n=floor(P+.5),x=P-n,haupt=step(abs(mod(n+600.,6.)-3.),vec2(.5));
   float sx=(spur(x.x-.055,P.y,n.x,1.,p.x,p.y)+spur(x.x+.055,P.y,n.x,-1.,p.x,p.y)),sz=(spur(x.y-.055,P.x,n.y+91.,1.,p.y,p.x)+spur(x.y+.055,P.x,n.y+91.,-1.,p.y,p.x)),
    bord=(li(abs(x.x)-.125,.0045,p.x)*(1.+2.2*haupt.x)*step(.13,abs(x.y))+li(abs(x.y)-.125,.0045,p.y)*(1.+2.2*haupt.y)*step(.13,abs(x.x)))*.62,schein=(exp(-abs(x.x)*17.)*(1.+1.5*haupt.x)+exp(-abs(x.y)*17.)*(1.+1.5*haupt.y))*mix(.085,.15,hoch);
   float str=(sx*mix(1.+.9*haupt.x,.42+3.6*haupt.x,hoch)+sz*mix(1.+.9*haupt.y,.42+3.6*haupt.y,hoch))*(.25+1.25*st)+bord*(1.25-.5*st)*(1.-.4*hoch)+schein*(.25+.5*st);
   vec3 q=vec3(.004,.012,.029)+blau(str*(.95+2.1*wl+2.4*fr+.35*O.y)*mix(1.05,1.6,hoch))*netz;q+=GOLD*(sx*step(x.x,0.)+sz*step(0.,x.y))*.60*netz*step(wurf(n+17.),.55)*st;
   /* solange die Häuser fehlen, liegen ihre Grundrisse im Plan */vec2 h=abs(fract(P)-.5);float hz=wurf(floor(P)),gr=.27+.11*hz;q+=blau(li(max(h.x,h.y)-gr,.008,gp)*.85*step(.06,hz)*(1.-.8*smoothstep(${Z(8)},${Z(9)},O.x)))*(1.-step(-.4,nass));
   /* das Wasser mit seinen Tiefenlinien, am Ufer eine Lichterkette */float w=smoothstep(-gp,gp,nass),kette=exp(-pow((abs(nass)-.035)/max(.014,gp*.6),2.))*min(1.,.014/gp*1.6+.12)*(.65+.6*step(.5,fract((P.y+P.x)*4.))*(1.-hoch));vec3 see=vec3(.005,.018,.046)+blau(li(abs(fract(nass*2.4-O.x*.35)-.5)/2.4,.006,gp)*.20*(1.-.6*hoch));q=mix(q,see,w);q+=blau(kette*(1.5+1.5*wl+1.5*fr+.5*O.y));
   /* in der Mitte der Insel bündelt sich alles */q+=blau((li(zi-1.62,.012,gp)+li(zi-2.02,.006,gp)*.7)*(1.1+.8*st));
   q*=(.70+.50*exp(-zi*zi/70.))*(1.5-.5*st);k=mix(k,q,drin);/* im Lichtkegel des Projektors schwebt ein wenig Dunst */k+=vec3(.040,.125,.30)*.011*min(1.5/max(-d.y,.02),12.)*drin;}
  /* die Kante, die den Plan aufdeckt */k+=blau(exp(-abs(zi-rad)*mix(3.,9.,da))*mix(2.6,.18,da))*step(.01,rad);}
 f=fertig(k*G.z,gl_FragCoord.xy/R.xy,S,G.y);}`,
 /* Der Überzug: der Sturz aus der Höhe als Strom aus Licht, das Leuchten, aus dem die Stadt hervortritt, und das Licht des Reaktors, aus dem am Ende der Kern wird. E: sein Ort, Maß und Stärke; T.z: wie weit es zur Seite strahlt. */
 LICHTF=`uniform vec4 O,E;out vec4 f;
float w2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec2 p=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y)*2.;float l=length(p),t=O.x,a=0.;vec3 k=vec3(0.);const float AN=${(AUFTAKTSOG+.16).toFixed(3)},TREFF=${Z(6)};
 if(t>AN&&t<TREFF+.9){float u=clamp((t-AN)/(TREFF-AN),0.,1.);
  if(t<TREFF){float w=atan(p.y,p.x)/6.2831853+.5,z=log(l+.02)*.46;for(int i=0;i<3;i++){float fi=float(i),n=64.+46.*fi,g=floor(w*n),h=w2(vec2(g,fi*7.+1.)),h2=w2(vec2(g+31.,fi)),x=fract(w*n)-.5,r=fract((t-AN)*(1.1+2.1*u)*(.6+.8*h)-z+h*13.);k+=mix(vec3(.10,.34,.95),vec3(.80,.93,1.),h2*h2)*exp(-x*x*(26.+40.*h))*exp(-r*(7.-3.5*u))*smoothstep(0.,.03,r)*step(.35,h2)*smoothstep(.05,.45,l)*u*sqrt(u)*1.5*(1.-smoothstep(.72,1.,u));}}
  /* auf den Anschlag zu leuchtet die Mitte auf */float b=t<TREFF?pow(u,5.)*.62:.62*exp(-(t-TREFF)*5.5);k+=(vec3(.10,.34,.95)*exp(-l*1.5)*1.1+vec3(.50,.80,1.)*exp(-l*l*2.2)*.8+vec3(.9,.97,1.)*exp(-l*l*9.)*.9)*b*.85;}
 vec2 e=(gl_FragCoord.xy-vec2(E.x,R.y-E.y))/E.z;float m=length(e);k+=E.w*(vec3(.93,.98,1.)*exp(-m*m*30.)*1.3+vec3(.44,.80,1.)*exp(-m*5.)*.55+vec3(.10,.31,.84)*exp(-m*1.7)*.20)+T.z*vec3(.34,.66,1.)*(exp(-abs(e.y)*26.)*.55*exp(-abs(e.x)*.42)+exp(-abs(e.x)*40.)*.35*exp(-abs(e.y)*.8));
 k=1.-exp(-k*1.05);f=vec4(k,a);}`;
 return{TISCH,HOCH,VOR,NACH,SPITZE:[0,HOCH,0],WECHSEL,ZUEND,flug,weite,kasten,teile,wuerfel,lichter,umriss,KAMERA,LICHT,HAUSV,HAUSF,TISCHF,LICHTF}}
