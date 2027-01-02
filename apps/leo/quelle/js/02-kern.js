/* Kern: der EINE Schwarm. Er entsteht beim Start genau einmal und wird nie gelöscht oder ersetzt. Eine Form ist nur eine Liste von Zielpunkten
   (02-gestalt); jeder Punkt hat Ort, Tempo und Ziel, gerechnet auf dem Grafikchip. Ein neues Ziel macht deshalb nie einen Sprung, auch nicht mitten im Flug.
   In Ruhe sitzt der ganze Schwarm auf den 14000 Plätzen des Kerns, je Platz leuchtet genau ein Punkt: dieselbe feine Kugel wie im lebendigen Hintergrund (wand.js, punkt). Erst wenn eine Form entsteht, strömen alle Punkte aus.
   Die ersten N Plätze kennt auch der Rechner selbst: für die 2D-Leinwand und den Auftakt, dessen Punkte genau dort landen. Mehr als 14563 Plätze gehen nicht, sonst läuft die Rechnung im Schattierer über.
   Ohne WebGL 2 zeichnet eine 2D-Leinwand dieselben Ziele mit weniger Punkten.
   Von außen: KERN.setze(name,gestalt|f,{stil}), KERN.nach(gestalt), KERN.nebel (Schleier, solange etwas entsteht), stoss, atem, welle(), mass(), zeichne().
   Wirkungen gelten für JEDE Form, die gerade steht (30-regie bedient sie): KERN.wirk (Röntgen, Schnitt, Lichtstrahl, Lupe, Farbmodus, ausgewähltes Teil),
   KERN.um (verwandelt jede Gestalt, bevor sie zum Ziel wird: Teile auseinander, herangezoomt), KERN.eis (alles steht still), KERN.faerbe (neue Farben als Welle von unten nach oben).
   Eine Gestalt darf je Punkt mitbringen: mat (Stoff: 1 Metall, 2 Glas, 3 Licht, 5 belegtes Inneres), teil (Nummer des Teils, ab 1).
   Mit g.tief=1 verdeckt Vorderes das Hintere: für Szenen, in denen mehrere Körper hintereinander stehen. */
const T=Math.PI*2;
let stoss=0,atem=null;
const klemm=(v,a=0,b=1)=>v<a?a:v>b?b:v;
/* Feder ohne Überschwingen: jeder Übergang darf jederzeit unterbrochen werden */
const feder=(w=0,k=60)=>({w,v:0,k,auf(z,dt){this.v+=((z-this.w)*this.k-this.v*2*Math.sqrt(this.k))*dt;this.w+=this.v*dt;return this.w}});
const KERN=(()=>{
 const RUHE=14000,N=5400,BAND=14,TEILE=88,cv=$('bild'),glatt=u=>u*u*(3-2*u);
 let z0=7;const zuf=()=>(z0=z0*16807%2147483647)/2147483647;
 /* Stichprobe des Schwarms im Speicher: für die 2D-Leinwand, für den Auftakt und um nachzusehen, ob eine Form gelungen ist. a, c Anfang; b, d Ziel: Ort und Helligkeit, Farbe, Art der Bewegung */
 const a=new Float32Array(N*4),b=new Float32Array(N*4),c=new Float32Array(N*3),d=new Float32Array(N*3),s=new Float32Array(RUHE*4);
 for(let i=0;i<RUHE*4;i++)s[i]=zuf();
 const K={N,RUHE,n:N,mehr:0,ziel:b,karte:[1,0,0,0],fein:0,bahnen:null,D:1,W:0,H:0,x:0,y:0,r:0,m:1,tempo:.62,form:'',gl:null,seite:0,nebel:0,mess:{js:0,takt:0,bilder:0,stufe:0},/* 1 auf Akku, 2 neben einem Spiel: weniger Bilder und Punkte (55-sparsam) */spar:0,
  t:0,bahn:0,pegel:0,boot:ruhig?1:0,schub:0,platz:null,sohle:1.1,dreh:0,neig:.42,strahl:0,suche:feder(0,30),spielt:feder(0,20),
  hoert:feder(0,55),denkt:feder(0,34),spricht:feder(0,55),stumm:feder(0,26),holo:feder(0,30),
  px:feder(0,22),py:feder(0,22),zeiger:[0,0],band:[...Array(BAND)].map(()=>null)};
 /* die Ruheform: eine feine Hülle mit weichem Rand, gut ein Fünftel der Punkte schwebt darin. Kein heller Fleck in der Mitte, kein Staub darum. */
 const huelleP=i=>{const u=(i*.7548776662)%1,v=(i*.5698402910)%1,y=1-2*u,q=Math.sqrt(1-y*y),w=v*T,k=s[i*4+1],innen=k<.22,x=q*Math.cos(w),z=q*Math.sin(w),e=s[i*4]*7.31%1,
  r=innen?.2+k*2.6:1+.03*Math.sin(x*3.1)*Math.sin(y*3.7)*Math.sin(z*2.9)+.01*Math.sin(x*7.3+y*4)*Math.sin(z*6.1)-.16*e**3;
  return[x*r,y*r,z*r,i>=RUHE?0:(.45+.55*(s[i*4+2]*5.17%1))*(innen?.5:1),s[i*4+2]>.95?1:0,0,1]};
 /* Plätze der Ruheform räumlich sortiert: Punkt i sitzt auf Platz platz[i*RUHE/n]. So strömen Nachbarn als Nachbarn aus. */
 const HEIM=Array.from({length:RUHE},(_,i)=>huelleP(i)),platz=GESTALT.folge(new Float32Array(HEIM.flatMap(p=>p.slice(0,3))));
 const farbZahl=(r,g,b)=>r>.8&&b<.6?2:r>.5?1:0,FARBE=[[.18,.62,1],[.72,.94,1],[1,.70,.36]];
 /* Stichprobe aus einer Gestalt oder aus einer Formel f(i,s0,s1,s2,s3) → [x,y,z,Helligkeit,Farbe,Art] (Karten, Weltkugel) */
 const fuelle=(g,f)=>{if(f){for(let i=0;i<N;i++){const p=f(i,s[i*4],s[i*4+1],s[i*4+2],s[i*4+3]);b.set([p[0],p[1],p[2],p[3]],i*4);d.set([p[4]||0,p[5]||0,p[6]||0],i*3)}return}
  /* Die Punkte liegen der Reihe nach im Raum. Zeichnet die 2D-Leinwand nur einen Teil davon, muss er über die ganze Form verteilt sein, sonst fehlen Stücke. */
  const n=g.orte.length/3,M=x2&&K.n||N,k=n/M;for(let i=0;i<M;i++){const q=Math.min(n-1,(i+s[i*4+1])*k|0)*3;b.set([g.orte[q],g.orte[q+1],g.orte[q+2],(g.hell?g.hell[q/3]:1)*.9],i*4);d.set([farbZahl(g.farben[q],g.farben[q+1],g.farben[q+2]),1,0],i*3)}};

 /* dieselbe Bewegung wie im Schattierer, für Namen an der Karte und die 2D-Leinwand */
 const q=[0,0,0,0];const dr=(i,j,w)=>{const c=Math.cos(w),e=Math.sin(w),u=q[i],v=q[j];q[i]=c*u-e*v;q[j]=e*u+c*v};
 function bewege(P,A,i,kern){const j=i*4,k=i*3,art=Math.round(A[k+1]),teil=A[k+1]-art,t=K.t,s0=s[j],s1=s[j+1],s2=s[j+2],s3=s[j+3];q[0]=P[j];q[1]=P[j+1];q[2]=P[j+2];q[3]=P[j+3];
  if(art===1){dr(0,2,K.dreh);dr(1,2,K.neig);if(K.suche.w>.01){const v=((Math.atan2(q[0],q[2])-K.strahl)%T+T*1.5)%T-T/2;q[3]*=1+K.suche.w*1.7*Math.exp(-v*v*7)}}
  /* 11 bis 17: Karte. Die Kugel dreht den Ort nach vorn, kommt näher und kippt zur Tafel. 11 Weltkugel, 12 Land, 13 Regen, 14 Schnee, 15 Blitz, 16 Wolke, 17 Säule */
  else if(art>10&&art<18){dr(0,2,K.dreh);dr(1,2,K.neig);const[g,v,kipp,wend]=K.karte,e=1-(g-v),u=q[2],m=Math.hypot(q[0],q[1])*g;q[0]*=g;q[1]*=g;q[2]=Math.max(-1.6,u*g-v);q[3]*=(1-glatt(klemm((m-1.2)/.24)))*(1+(glatt(klemm((u-.05)/.3))-1)*klemm((g-1)*1.5));if(m>1.7){q[0]*=1.7/m;q[1]*=1.7/m}
   if(art===11)q[3]*=1-.86*e;else if(art===12||art===17)q[3]*=.42+.58*e;else{q[3]*=e*e*e;if(art===13||art===14){const A=.24,y=A-(((A-q[2]+teil+t*(art===13?.3+.12*s0:.055))%A)+A)%A;q[2]=teil+y;q[3]*=klemm(y*30)*klemm((A-y)*30);if(art===14)q[0]+=.014*Math.sin(t*1.1+s1*T)}else if(art===15){const u=(t+teil*5)%3.1;q[3]*=u<.09||u>.17&&u<.32?1.5:.06}else if(art===16)q[0]+=.014*Math.sin(t*.5+teil*12)}
   dr(0,1,wend);dr(1,2,kipp)}
  if(kern&&A[k+2]>.001){const e=A[k+2],r=Math.hypot(q[0],q[1],q[2])+1e-4,x=q[0]/r,y=q[1]/r,z=q[2]/r,f=Math.sin(x*2.6+t*.7)*Math.sin(y*3.1-t*.5+1)*Math.sin(z*2.8+t*.6),g=Math.sin(x*3.4+t*2.3)*.5+Math.sin(y*3.9-t*1.9)*.3+Math.sin(z*3.6+t*2.6)*.2,H=K.hoert.w,S=K.spricht.w,p=K.pegel,alt=[q[0],q[1],q[2]];
   q[0]=x;q[1]=y;q[2]=z;dr(0,2,t*.14);const l=Math.sin(Math.acos(klemm(q[2],-1,1))*6.5-t*6*(S-H)),v=r*(1+.022*Math.sin(t*.9)+(.018+.05*(H+S)*p)*f+K.luft*.32-.13*H+H*p*(.13+.1*g+.05*l)+S*(p*(.1+.14*g+.06*l)+stoss*.05));if(r>.5)q[3]*=1+(H+S)*p*1.1*l;q[0]*=v;q[1]*=v;q[2]*=v;
   if(K.denkt.w>.001&&r>.5){const l=Math.floor(s1*37%4),w=s0*T+K.bahn*(.7+.5*s2)*(l%2*2-1),R=.66+.19*l+(s3-.5)*.05,B=[Math.cos(w)*R,(s2-.5)*.04,Math.sin(w)*R],h=[q[0],q[1],q[2]],m=glatt(klemm(K.denkt.w*1.35-s3*.35));q[0]=B[0];q[1]=B[1];q[2]=B[2];dr(1,2,.45+l*.78);dr(0,1,l*1.25+K.bahn*.07);for(let i=0;i<3;i++)q[i]=h[i]+(q[i]-h[i])*m}
   for(let i=0;i<3;i++)q[i]=alt[i]+(q[i]-alt[i])*e}
  return q}
 const anteil=i=>glatt(klemm(K.m*1.5-s[i*4]*.5));
 function friere(){for(let i=0;i<N;i++){const e=anteil(i),j=i*4,k=i*3;bewege(a,c,i);const u=[...q];bewege(b,d,i);for(let h=0;h<4;h++){const v=u[h]+(q[h]-u[h])*e;/* ein Wert, der keine Zahl ist, käme sonst nie wieder weg */a[j+h]=isFinite(v)?v:0}c[k]+=(d[k]-c[k])*e;c[k+2]+=(d[k+2]-c[k+2])*e;c[k+1]=0}}
 /* Wie sich der Schwarm verwandelt. 0 ist der Schwarm selbst. FLOTT: wie schnell die Uhr der Verwandlung läuft (bei 2,4 steht die Form) */
 const STIL={schwarm:0,sandsturm:1,implosion:2,helix:3,tinte:4,regen:5,schwerkraft:6,magnet:7,portal:8,staub:9},FLOTT=[1,.8,.95,.8,.72,.8,.72,.85,.72,1];K.STIL=STIL;
 /* DIE zentrale Stelle: nur die Zielpunkte tauschen. g ist eine Gestalt oder eine Formel, ohne beides kehrt der Schwarm in seine Ruheform zurück. */
 K.setze=(name,g,{dauer=1.6,sofort,stil,um,weiter}={})=>{if(!g&&!K.form&&K.form===name)return;stil=STIL[stil??K.stilFuer?.(name,g)]||0;K.vorher?.(name,g);/* kommt die Sache durch das schon offene Portal, geht es nicht noch einmal auf */weiter=stil?weiter??(stil===8&&K.stil===8&&K.form==='wirbel'):false;K.weiter=weiter?1:0;/* solange noch gesucht wird, bleibt das Portal offen */K.haltBei=stil===8&&name==='wirbel'?.48:0;K.roh=typeof g==='function'?null:g;K.eis=0;K.um=um||null;if(um&&K.roh)g=um(g);if(x2)friere();else if(!sofort&&!ruhig)umzug();const f=typeof g==='function'?g:null;if(g)fuelle(g,f);else fuelle(null,huelleP);K.form=name;K.farbig=!!g&&!f&&(g.ton??.08)<.9;K.gewandelt=um&&K.roh?g:null;K.m=ruhig||sofort?1:0;K.tempo=1/dauer;K.morph=ruhig||sofort?9:weiter?.5:0;K.jetzt=ruhig||sofort?1:0;K.stil=ruhig||sofort||!gl?0:stil;K.flott=FLOTT[K.stil]||1;if(gl)ziele(f?null:g,f);if(ruhig)zeichne()};

 /* ---- WebGL 2: vier Speicherbilder je Zustand, gerechnet in einem Durchgang ---- */
 /* der Kern in Ruhe: so atmet, hört, denkt und spricht er. p Platz, s fester Zufall des Platzes, l Welle für die Helligkeit */
 const LEBT=`vec2 dr(vec2 p,float w){float c=cos(w),e=sin(w);return vec2(c*p.x-e*p.y,e*p.x+c*p.y);}
vec3 lebt(vec3 p,vec4 s,out float l){float t=Q.x,r=length(p)+1e-4;vec3 n=p/r;float f=sin(n.x*2.6+t*.7)*sin(n.y*3.1-t*.5+1.)*sin(n.z*2.8+t*.6),g=sin(n.x*3.4+t*2.3)*.5+sin(n.y*3.9-t*1.9)*.3+sin(n.z*3.6+t*2.6)*.2;
vec3 m=n;m.xz=dr(m.xz,t*.14);float y=sin(acos(clamp(m.z,-1.,1.))*6.5-t*6.*(Z.z-Z.x));l=1.+(Z.x+Z.z)*Q.z*1.1*y*step(.5,r);
vec3 o=m*r*(1.+.022*sin(t*.9)+(.018+.05*(Z.x+Z.z)*Q.z)*f+W*.32-.13*Z.x+Z.x*Q.z*(.13+.1*g+.05*y)+Z.z*(Q.z*(.1+.14*g+.06*y)+Q.w*.05));
if(Z.y>.001&&r>.5){float l=floor(mod(s.y*37.,4.)),v=s.x*6.2832+Q.y*(.7+.5*s.z)*(mod(l,2.)*2.-1.),R=.66+.19*l+(s.w-.5)*.05;vec3 B=vec3(cos(v)*R,(s.z-.5)*.04,sin(v)*R);B.yz=dr(B.yz,.45+l*.78);B.xy=dr(B.xy,l*1.25+Q.y*.07);o=mix(o,B,smoothstep(0.,1.,Z.y*1.35-s.w*.35));}return o;}
vec3 dreht(vec3 p,vec2 g){p.xz=dr(p.xz,g.x);p.yz=dr(p.yz,g.y);return p;}
vec3 zurueck(vec3 p,vec2 g){p.yz=dr(p.yz,-g.y);p.xz=dr(p.xz,-g.x);return p;}`,
 KARTE=`vec3 karte(vec3 p,float A,vec2 s,inout float h){float t=Q.x,k=floor(A+.5),b=A-k,g=X.x,e=1.-(X.x-X.y),u=p.z,m=length(p.xy)*g;p.xy*=g;p.z=max(-1.6,u*g-X.y);h*=(1.-smoothstep(1.2,1.44,m))*mix(1.,smoothstep(.05,.35,u),clamp((g-1.)*1.5,0.,1.));if(m>1.7)p.xy*=1.7/m;
if(k==11.)h*=1.-.86*e;else if(k==12.||k==17.)h*=.42+.58*e;else{h*=e*e*e;if(k<14.5){float y=.24-mod(.24-p.z+b+t*(k==13.?.3+.12*s.x:.055),.24);p.z=b+y;h*=clamp(y*30.,0.,1.)*clamp((.24-y)*30.,0.,1.);if(k==14.)p.x+=.014*sin(t*1.1+s.y*6.2832);}
else if(k==15.){float u=mod(t+b*5.,3.1);h*=u<.09||(u>.17&&u<.32)?1.5:.06;}else p.x+=.014*sin(t*.5+b*12.);}
p.xy=dr(p.xy,X.w);p.yz=dr(p.yz,X.z);return p;}`;
 const SV=`#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`,
 SF=`#version 300 es
precision highp float;precision highp sampler2D;uniform sampler2D P,V,C,N,zP,zC,zN,saat;uniform float t,dt,m,pegel,chaos,stoss,sofort,ruhe,W;uniform int bringe;uniform vec3 ro,rd;uniform vec4 Q,Z,G,X,St,Fw;
layout(location=0)out vec4 oP;layout(location=1)out vec4 oV;layout(location=2)out vec4 oC;layout(location=3)out vec4 oN;
${LEBT}
${KARTE}
float zahl(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 strom(vec3 p,float t){return vec3(sin(p.y*2.1+t)+cos(p.z*2.7-t),sin(p.z*2.3+t*1.1)+cos(p.x*2.5-t),sin(p.x*1.9-t*.9)+cos(p.y*2.9+t));}
/* Verwandlungsstile. w ist das Gedächtnis des Punktes: unter .1 hält er noch seinen alten Platz, darunter .9 ist er unterwegs, ab .9 zieht ihn die neue Form an. */
const vec3 AUF=vec3(0.,1.,0.);
vec3 stil(inout vec3 p,inout vec3 v,vec3 g,inout float w,float a,float r,out float s){int S=int(St.x+.5);float b=fract(a*23.7+r),c=fract(a*57.3+r*3.1),los,k=9.,q=.75,w0=w;vec3 z=vec3(0.),u;s=0.;
if(S==8){p=dreht(p,G.xy);v=dreht(v,G.xy);g=dreht(g,G.xy);}
if(w<.1){los=S==1?.03+(1.1-p.x)*.2+a*.26:S==2?a*.2+.24*max(0.,1.-length(p)*.8):S==3?(p.y+1.)*.16+a*.2:S==4?.22+.2*sin(p.x*4.+sin(p.y*5.))+a*.22:S==5?.02+(p.y+1.)*.13+.18*zahl(floor(p.xy*vec2(26.,5.)))+a*.05:S==6?(p.y+1.)*.1+.12*a:S==7?.05+.4*b:S==8?length(p.xy)*.28+a*.14:(1.05-p.y)*.4+.2*a;
if(m<los){z=-v*16.;if(S==8){p=zurueck(p,G.xy);v=zurueck(v,G.xy);z=zurueck(z,G.xy);}return z;}w=.2;}
if(w<.9){
if(S==1){if(w<.5){u=vec3(3.9+2.6*a,.4*(r-.5)+.3*sin(p.x*3.+a*20.)+.34*sin(p.y*17.+3.*sin(p.y*6.3+1.)+p.x*3.),.5*(b-.5))+strom(p*1.6+a*.4,t*1.4)*.42;z=(u-v)*mix(3.5,8.,b);if(p.x>2.3){w=.6;p=vec3(-2.2-.6*c,g.y+(r-.5)*.7,g.z+(b-.5)*.6);v=vec3(4.,0.,0.);}}
else{u=vec3(4.1+2.2*a,(g.y-p.y)*2.6+.35*sin(p.x*4.+a*9.+t)+.3*sin(p.y*17.+3.*sin(p.y*6.3+1.)+p.x*3.),(g.z-p.z)*2.6);z=(u-v)*8.;if(p.x>g.x-.16)w=.9;}if(m>2.05)w=.9;}
else if(S==2){u=normalize(vec3(a-.5,r-.5,b-.5))*(.028+.42*pow(c,7.));z=(u-p)*46.-v*8.5+cross(vec3(.25,1.,.1),p)*13.;if(m>1.12+.07*b){w=.9;v=normalize(g*.55+normalize(vec3(a-.5,r-.5,b-.5)))*(4.+4.*sqrt(c));}}
else if(S==3){float y=a*2.7-1.55+m*.22,h=step(.5,r)*3.14159;bool sp=c>.86;if(sp)y=floor(y*7.)/7.;float o=y*3.3-m*3.4;u=vec3(cos(o+h),0.,sin(o+h))*.5;if(sp)u*=1.-2.*fract(r*2.);u.y=y;u+=(vec3(b,c,fract(b*7.))-.5)*(sp?.012:.05);z=(u-p)*36.-v*9.;if(m>.98+(g.y+1.)*.4+.16*b)w=.9;}
else if(S==4){u=strom(p*1.15,t*.3)*.58+strom(p*2.9+1.7,t*.45)*.26+strom(p*6.3,t*.6)*.09-AUF*.12-p*.5*max(0.,length(p)-1.15);z=(u-v)*4.5;if(m>.72+length(g)*.62+.22*b)w=.9;}
else if(S==5){if(w<.5){z=vec3(-v.x*5.,-16.+v.y*v.y*.12,-v.z*5.);if(p.y<-1.9){w=.6;p=vec3(g.x+(r-.5)*.03,1.95+c*.4,g.z+(b-.5)*.03);v=vec3(0.);}}
else if(m<.2+(g.y+1.)*.46+.36*zahl(floor(vec2(g.x*30.,g.y*3.+g.z*2.)))+.03*c){v=vec3(0.);}else{z=vec3((g.x-p.x)*30.-v.x*8.,(-5.4-1.2*r-v.y)*9.,(g.z-p.z)*30.-v.z*8.);if(p.y<g.y+.05){w=.9;v*=.12;}}if(m>2.1)w=.9;}
else if(S==6){float B=-1.12+.2*c*exp(-dot(p.xz,p.xz)*.8);z=-AUF*8.8-v*.2;if(p.y<B){p.y=B;float f=abs(v.y);v.y=f>.6?f*(.2+.3*r):0.;v.xz=v.xz*.5+(vec2(a,b)-.5)*f*.8;}if(p.y<B+.03)v.xz*=exp(-dt*7.);if(m>1.3+(g.y+1.)*.3+.22*b)w=.9;}
else if(S==7){float i=floor(a*6.),o=i*1.0472+.35;u=vec3(cos(o)*1.72,sin(o)*1.3,.3*(mod(i,2.)*2.-1.));u+=(vec3(b,c,fract(b*9.))-.5)*.3*c;vec3 e=u-p;z=e*18.-v*6.5+cross(vec3(0.,0.,1.),e)*7.;if(m>.92+.1*i+.26*b)w=.9;}
else if(S==8){float o=smoothstep(.75,2.,m),l=length(p.xy)+1e-4;vec2 e=p.xy/l;if(r<.36||m<.5+.22*b){float d=c-.5,n=atan(p.y,p.x);z=vec3(((vec2(-e.y,e.x)*(1.9+1.3*c)+e*(1.17+.5*d*d*d*(1.+3.*step(.75,b))+.010*sin(n*5.+t*3.)+.008*sin(n*3.-t*2.)-l)*10.)-v.xy)*9.,(-p.z*9.-v.z)*9.);if(m>2.02+.3*b)w=.9;}
else{u=vec3(g.xy*mix(.05,1.,o*o),g.z*o-3.6*(1.-o));z=(u-p)*46.-v*11.+vec3(-p.y,p.x,0.)*16.*(1.-o);if(o>.995)w=.9;}}
else{u=vec3(.22,-.3,0.)+strom(p*1.5+a,t)*.42;z=(u-v)*5.;w+=dt*.5;if(w>.5)w=.9;}}
if(w>=.9){w=min(1.,w+dt*(S==4?.11:S==8?.3:.17));s=smoothstep(.9,1.,w);if(S==2){k=16.;q=.42;}else if(S==4){k=7.;q=1.;}else if(S==5){k=60.;q=.8;}else if(S==7){k=22.;q=.6;z+=cross(normalize(g-p+1e-4),vec3(0.,0.,1.))*8.*(1.-s)*min(1.,length(g-p)*2.);}
k=mix(k,80.,s);z+=(g-p)*k-v*2.*sqrt(k)*mix(q,.95,s)+strom(p*6.,t*2.)*.10*s;if(S==1||S==6||S==9)z+=strom(p*1.3+r,t*.8)*1.6*(1.-s);}
/* Wer in diesem Bild losgelassen oder gefangen wurde, tut es irgendwann darin: sonst sähe man Streifen */if(w0<.1||w0<.9&&w>=.9)z*=c;
if(S==8){p=zurueck(p,G.xy);v=zurueck(v,G.xy);z=zurueck(z,G.xy);}return z;}
void main(){ivec2 k=ivec2(gl_FragCoord.xy);vec2 uv=gl_FragCoord.xy/vec2(textureSize(P,0));vec4 p4=texelFetch(P,k,0),v4=texelFetch(V,k,0),c4=texelFetch(C,k,0),n4=texelFetch(N,k,0),g4=texelFetch(zP,k,0),f4=texelFetch(zC,k,0),r4=texelFetch(zN,k,0);
vec3 p=p4.xyz,v=v4.xyz,g=g4.xyz,n=r4.xyz;float a=zahl(uv),r=zahl(uv+7.);
/* Wer keinen Ort mehr hat, steht sofort wieder am Ziel: sonst fehlte er für immer */{float q=dot(p,p)+dot(v,v)+p4.w+v4.w+dot(c4,c4)+dot(n4,n4);if(isnan(q)||isinf(q)){p=g;v=vec3(0.);p4=vec4(g,ruhe);v4=vec4(0.);c4=f4;n4=r4;}}
/* Umzug: was zu sehen ist, wird zum Ort. Danach darf sich Drehung und Karte beliebig ändern, ohne dass ein Punkt springt. */
if(bringe==1){float h=n4.w,A=r4.w;vec3 w=dreht(p,G.xy);if(A>10.5&&A<18.){float j=h;vec3 k=karte(w,A,vec2(a,fract(a*91.7)),j);w=mix(w,k,c4.a);h=mix(h,j,c4.a);}oP=vec4(w,p4.w);oV=vec4(dreht(v,G.xy),St.y>.5?v4.w:0.);oC=c4;oN=vec4(dreht(n4.xyz,G.xy),h);return;}
if(bringe==2){p=zurueck(p,G.xy);v=zurueck(v,G.xy);n4.xyz=zurueck(n4.xyz,G.xy);}
if(ruhe>.5){float l;vec4 s=texelFetch(saat,k,0);s.xy=mod(s.xy,2.);g=zurueck(lebt(g,s,l),G.xy);}
float d=.25+(g.y+1.)*.35+a*.35,s=max(sofort,smoothstep(d,d+.7,m)*(1.-chaos));
if(ruhe<.5)g+=n*pegel*(.04+.10*sin(t*9.+g.y*14.+r*2.));float k0=mix(6.,80.,s),b=2.*sqrt(k0)*mix(.75,.95,s);
vec3 z;float merk=s,halt=1.;if(St.x>.5&&sofort<.5){merk=v4.w;z=stil(p,v,g,merk,a,r,s);if(merk<.1)halt=0.;}
else{z=(g-p)*k0-v*b;z+=strom(p*1.3+r,t*.8)*mix(3.2,0.,s)*(1.-.6*chaos);z+=cross(vec3(0.,1.,0.),p)*mix(5.,0.,s);z+=strom(p*6.,t*2.)*.10*s;}
vec3 q=p-ro,e=q-rd*dot(q,rd);z+=normalize(e+1e-4)*stoss*60.*exp(-dot(e,e)*40.);
v+=z*dt;p+=v*dt;if(sofort>.5){p=g;v=vec3(0.);}if(ruhe>.5){float f=smoothstep(2.,3.2,m);p=mix(p,g,f);v*=1.-f;}
float w=sofort>.5?1.:1.-exp(-dt*5.),y=sofort>.5?1.:1.-exp(-dt*8.),z0=sofort>.5?ruhe:mix(p4.w,ruhe,1.-exp(-dt*(ruhe>.5?1.5+7.*s:9.)));
if(halt<.5){w=0.;y=0.;z0=p4.w;}else if(St.x>8.5&&merk<.9)z0=p4.w;/* neue Farben warten auf die Lichtfront */if(Fw.y>.5)w=g.y*.5+.5+.045*(r-.5)>Fw.x?0.:1.-exp(-dt*14.);
oP=vec4(p,z0);oV=vec4(v,merk);oC=vec4(mix(c4.rgb,f4.rgb,w),mix(c4.a,s,y));oN=vec4(mix(n4.xyz,n,w),mix(n4.w,g4.w,w));}`,
 PV=`#version 300 es
precision highp float;precision highp sampler2D;uniform sampler2D P,C,N,zP,zC,zN,saat;uniform int S,plaetze;uniform vec4 Q,V,F,G,X,M,Z,Y,R1,R2,R3,R4,St;uniform vec3 Sp;uniform float gross,scan,W,fein;out vec4 w;out float weich;
${LEBT}
${KARTE}
float zahl(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 lage(vec3 p){p.xz=dr(p.xz,F.z);p.yz=dr(p.yz,F.w);return p;}
/* die Farben der Ruheform, dieselben wie im Hintergrund: tiefes Blau, Eisblau, fast Weiß */
vec3 blau(float h){vec3 c=h<.6?mix(vec3(.1,.33,.95),vec3(.36,.72,1.),h/.6):mix(vec3(.36,.72,1.),vec3(.9,.97,1.),clamp((h-.6)/.4,0.,1.));return mix(c,vec3(.24,.44,.74),Z.w*.8);}
void main(){int id=plaetze>0?(gl_VertexID*S*S+plaetze-1)/plaetze:plaetze<0?-plaetze*gl_VertexID:Sp.y>0.?gl_VertexID*4:gl_VertexID;ivec2 i=ivec2(id%S,id/S);vec4 p4=texelFetch(P,i,0),c4=texelFetch(C,i,0),n4=texelFetch(N,i,0),e4=texelFetch(saat,i,0);float ruht=p4.w,erster=step(1.5,e4.x),k0=step(1.5,e4.y);
if(ruht>.995&&erster<.5){gl_Position=vec4(2.,2.,0.,1.);gl_PointSize=1.;w=vec4(0.);weich=0.;return;}
e4.xy=mod(e4.xy,2.);float tc=texelFetch(zC,i,0).a,mt=floor(tc*.5),tn=tc-2.*mt,tl=floor(mt/8.);mt-=8.*tl;float A=texelFetch(zN,i,0).a,h=n4.w,a=c4.a,s=zahl((vec2(i)+.5)/float(S));
/* Schnitt: Was jenseits der Ebene liegt, hebt als gläserne Hälfte ab, die Schnittkante leuchtet */
float kante=0.,dunst=0.,strahl=0.;if(R1.y>.001){float d=dot(p4.xyz,R2.xyz)-R2.w,u=step(0.,d);dunst=u*R1.y;kante=exp(-d*d*2600.)*R1.y;p4.xyz+=R2.xyz*.26*dunst;}
/* Lichtstrahl: Nur wo er hinfällt, zeigt sich die Fläche in voller Farbe */
if(R1.z>.001){vec3 o=(p4.xyz-R3.xyz)/R3.w;strahl=exp(-dot(o,o)*1.3);}
vec3 p=dreht(p4.xyz,G.xy),n=dreht(n4.xyz,G.xy);float yy=p4.y;
if(A>10.5&&A<18.){float j=h;vec3 r=karte(p,A,vec2(s,fract(s*91.7)),j);p=mix(p,r,a);h=mix(h,j,a);}else if(A>.5&&A<1.5&&G.z>.001){float v=mod(atan(p.x,p.z)-G.w+9.42478,6.28319)-3.14159;h*=1.+G.z*1.7*exp(-v*v*7.);}
/* Farbwelle: Erst steht die Form in Eisblau, dann läuft eine Lichtfront senkrecht hindurch und lässt ihre Farben zurück. Y: Front, Stärke, Weg (0 von unten nach oben, 1 von oben nach unten, 8 Aufbau aus einem Bild), gilt */
float front=0.;if(Y.w>.001){vec3 o=p4.xyz;float k=(Y.z<.5?o.y*.5+.5:.5-o.y*.5)+.045*(s-.5)+.03*sin(o.x*7.+o.y*5.),d=Y.x-k;if(Y.z>7.5){k=o.y*.5+.5+.045*(s-.5);d=Y.x-k;if(d<0.)mt=0.;}else tn=mix(tn,mix(1.,tn,smoothstep(0.,.13,d)*Y.y),Y.w);front=exp(-d*d*300.)*Y.y;p+=(length(n)>.5?normalize(n):normalize(p+1e-4))*front*.045;}
if(St.x>7.5&&St.x<8.5)h*=mix(.05,1.,smoothstep(-3.5,-.1,p.z))*(1.+.7*St.y*step(1.,length(p.xy)));/* Portal: in der Tiefe noch schwach */
p=lage(p);n=lage(n);
/* Bühne: ein zweiter, dünner Durchgang. Sp: Höhe des Bodens, Stärke, Weite der Ringe. Die Form spiegelt sich flach im Boden, ein paar Punkte steigen als Staub im Lichtkegel auf, ein paar bilden die zwei gegenläufigen Ringe des Projektors. */
float matt=1.;if(Sp.y>0.){float b=fract(s*57.3),v=fract(s*913.7);if(gl_VertexID<162){float e=step(95.5,float(gl_VertexID)),q=(float(gl_VertexID)-96.*e)/mix(96.,66.,e)*6.28319+Q.x*mix(.05,-.075,e),r=mix(1.02,.78,e)*Sp.z;p=vec3(cos(q)*r,Sp.x+sin(q)*r*.15,0.);n=vec3(0.);h=1.;tn=0.;s=.45;matt=Sp.y*M.w/max(M.x,.02)*mix(2.6,3.4,e)*(.6-.4*sin(q));c4.rgb=vec3(.62,.84,1.);}else if(b<.011){float u=fract(v+Q.x*(.035+.05*fract(s*211.)));p=vec3((fract(s*3571.)-.5)*(.34+1.05*u)+.03*sin(Q.x*.7+s*90.),Sp.x+u*1.15,(fract(s*7919.)-.5)*.5);n=vec3(0.);matt=3.2*Sp.y*M.w/max(M.x,.02)*(1.-u)*smoothstep(0.,.1,u);h=1.;tn=0.;c4.rgb=vec3(.62,.84,1.);}else{float u=Sp.x-p.y;p.y=Sp.x+u*.18-.012;matt=u>0.?0.:Sp.y*2.1*exp(u*2.3);}}
/* Lupe: eine Linse über der betrachteten Stelle */
float linse=0.;if(R1.w>.001){vec3 c=lage(dreht(R3.xyz,G.xy));vec2 e=p.xy-c.xy;float u=length(e)/R3.w;if(u<1.){float k=1.9*R1.w;p.xy=c.xy+e*(1.+k)/(1.+k*u);p.z+=.12*(1.-u*u)*R1.w;linse=R1.w;}else h*=mix(1.,.38,R1.w);}
float f=3.6/(3.6-p.z);gl_Position=vec4((V.xy+p.xy*vec2(1.,-1.)*V.z*f)/F.xy*vec2(2.,-2.)+vec2(-1.,1.),St.z>.001?clamp(-p.z*.3+St.w*mix(1.4,.03,St.z),-.98,.98):0.,1.);
float l=length(n),o=l>.5?dot(n/l,normalize(vec3(0.,0.,3.6)-p)):1.,vorn=l>.5?mix(1.,smoothstep(-.15,.45,o),a):mix(.35,1.,smoothstep(-1.05,.95,p.z)),rand=l>.5?pow(1.-abs(o),3.)*a:0.;
float z=.85+.15*sin(Q.x*(3.+s*9.)+s*60.),y=exp(-pow((yy-scan)*14.,2.)),g=dot(c4.rgb,vec3(.3,.6,.1));vec3 B=vec3(.32,.62,1.),c=mix(max(vec3(0.),mix(vec3(g),c4.rgb,1.5)),B*(.25+1.1*g),tn)*z*h+B*(rand*.5+y*1.2)*min(1.,h)+vec3(.62,.86,1.)*front*.55*min(1.,h);
/* Stoff: Metall spiegelt eine gedachte Umgebung, Glas ist vorn klar und am Rand hell, Licht fließt */
if(mt>.5){vec3 N=l>.5?n/l:normalize(p+1e-4),R=reflect(vec3(0.,0.,-1.),N);float gl=pow(max(0.,dot(N,normalize(vec3(-.45,.62,.64)))),30.);if(mt<1.5){float e=.5+.5*sin(R.y*5.2+R.x*2.1+1.2*sin(R.x*3.+Q.x*.22));float k=.34+1.15*smoothstep(.12,.95,e)+.5*rand,q=clamp((c.r-c.b)/max(c.r,.001),0.,1.)*(1.-min(1.,k));c*=k*vec3(1.,1.-.42*q,1.-.7*q);c+=(c*.6+.25*h)*gl*1.8;}
else if(mt<2.5){float e=1.-abs(o);c=mix(c,vec3(.72,.92,1.)*h*.6,.25)*(.24+1.7*e*e)+vec3(.85,.96,1.)*h*(gl*1.4+.10*smoothstep(.55,.6,.5+.5*sin(R.x*6.+R.y*4.)));vorn=max(vorn,.55);}
else if(mt<3.5){float e=.5+.5*sin(yy*9.-Q.x*1.6+R.x*2.5+R.y*3.);c=mix(c,vec3(.55,.8,1.)*h,.35)*(.45+1.1*e*e)+vec3(.8,.93,1.)*h*(gl+.35*rand+.5*pow(e,12.));}
else if(mt>4.5){c*=.28;tn=0.;}}
if(R4.y>.001)c=mix(c,mix(max(vec3(0.),mix(vec3(g),c4.rgb,1.5)),B*(.25+1.1*g),R4.x)*z*h+B*(rand*.5+y*1.2)*min(1.,h)+vec3(.62,.86,1.)*front*.55*min(1.,h),R4.y*(mt>.5&&R4.x<.5?0.:1.));
/* Röntgen: Flächen werden durchsichtig, Kanten und Rückseite treten hervor. Belegtes Inneres leuchtet warm. */
if(R1.x>.001){float e=1.-abs(o);if(mt>4.5)c=mix(c,(c4.rgb*.7+vec3(.35,.26,.14))*h*1.5,R1.x);else c=mix(c,(vec3(.26,.62,1.)*(.13+1.75*pow(e,1.5))+vec3(.75,.93,1.)*.8*pow(e,4.))*(.42+.95*g)*h*z,R1.x);vorn=mix(vorn,.62+.38*vorn,R1.x);}
if(R1.y>.001){vorn=mix(vorn,max(vorn,.5),R1.y);{float e=1.-abs(o);c=mix(c,vec3(.30,.62,1.)*(.05+.85*pow(e,1.7))*(.4+.6*g)*h*z,dunst);}c+=vec3(.7,.92,1.)*kante*1.1*min(1.,h)*(1.-.55*dunst);}
if(R1.z>.001)c=mix(c,mix(B*(.25+1.1*g)*h*(.10+.35*rand),c*1.35+vec3(.5,.7,.8)*g*h*.22*strahl,strahl),R1.z);
if(R4.z>.5&&tl>.5)c*=mix(1.,abs(tl-R4.z)<.5?1.18:.26,R4.w);
c=mix(c,vec3(.10,.22,.42)*(.4+g),M.y*.85);
/* Dreht sich eine Fläche weg, rücken ihre Punkte zusammen. Ihr Licht addiert sich, also gibt jeder entsprechend weniger, sonst brennt die Seite weiß aus. */
bool relief=A<.5&&l>.5&&n4.z>.02*l;if(relief)c*=clamp(abs(o)*l/max(n4.z,.25*l),.2,1.);
w=vec4(c*mix(.06,1.,vorn)*M.x*matt,1.);gl_PointSize=max(1.,gross*(relief?.93+.14*s:.7+.6*s)*f);weich=0.;
/* Vorlauf für hintereinander Stehendes: Was vorn und dicht ist, verdeckt, was dahinter liegt */if(St.w>.5){if(vorn<.5||h<.3||dunst>.15||ruht>.003){gl_Position=vec4(2.,2.,0.,1.);return;}gl_PointSize*=2.6;}
if(ruht>.003){/* so leuchtet der Kern: ein Punkt je Platz, die übrigen sind still */float q=1.,H=texelFetch(zP,i,0).w,E=1.-ruht;if(A>18.5)lebt(texelFetch(zP,i,0).xyz,e4,q);else H=h;H*=q*mix(.16,1.,smoothstep(-1.,1.,p.z))*(1.1+Z.x*.25+Z.z*Q.z*.7+Z.y*.35)*(1.-Z.w*.42)*M.w*1.22*erster;
float D=max(1.5,V.z*.0098*(.75+.75*e4.w)*f*(1.+.3*Z.z*Q.z)*(1.-.2*fein));w=erster>.5?vec4(mix(w.rgb,blau(.34+.36*e4.z+.2*k0+Z.z*Q.z*.25+(length(texelFetch(zP,i,0).xyz)<.8?.2:0.)),ruht),mix(1.,H,ruht)):vec4(w.rgb*E,1.);gl_PointSize=mix(gl_PointSize,D,ruht*erster);weich=ruht*erster;}}`,
 PF=`#version 300 es
precision mediump float;in vec4 w;in float weich;out vec4 o;void main(){vec2 p=gl_PointCoord*2.-1.;float q=dot(p,p),a=mix(1.-smoothstep(.05,.5,sqrt(q)*.5),q>1.?0.:1.-q,weich);if(a*w.a<=.004)discard;vec3 c=min(w.rgb*min(a*w.a,1.),1.);o=vec4(c,max(c.r,max(c.g,c.b)));}`;
 /* Bänder: Lichtbögen, ablaufende Zeit, Fäden zu den Karten */
 const KOPF=`precision highp float;uniform vec4 Z,Q,M,V,F,G,X;uniform mediump vec4 O;vec2 dr(vec2 p,float w){float c=cos(w),e=sin(w);return vec2(c*p.x-e*p.y,e*p.x+c*p.y);}
vec3 lage(vec3 p){p.xz=dr(p.xz,F.z);p.yz=dr(p.yz,F.w);return p;}
vec4 bild(vec3 p,out float f){f=3.6/(3.6-p.z);return vec4((V.xy+p.xy*vec2(1.,-1.)*V.z*f)/F.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}
vec3 ton(float k,float z){vec3 c=mix(vec3(.16,.44,1.),vec3(.34,.77,1.),z);c=mix(c,vec3(.82,.95,1.),clamp(k,0.,1.));c=mix(c,vec3(1.,.70,.36),clamp(k-1.,0.,1.));return mix(c,vec3(.24,.44,.74),Z.w*.8);}`;
 const BV=KOPF+`attribute vec3 b;uniform vec4 A[${BAND}],B[${BAND}],C[${BAND}];varying vec4 w;varying float q;
vec3 ort(float t,vec4 p,vec4 r,vec4 o){if(r.w>1.5)return mix(p.xyz,o.xyz,t)+vec3(0.,p.w*sin(3.14159*t),0.);float v=p.w+t*r.x;vec3 k=vec3(cos(v)*p.x,sin(v)*p.x,0.);k.yz=dr(k.yz,p.y);k.xy=dr(k.xy,p.z);k.xz=dr(k.xz,o.x);k.y+=o.y;return k;}
void main(){int n=int(b.z+.5);vec4 p=A[n],r=B[n],o=C[n];q=b.y;if(r.z<.004){gl_Position=vec4(2.,2.,0.,1.);w=vec4(0.);return;}
float f,g;vec3 u=ort(b.x,p,r,o),v=ort(b.x+.01,p,r,o);if(r.w<1.5){u=lage(u);v=lage(v);}vec4 x=bild(u,f),y=bild(v,g);vec2 d=(y.xy-x.xy)*F.xy;d/=max(length(d),1e-4);x.xy+=vec2(-d.y,d.x)*b.y*r.y*V.w*2./F.xy;gl_Position=x;
float t=b.x,h=r.w<.5?t*t*smoothstep(1.,.97,t):r.w<1.5?1.:(.35+.65*exp(-pow(fract(r.x-t)*4.,2.)))*smoothstep(0.,.08,t);h*=r.z*mix(.3,1.,smoothstep(-1.2,.9,u.z));w=vec4(ton(r.w>1.5?.6:o.w,.8),h*M.w);}`;
 const BF=`precision mediump float;uniform mediump vec4 O;varying vec4 w;varying float q;void main(){float h=(exp(-q*q*26.)+.2*exp(-q*q*4.)*(1.-q*q))*w.a;h=min(h,1.);gl_FragColor=vec4(w.rgb*h,h);}`;
 let gl=null,rechne,punkte,baender,x2=null,leucht=null,Z=[],ziel=null,saat=null,wer=0;
 const MASSE=()=>{const v=+lies?.('punkte',0)||0;return v||(matchMedia('(pointer:coarse)').matches&&Math.min(screen.width,screen.height)<900?200:384)};
 function gib(){const g=gl,bau=(v,f,U)=>{const p=g.createProgram();for(const[t,q]of[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,f]]){const e=g.createShader(t);g.shaderSource(e,q);g.compileShader(e);if(!g.getShaderParameter(e,g.COMPILE_STATUS)&&!g.isContextLost())throw Error(g.getShaderInfoLog(e));g.attachShader(p,e)}g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS)&&!g.isContextLost())throw Error(g.getProgramInfoLog(p));const u={};for(const n of U.split(' '))u[n]=g.getUniformLocation(p,n);return{p,u,o:n=>g.getAttribLocation(p,n)}};
  if(!g.getExtension('EXT_color_buffer_float')&&!g.getExtension('EXT_color_buffer_half_float'))throw Error('Rechnen in Bildern fehlt');
  rechne=bau(SV,SF,'P V C N zP zC zN saat t dt m pegel chaos stoss sofort ruhe W bringe ro rd Q Z G X St Fw');punkte=bau(PV,PF,'P C N zP zC zN saat S plaetze Q V F G X M Z Y R1 R2 R3 R4 Sp St gross scan W fein');baender=bau(BV,BF,'Z Q M V F G X O A B C');
  const S=K.seite,bild=(D,innen)=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,innen,S,S,0,g.RGBA,g.FLOAT,D);for(const[k,v]of[[g.TEXTURE_MIN_FILTER,g.NEAREST],[g.TEXTURE_MAG_FILTER,g.NEAREST],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v);return t};
  /* der Schwarm entsteht hier und nur hier */
  const D=new Float32Array(S*S*4),E=new Float32Array(S*S*4);let v0=-1;for(let i=0;i<S*S;i++){const o=i*RUHE/(S*S)|0,k=platz[o],h=HEIM[k],j=k*4,w=1.9+1.6*s[j];D.set([h[0]*w,h[1]*w,h[2]*(1.6+s[j+2]),1],i*4);E.set([s[j]+(o!==v0?2:0),s[j+1]+(h[4]?2:0),s[j+2],s[j+3]],i*4);v0=o}saat=bild(E,g.RGBA32F);
  for(const innen of[g.RGBA32F,g.RGBA16F]){Z=[0,1].map(()=>{const B=[0,1,2,3].map(k=>bild(k?null:D,innen)),f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);B.forEach((t,k)=>g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0+k,g.TEXTURE_2D,t,0));g.drawBuffers([0,1,2,3].map(k=>g.COLOR_ATTACHMENT0+k));return{B,f}});if(g.checkFramebufferStatus(g.FRAMEBUFFER)===g.FRAMEBUFFER_COMPLETE)break;Z=[]}
  if(!Z.length)throw Error('Rechnen in Bildern fehlt');ziel=[0,1,2].map(()=>bild(null,g.RGBA32F));wer=0;K.leer=g.createVertexArray();
  const l=[];for(let n=0;n<BAND;n++)for(let i=0;i<TEILE;i++)for(const[t,q]of[[i,-1],[i,1],[i+1,-1],[i+1,-1],[i,1],[i+1,1]])l.push(t/TEILE,q,n);K.bandfeld=g.createVertexArray();g.bindVertexArray(K.bandfeld);const v=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,v);g.bufferData(g.ARRAY_BUFFER,new Float32Array(l),g.STATIC_DRAW);const o=baender.o('b');g.enableVertexAttribArray(o);g.vertexAttribPointer(o,3,g.FLOAT,false,0,0);g.bindVertexArray(null);g.bindFramebuffer(g.FRAMEBUFFER,null)}
 /* Zielpunkte auf den Grafikchip legen. Die Belichtung richtet sich nach der Fläche: Kleine, dichte Formen brennen sonst weiß aus. */
 /* dieselbe Form mit neuen Zielpunkten: Der Schwarm folgt, ohne dass der Aufbau von vorn beginnt */
 K.nach=g=>{if(!K.form||K.weg)return;K.roh=g;if(K.um)g=K.um(g);K.gewandelt=g;fuelle(g);if(gl)ziele(g);if(ruhig)zeichne()};
 /* dieselbe Form in neuen Farben: Eine Welle aus Licht läuft von unten nach oben, erst wo sie war, gilt die neue Farbe */
 K.faerbe=g=>{K.farbig=(g.ton??.08)<.9;K.nach(g);K.farbe=ruhig?[1.4,1,8,1]:[-.18,1,8,1]};
 const L=[0,1,2].map(()=>null);function ziele(G,f){const g=gl,S=K.seite,n=S*S;L.forEach((v,i)=>L[i]??=new Float32Array(n*4));const[A,B,C]=L;let karte=false;
  /* Eine Formel wird höchstens VIEL-mal gefragt, sonst stockt die Seite. Weitere Punkte legen sich dicht daneben. */
  if(f){const viel=Math.min(n,36e3);for(let i=0;i<viel;i++){const p=f(i,Math.random(),Math.random(),Math.random(),Math.random()),j=i*4,w=p[4]||0,e=Math.min(1,w|0),k=w-e,u=FARBE[e],v=FARBE[Math.min(2,e+1)];A[j]=p[0];A[j+1]=p[1];A[j+2]=p[2];A[j+3]=p[3];for(let h=0;h<3;h++){B[j+h]=u[h]+(v[h]-u[h])*k;C[j+h]=0}B[j+3]=0;C[j+3]=p[5]||0;if(p[5]>10)karte=true}
   const w=karte?.0016:.006;for(let i=viel;i<n;i++){const j=i*4,k=i%viel*4;for(let h=0;h<4;h++){A[j+h]=A[k+h]+(h<3?(Math.random()-.5)*w:0);B[j+h]=B[k+h];C[j+h]=C[k+h]}}}
  else if(!G)for(let i=0;i<n;i++){const j=i*4,h=HEIM[platz[i*RUHE/n|0]],c=FARBE[h[4]?1:0];A[j]=h[0];A[j+1]=h[1];A[j+2]=h[2];A[j+3]=h[3];B[j]=c[0];B[j+1]=c[1];B[j+2]=c[2];B[j+3]=0;C[j]=C[j+1]=C[j+2]=0;C[j+3]=19}
  else{const n0=G.orte.length/3,ton=G.ton??.08;if(n0!==n)G=anpassen(G,n0,n);for(let i=0;i<n;i++){const j=i*4,k=i*3;for(let h=0;h<3;h++){A[j+h]=G.orte[k+h];B[j+h]=G.farben[k+h];C[j+h]=G.normalen[k+h]}A[j+3]=G.hell?G.hell[i]:1;B[j+3]=ton+(G.mat?2*G.mat[i]:0)+(G.teil?16*G.teil[i]:0);C[j+3]=G.art?G.art[i]:0}}
  /* Ein Ziel ohne Zahl darf nie auf den Grafikchip: Dieser Punkt bleibt dunkel in der Mitte */for(const D of L)for(let i=0;i<D.length;i++)if(!isFinite(D[i])){D[i]=0;A[(i|3)]=0}
  [A,B,C].forEach((D,i)=>{g.bindTexture(g.TEXTURE_2D,ziel[i]);g.texSubImage2D(g.TEXTURE_2D,0,0,0,S,S,g.RGBA,g.FLOAT,D)});
  const R=128,da=new Uint8Array(R*R);let zahl=0;for(let i=0;i<n;i++){const x=(A[i*4]+1)*63.9|0,y=(A[i*4+1]+1)*63.9|0,k=x+R*y;if(x>=0&&y>=0&&x<R&&y<R&&!da[k]){da[k]=1;zahl++}}K.licht=karte?.42:.55*klemm(zahl/4500,.15,1.2)}
 const anpassen=(G,n0,n)=>{const o={...G};for(const[k,w]of[['orte',3],['farben',3],['normalen',3],['hell',1],['art',1],['mat',1],['teil',1]])if(G[k]){const q=G[k],z=o[k]=new Float32Array(n*w);/* einzeln: jeder Punkt genau einmal, was übrig ist, ruht dunkel dahinter */for(let i=0;i<n;i++){const v=(G.einzeln&&n>n0?i%n0:Math.min(n0-1,(i+.5)*n0/n|0))*w;for(let h=0;h<w;h++)z[i*w+h]=G.einzeln&&k==='hell'&&i>=n0?0:q[v+h]}}return o};
 function ohneGL(){try{return localStorage.getItem('ion.ohnegl')==='1'}catch{return false}}
 try{gl=ohneGL()?null:cv.getContext('webgl2',{alpha:true,antialias:false,depth:true,premultipliedAlpha:true,powerPreference:'high-performance'});if(gl){const e=gl.getExtension('WEBGL_debug_renderer_info'),n=e?String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)):'';K.ohneChip=/swiftshader|llvmpipe|software|basic render/i.test(n);K.seite=K.ohneChip?+(self.__punkte||128):MASSE();gib()}}catch(e){console.warn('Kern ohne WebGL 2: '+e.message);gl=null;K.seite=0}
 if(!gl){const n=el('canvas',{id:'bild','aria-hidden':'true'});cv.replaceWith(n);x2=n.getContext('2d')}else{cv.addEventListener('webglcontextlost',e=>{e.preventDefault();K.weg=true});cv.addEventListener('webglcontextrestored',()=>{gib();K.weg=false;const f=K.form;K.wieder?.(f)||(K.form=f||'',ziele(null))})}
 K.gl=!!gl;const flaeche=()=>$('bild');

 /* ---- Ausweichform ---- */
 const stern=f=>{const k=el('canvas',{width:24,height:24}),x=k.getContext('2d'),g=x.createRadialGradient(12,12,0,12,12,12);g.addColorStop(0,`rgba(${f},1)`);g.addColorStop(.34,`rgba(${f},.8)`);g.addColorStop(.62,`rgba(${f},.2)`);g.addColorStop(1,`rgba(${f},0)`);x.fillStyle=g;x.fillRect(0,0,24,24);return k};
 function male2(w){const D=K.D,R=K.r*D,X=K.W*D/2,Y=K.H*D/2;leucht??={};const F=leucht[K.stumm.w>.5]??=(K.stumm.w>.5?['62,112,190','112,160,224','112,160,224']:['72,160,255','206,238,255','255,180,92']).map(stern);
  x2.setTransform(1,0,0,1,0,0);x2.clearRect(0,0,K.W*D,K.H*D);x2.globalCompositeOperation='screen';const g=[Math.cos(w[0]),Math.sin(w[0]),Math.cos(w[1]),Math.sin(w[1])];
  const lage=(p,x,y,z)=>{const u=g[0]*x-g[1]*z,o=g[1]*x+g[0]*z,v=g[2]*y-g[3]*o,t=g[3]*y+g[2]*o,f=3.6/(3.6-t);p[0]=X+u*R*f;p[1]=Y-v*R*f;p[2]=t;p[3]=f;return p},P=[0,0,0,0];
  for(let i=0;i<K.n;i++){const e=anteil(i),j=i*4,k=i*3;bewege(a,c,i,1);const x=q[0],y=q[1],z=q[2],h=q[3];if(e>0){bewege(b,d,i,1)}else{q[0]=x;q[1]=y;q[2]=z;q[3]=h}
   const u=Math.sin(Math.PI*e)*.55,H=(h+(q[3]-h)*e)*w[2];lage(P,x+(q[0]-x)*e+(s[j+1]-.5)*1.5*u,y+(q[1]-y)*e+(s[j+2]-.5)*1.2*u,z+(q[2]-z)*e+(s[j+3]-.5)*1.5*u);const al=klemm(H*(.24+.76*klemm((P[2]+1.05)/2))*(K.stumm.w>.5?.6:1));if(al<.02)continue;
   const m=Math.max(2.4,D*(2.8+4.4*s[j+3]*s[j+3])*P[3]*klemm(K.r/185,.46,1.5)*1.18*(1-.2*K.fein)),fa=c[k]+(d[k]-c[k])*e;x2.globalAlpha=al;x2.drawImage(F[fa>1.5?2:fa>.5?1:0],P[0]-m/2,P[1]-m/2,m,m)}
  x2.lineCap='butt';for(const v of K.band){if(!v||v.hell<.01)continue;const n=v.faden?18:46;let alt=null;for(let i=0;i<=n;i++){const t=i/n;let o;if(v.faden){o=[X+(v.von[0]+(v.bis[0]-v.von[0])*t)*R,Y-(v.von[1]+(v.bis[1]-v.von[1])*t+v.bug*Math.sin(Math.PI*t))*R]}
    else{const w=v.phase+t*v.laenge;q[0]=Math.cos(w)*v.radius;q[1]=Math.sin(w)*v.radius;q[2]=0;dr(1,2,v.nx||0);dr(0,1,v.nz||0);dr(0,2,v.ny||0);lage(P,q[0],q[1]+(v.y||0),q[2]);o=[P[0],P[1],P[2]]}
    if(alt){x2.globalAlpha=klemm(v.hell*(v.voll||v.faden?.8:t*t*(1.02-t>.03?1:0))*(o[2]===undefined?1:.3+.7*klemm((o[2]+1.2)/2.1))*w[2]);x2.strokeStyle=`rgb(${K.stumm.w>.5?'86,138,210':v.farbe?'206,238,255':'92,200,255'})`;x2.lineWidth=D*(v.breite||5)*.32;x2.beginPath();x2.moveTo(alt[0],alt[1]);x2.lineTo(o[0],o[1]);x2.stroke()}alt=o}}x2.globalAlpha=1}

 /* ---- ein Bild ---- */
 K.welle=()=>{if(!ruhig)stoss=Math.max(stoss,1)};
 K.farbe=[1.4,0,0,0];K.farbig=false;
 /* Wirkungen: Ziele, denen die Anzeige weich folgt. ebene [x,y,z,Abstand], stelle [x,y,z,Radius] im Raum der Form; ton 1 heißt ganz blau, tonS wie sehr das gilt; wahl das hervorgehobene Teil */
 const RUHIG={roentgen:0,schnitt:0,licht:0,lupe:0,ton:0,tonS:0,wahl:0,wahlS:0},weich={...RUHIG,tief:0,ebene:[1,0,0,1.2],stelle:[0,0,1,.4]};K.wirk={...RUHIG,ebene:[1,0,0,1.2],stelle:[0,0,1,.4]};K.weich=weich;K.eis=0;K.um=null;K.roh=null;K.stil=0;K.flott=1;
 function wirke(dt){const W=K.wirk,w=weich,e=ruhig?1:1-Math.exp(-dt*5.5);for(const k of['roentgen','schnitt','licht','lupe','tonS','wahlS']){w[k]+=(W[k]-w[k])*e;if(Math.abs(W[k]-w[k])<.002)w[k]=W[k]}{const z=K.roh?.tief&&K.morph>1.3?1-W.roentgen:0;w.tief+=(z-w.tief)*(ruhig?1:Math.min(1,dt*3));if(Math.abs(z-w.tief)<.003)w.tief=z}if(w.tonS<.02)w.ton=W.ton;else w.ton+=(W.ton-w.ton)*e;if(W.wahl)w.wahl=W.wahl;
  const E=ruhig||w.schnitt<.02?1:1-Math.exp(-dt*9),S=ruhig||w.licht+w.lupe<.02?1:1-Math.exp(-dt*(W.eil||3.4));for(let i=0;i<4;i++){w.ebene[i]+=(W.ebene[i]-w.ebene[i])*E;w.stelle[i]+=(W.stelle[i]-w.stelle[i])*S}}
 K.wirke=wirke;
 K.takt=dt=>{const st=B.z,ohr=B.ohr,o=B.o!==undefined||ohr==='offen',hz=st==='hoert'?1:st==='ruhe'&&ohr==='offen'?.6:0,st1=ohr==='stumm'&&st==='ruhe'?1:0;
  K.hoert.auf(hz,dt);/* kein Ringgebilde mehr: Der Kern regt sich nur, bei längerem Denken formt er die Weltkugel (16-holo) */K.denkt.auf(st==='denkt'?.12:0,dt);K.spricht.auf(st==='spricht'?1:0,dt);K.stumm.auf(st1,dt);K.holo.auf(K.form?1:0,dt);
  let p=0;if(st==='spricht')p=stimmPegel()||0;else if(hz){const e=typeof ohrPegel==='function'&&o?ohrPegel():null;p=e??klemm(.1+.05*Math.sin(K.t*2.1)+stoss*.8)}
  K.pegel+=(p-K.pegel)*Math.min(1,dt*(p>K.pegel?22:9));stoss*=Math.exp(-dt*4);
  /* eingefroren: Zeit und Verwandlung stehen, drehen und betrachten geht weiter */wirke(dt);const dreht=dt;if(K.eis)dt=0;
  const flott=(1+K.spricht.w*.7+K.hoert.w*.25)*(1-K.stumm.w*.86);K.t+=dt*flott;K.bahn+=dt*(.35+2.3*K.denkt.w);K.luft=atem?atem(performance.now()):0;
  K.boot=Math.min(1,K.boot+dt/1.5);if(K.m<1){K.m+=dt*K.tempo;if(K.m>.9999)K.m=1}K.morph=(K.morph??9)+dt*(K.morph<2.4?K.flott:1);if(K.haltBei&&K.morph>K.haltBei)K.morph=K.haltBei;if(K.stil&&K.morph>(K.form?3.1:3.4))K.stil=0;K.dt=(K.dt||0)+(K.eis&&K.morph>2.4&&!K.stil?dreht:dt);
  {/* Farbe kommt erst, wenn die Form steht. Formt er um, verblasst sie vorher, nichts springt. */const w=K.farbe;w[3]=klemm(w[3]+(K.farbig?dt:-dt)/.3);if(!K.farbig||K.morph<2.2)w[1]=Math.max(0,w[1]-dt/.35);else if(w[1]<1){w[0]=-.18;w[1]=1;w[2]=Math.random()*2|0}if(w[1]===1&&w[0]<1.4)w[0]=ruhig?1.4:w[0]+dt*(1.35-.45*Math.sin(klemm(w[0])*Math.PI))}
  dt=dreht;K.nachForm?.(dt);
  /* Zeiger gibt Tiefe, ohne ihn schwebt das Bild von selbst ein wenig */
  /* starr: aus einem Bild geformt, nur ein Hauch davon, sonst schaut man dahinter */const z=!K.form?1:K.starr?.24:1.35;K.px.auf(K.zeiger[0]*.3*z+.16*Math.sin(K.t*.31)*(!K.form?.5:K.starr?.55:1.3),dt);K.py.auf(K.zeiger[1]*.2*z+.05*Math.sin(K.t*.23+1),dt)};
 /* der Blick durch eine Stelle des Bildschirms (in Radien ab der Mitte) in den Raum der Form: Anfang und Richtung */
 K.strahlen=f=>{const l=Math.hypot(f[0],f[1],3.6),zurueck=v=>{q[0]=v[0];q[1]=v[1];q[2]=v[2];dr(1,2,-K.py.w);dr(0,2,-K.px.w);dr(1,2,-K.neig);dr(0,2,-K.dreh);return[q[0],q[1],q[2]]};return[zurueck([0,0,3.6]),zurueck([f[0]/l,f[1]/l,-3.6/l])]};
 const roh=[new Float32Array(BAND*4),new Float32Array(BAND*4),new Float32Array(BAND*4)];
 const chaos=feder(0,40),stups=feder(0,60),licht=feder(.4,16),einzeln=feder(0,18),pegelS=feder(0,90);
 const leben=(u,at)=>{const g=gl;g.uniform4f(u.Q,K.t,K.bahn,K.pegel,stoss);g.uniform4f(u.Z,klemm(K.hoert.w),klemm(K.denkt.w),klemm(K.spricht.w),klemm(K.stumm.w));g.uniform1f(u.W,at||0);g.uniform4f(u.G,K.dreh,K.neig,klemm(K.suche.w),K.strahl);g.uniform4f(u.X,...K.karte)};
 const bind=(P,L)=>L.forEach(([n,t],i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(P.u[n],i)});
 const rechnen=(A,B)=>{const g=gl,S=K.seite;g.bindVertexArray(K.leer);g.disable(g.BLEND);g.bindFramebuffer(g.FRAMEBUFFER,B.f);g.viewport(0,0,S,S);g.useProgram(rechne.p);bind(rechne,[['P',A.B[0]],['V',A.B[1]],['C',A.B[2]],['N',A.B[3]],['zP',ziel[0]],['zC',ziel[1]],['zN',ziel[2]],['saat',saat]])};
 /* vor jedem neuen Ziel: den sichtbaren Stand (Drehung, Karte) in die Orte übernehmen */
 function umzug(){if(K.weg||K.welt||!K.gemalt)return;const u=rechne.u,g=gl;rechnen(Z[wer],Z[wer^=1]);leben(u,K.luft);const[d,n,x]=K.gemalt;g.uniform4f(u.G,d,n,0,0);g.uniform4f(u.X,...x);g.uniform1i(u.bringe,1);g.uniform4f(u.St,0,K.weiter||0,0,0);g.drawArrays(g.TRIANGLES,0,3);g.bindFramebuffer(g.FRAMEBUFFER,null);K.welt=true}
 K.male=()=>{const R=K.r;if(R<8||K.weg||K.verdeckt)return;const L=K.band,b0=glatt(klemm(K.boot*1.6-.5)),at=K.luft||0;
  /* Um das Hologramm liegen keine Striche. Bögen zeigt nur eine Form, die daraus besteht (Umlaufbahn, ablaufende Zeit). */
  L.fill(null,0,7);
  if(K.bahnen&&K.form)for(let i=0;i<3;i++)L[i]=K.bahnen[i]||null;
  L[4]=null;if(K.faeden)for(let i=0;i<2;i++)L[5+i]=K.faeden[i]||null;
  const w=[K.px.w,K.py.w,b0,K.m<1?.55:0];if(x2)return male2(w);
  const[A,B1,C]=roh;for(let i=0;i<BAND;i++){const v=L[i],j=i*4;if(!v){B1[j+2]=0;continue}if(v.faden){A.set([...v.von,v.bug],j);B1.set([v.puls||0,v.breite||5,v.hell,2],j);C.set([...v.bis,0],j)}else{A.set([v.radius,v.nx||0,v.nz||0,v.phase],j);B1.set([v.laenge,v.breite,v.hell,v.voll?1:0],j);C.set([v.ny||0,v.y||0,0,v.farbe||0],j)}}
  const g=gl,D=K.D,Wp=K.W*D,Hp=K.H*D,S=K.seite,dt=Math.min(1/30,K.dt||0),neu=K.dt>0||K.jetzt;K.dt=0;
  g.bindVertexArray(K.leer);
  if(neu){/* rechnen */const A=Z[wer],B=Z[wer^=1],u=rechne.u,ruht=!K.form&&!K.nebel;chaos.auf(K.nebel||K.form==='wirbel'?1:0,dt);pegelS.auf(klemm(K.pegel*(K.spricht.w+K.hoert.w)*.25,0,.25),dt);if(!(K.stil&&K.morph<.5))licht.auf(K.licht??.4,dt);einzeln.auf(K.form&&K.roh?.einzeln?1:0,dt);
   /* nur ein echter Finger oder die Hand vor der Kamera schiebt die Punkte beiseite, die Maus nie: Sie würde ein Loch in die Form reißen */const f=K.finger?.maus?null:K.finger,m=!K.form||K.karte[0]>1.01;stups.auf(f&&!m&&!ruhig?1:0,dt);const o=[0,0,3.6],r=[0,0,-1];if(f)[K.strahlO,K.strahlR]=K.strahlen(f);
   rechnen(A,B);
   g.uniform1f(u.ruhe,ruht?1:0);g.uniform1i(u.bringe,K.welt?2:0);K.welt=false;leben(u,at);g.uniform1f(u.t,K.t);g.uniform1f(u.dt,dt);g.uniform1f(u.m,K.morph);g.uniform1f(u.pegel,pegelS.w);g.uniform1f(u.chaos,klemm(chaos.w));g.uniform1f(u.stoss,klemm(stups.w));g.uniform1f(u.sofort,K.jetzt||0);g.uniform4f(u.St,K.stil,0,0,0);g.uniform4f(u.Fw,K.farbe[0],K.farbe[2]>7&&K.farbe[0]<1.38?1:0,0,0);g.uniform3f(u.ro,...(K.strahlO||o));g.uniform3f(u.rd,...(K.strahlR||r));g.drawArrays(g.TRIANGLES,0,3);g.bindFramebuffer(g.FRAMEBUFFER,null);if(K.jetzt){licht.w=K.licht??.4;K.jetzt=0}}
  g.viewport(0,0,Wp,Hp);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);
  if(L.some(v=>v?.hell>.004)){g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);const u=baender.u;g.useProgram(baender.p);g.uniform4f(u.Z,klemm(K.hoert.w),klemm(K.denkt.w),klemm(K.spricht.w),klemm(K.stumm.w));g.uniform4f(u.Q,K.t,K.bahn,K.pegel,stoss);g.uniform4f(u.M,K.m,at,0,b0);g.uniform4f(u.V,Wp/2,Hp/2,R*D,D);g.uniform4f(u.F,Wp,Hp,w[0],w[1]);g.uniform4f(u.G,K.dreh,K.neig,klemm(K.suche.w),K.strahl);g.uniform4f(u.X,...K.karte);g.uniform4f(u.O,klemm(K.spielt.w),0,0,K.fein);g.uniform4fv(u.A,A);g.uniform4fv(u.B,B1);g.uniform4fv(u.C,C);g.bindVertexArray(K.bandfeld);g.drawArrays(g.TRIANGLES,0,BAND*TEILE*6);g.bindVertexArray(K.leer)}
  /* zeichnen. Eine Form addiert ihr Licht, der Kern in Ruhe liegt wie Licht auf Glas: Überlagertes wird heller, behält aber sein Blau. */
  const ganz=!K.form&&!K.nebel&&(K.morph>5||K.boot<1),/* Auf wenig Platz lägen so viele Punkte übereinander und rauschten. Dann steht jeder zweite oder vierte: dieselben Punkte, nur lichter. */eng=R*D<62?2:R*D<88?1:0,heim=RUHE>>eng,J=Z[wer],u=punkte.u;/* gewechselt wird nur, wenn gerade alles fliegt */if(ganz||K.form&&K.morph<.25)K.duenn=K.spar>0;const jede=K.duenn&&!ganz?2:1,alle=S*S/jede|0;g.blendFuncSeparate(g.ONE,K.form||K.nebel||K.stil===9&&K.morph<1.7?g.ONE:g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);g.useProgram(punkte.p);bind(punkte,[['P',J.B[0]],['C',J.B[2]],['N',J.B[3]],['zP',ziel[0]],['zC',ziel[1]],['zN',ziel[2]],['saat',saat]]);
  leben(u,at);g.uniform1i(u.S,S);g.uniform1i(u.plaetze,ganz?heim:jede>1?-jede:0);g.uniform1f(u.fein,K.fein);g.uniform4f(u.V,Wp/2,Hp/2,R*D,D);g.uniform4f(u.F,Wp,Hp,w[0],w[1]);g.uniform4f(u.M,b0*licht.w*(1-K.stumm.w*.45)*(1+.35*stoss)*(jede>1?1.28:1)*(ganz?1+.3*eng:1),klemm(K.stumm.w),0,b0);
  g.uniform4f(u.Y,...K.farbe);{const w=weich,an=K.form?1:0;g.uniform4f(u.R1,w.roentgen*an,w.schnitt*an,w.licht*an,w.lupe*an);g.uniform4f(u.St,K.stil,klemm(2.2-K.morph),w.tief,0);g.uniform4f(u.R2,...w.ebene);g.uniform4f(u.R3,...w.stelle);g.uniform4f(u.R4,w.ton,w.tonS*an,w.wahl,w.wahlS*an)}/* stehen nur wenige Punkte einzeln da, sind sie so groß wie die des ruhenden Kerns, egal wie viele der Schwarm hat */g.uniform1f(u.gross,R*D*.0086*384/S*(jede>1?1.25:1)*(1+Math.max(0,S/185-1)*klemm(einzeln.w)));g.uniform1f(u.scan,K.form&&K.form!=='wirbel'&&K.karte[0]<1.01&&K.morph<2.4&&!ruhig&&!K.stil?-1.3+K.morph*1.15:-9);
  if(weich.tief>.001&&!ganz){g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.depthMask(true);g.clear(g.DEPTH_BUFFER_BIT);g.colorMask(false,false,false,false);g.uniform4f(u.St,K.stil,klemm(2.2-K.morph),weich.tief,1);g.drawArrays(g.POINTS,0,alle);g.colorMask(true,true,true,true);g.depthMask(false);g.uniform4f(u.St,K.stil,klemm(2.2-K.morph),weich.tief,0)}
  g.drawArrays(g.POINTS,0,K.zahl=ganz?heim:alle);g.disable(g.DEPTH_TEST);
  /* der Boden unter der Form, nur wo Platz und Kraft dafür da sind */
  const boden=K.form&&!ganz&&jede<2&&K.karte[0]<1.01&&K.mess.stufe<2&&B.form!=='klein'?klemm(K.morph*.7-.6)*klemm(K.holo.w):0;if(boden>.02){g.uniform3f(u.Sp,-K.sohle,.2*boden,K.platz?.ring??1);g.uniform1f(u.gross,R*D*.0086*384/S*1.5);g.drawArrays(g.POINTS,0,S*S>>2)}g.uniform3f(u.Sp,0,0,1);g.bindVertexArray(null);K.gemalt=[K.dreh,K.neig,[...K.karte]]};

 /* wo ein Punkt der Form gerade auf dem Bildschirm steht: für Namen, die mitwandern */
 const wP=new Float32Array(4),wA=new Float32Array(3);K.wo=(p,art=12)=>{wP.set(K.umOrt&&K.um?K.umOrt(p):p);wP[3]=1;wA[1]=art;bewege(wP,wA,0);dr(0,2,K.px.w);dr(1,2,K.py.w);const f=3.6/(3.6-q[2]);return[K.x+q[0]*f*K.r,K.y-q[1]*f*K.r,q[2],q[3]]};

 /* wo die Punkte der Ruheform gerade stehen, in Bildschirmpunkten: x, y, Farbe und Helligkeit (vor und nach dem Komma), Größe. Der Auftakt lässt den Namen dorthin zerfallen. */
 K.orte=(z,n)=>{const g=K.r*.0112;for(let i=0;i<n;i++){const j=i*4;bewege(b,d,i,1);dr(0,2,K.px.w);dr(1,2,K.py.w);const f=3.6/(3.6-q[2]),k=Math.max(0,d[i*3+2]);z[j]=K.x+q[0]*f*K.r;z[j+1]=K.y-q[1]*f*K.r;z[j+2]=Math.floor(d[i*3])+Math.min(.98,Math.max(0,q[3]*(.2+.8*glatt(klemm((q[2]+1.05)/2)))*(1+k*.16)*1.22*.98));z[j+3]=Math.max(1.5/K.D,(.75+.75*s[j+3])*f*g*(1+k*.3))}};K.saat=i=>s[i*4+2];
 /* den ganzen Schwarm so auslesen, wie er gerade in der Luft steht: Orte, Farben, Normalen, Helligkeit (für den Schnappschuss) */
 K.lies=()=>{if(!gl||K.weg)return null;const S=K.seite,n=S*S,B=new Float32Array(n*4),o={orte:new Float32Array(n*3),farben:new Float32Array(n*3),normalen:new Float32Array(n*3),hell:new Float32Array(n)};gl.bindFramebuffer(gl.FRAMEBUFFER,Z[wer].f);for(const[k,z,h]of[[0,o.orte],[2,o.farben],[3,o.normalen,1]]){gl.readBuffer(gl.COLOR_ATTACHMENT0+k);gl.readPixels(0,0,S,S,gl.RGBA,gl.FLOAT,B);for(let i=0;i<n;i++){for(let j=0;j<3;j++)z[i*3+j]=B[i*4+j];if(h)o.hell[i]=B[i*4+3]}}gl.readBuffer(gl.COLOR_ATTACHMENT0);gl.bindFramebuffer(gl.FRAMEBUFFER,null);return o};

 /* Ort und Größe folgen gefedert der Bühne, die Leinwand wandert als Ganzes mit */
 const fx=feder(0,48),fy=feder(0,48),fr=feder(0,48),fs=feder(1.1,48),schein=$('schein'),kegel=$('kegel');
 K.ort=dt=>{const b=$('buehne'),k=B.form==='klein',/* die ganze Fläche gehört der Form (js/29-felder.js): {y,r,sohle,ring} */P=K.form&&!k?K.platz:null,X=b.offsetLeft+b.offsetWidth/2+(k?0:K.schub),Y=P?P.y:b.offsetTop+b.offsetHeight*(K.form&&!k?.445:.5),R=P?P.r:k?Math.min(b.offsetWidth,b.offsetHeight)*(K.form?.35:.3):Math.min(b.offsetWidth*.36,b.offsetHeight*(K.form?.325:.345),innerWidth<1000?210:innerWidth<1800?250:340);
  if(!fr.w||ruhig){fx.w=X;fy.w=Y;fr.w=R;fs.w=P?P.sohle:1.1}else{fx.auf(X,dt);fy.auf(Y,dt);fr.auf(R,dt);fs.auf(P?P.sohle:1.1,dt)}K.sohle=fs.w;K.x=fx.w;K.y=fy.w;K.r=Math.max(0,fr.w);K.gleitet=Math.abs(X-fx.w)+Math.abs(Y-fy.w)+Math.abs(R-fr.w)>.6;
  flaeche().style.transform=`translate(${K.x-K.W/2}px,${K.y-K.H/2}px)`;const p=K.pegel*(K.spricht.w+.6*K.hoert.w),a=K.luft||0;schein.style.transform=`translate(${K.x}px,${K.y}px) scale(${K.r/100*(1+p*.22+a*.3)})`;if(K.form)kegel.style.transform=`translate(${K.x}px,${K.y-(1.1-K.sohle)*K.r}px) scale(${K.r/100})`;schein.style.opacity=klemm((.62+p*.5+K.denkt.w*.12+K.holo.w*.05)*(1-K.stumm.w*.72)*klemm(K.boot*1.4))};
 const STUFEN=[2,1.6,1.3,1];
 K.masse=()=>{const W=$('app').offsetWidth,H=$('app').offsetHeight,k=B.form==='klein',R=k?Math.min(W,H)*.32:K.platz?.r||Math.min(W*.42,H*.24,W<1800?250:340);K.D=Math.min(devicePixelRatio||1,STUFEN[Math.max(K.mess.stufe,K.spar)]);K.W=k?Math.min(W,H)*1.1:Math.ceil(Math.min(W+60,Math.max(R*4.7,420)));K.H=k?Math.min(W,H)*1.1:Math.ceil(Math.min(H+60,Math.max(R*3.9,460)));
  const f=flaeche();f.width=Math.round(K.W*K.D);f.height=Math.round(K.H*K.D);f.style.width=K.W+'px';f.style.height=K.H+'px';K.n=x2?2300:N};
 /* Dauert ein Bild zu lange, sinkt erst die Auflösung. Reicht das nicht, bekommt der nächste Start weniger Punkte. */
 const neu=()=>{K.masse();K.male()};K.spare=n=>{if(n!==K.spar){K.spar=n;neu()}};let lang=0,zahl=0,summe=0,davor=0,pause=0;K.miss=(js,takt)=>{const m=K.mess;m.js+=(js-m.js)*.08;m.takt+=(takt-m.takt)*.08;m.bilder++;if(m.bilder<20)return;zahl++;summe+=takt;if(js>12||takt>24)lang++;if(zahl<45)return;
  const s=summe/zahl;if(davor&&s>davor*.86&&m.js<12){m.stufe--;davor=0;pause=90;neu()}else if(pause)pause--;else if(lang>27&&m.stufe<STUFEN.length-1){davor=s;m.stufe++;neu()}else{if(lang>27&&s>34&&K.seite>200&&!K.ohneChip)leg('punkte',K.seite>256?256:200);davor=0}zahl=lang=summe=0};
 K.start=()=>{fuelle(null,huelleP);for(let i=0;i<N;i++){const j=i*4;a[j]=b[j]*(1.9+1.6*s[j]);a[j+1]=b[j+1]*(1.9+1.6*s[j+1]);a[j+2]=b[j+2]*(1.6+s[j+2]);a[j+3]=0;c[i*3]=d[i*3];c[i*3+1]=0;c[i*3+2]=1}if(gl)ziele(null);K.m=ruhig?1:0;K.morph=ruhig?9:0;K.jetzt=ruhig?1:0;K.tempo=1/1.9};K.start();
 K.zuf=zuf;return K})();
const welle=()=>KERN.welle(),mass=()=>KERN.masse();
addEventListener('resize',()=>{mass();zeichne()});
/* Zeiger für die Tiefe, nur mit Maus: Finger verdecken das Bild ohnehin. Die Stelle unter der Maus (maus:1) gilt für „Was ist das?“, Lupe und Zeigen; die Punkte bleiben dabei, wo sie sind. */
addEventListener('pointermove',e=>{const k=KERN;if(e.pointerType==='mouse'&&k.r){k.zeiger=[klemm((e.clientX-k.x)/(innerWidth*.5),-1,1),klemm((e.clientY-k.y)/(innerHeight*.5),-1,1)];const x=(e.clientX-k.x)/k.r,y=-(e.clientY-k.y)/k.r;k.finger=Math.hypot(x,y)<1.25?Object.assign([x,y],{maus:1}):null}},{passive:true});document.documentElement.addEventListener('pointerleave',()=>{KERN.zeiger=[0,0];KERN.finger=null});
/* höchstens 60 Bilder, in Ruhe die Hälfte, auf Akku oder neben einem Spiel noch weniger */
let vor=0;const lauf=ms=>{requestAnimationFrame(lauf);if(document.hidden)return;const t=ms/1e3,k=KERN,still=B.z==='ruhe'&&k.boot===1&&k.m===1&&!atem&&!k.gleitet&&!k.form&&k.hoert.w<.02&&k.spricht.w<.02&&k.denkt.w<.02;if(t-vor<(still?[.029,.047,.08][k.spar]:k.spar?.029:.0145))return;
 const takt=(t-vor)*1e3,dt=Math.min(k.spar?.1:.05,Math.max(.001,t-vor)),t0=performance.now();vor=t;k.ort(dt);k.takt(dt);k.male();if(!still&&!k.spar&&takt<200)k.miss(performance.now()-t0,takt)};
/* Standbild: für ruhige Bewegung und kurz nach jeder Änderung */
function zeichne(){if(!ruhig||!KERN.W)return;const k=KERN;for(const[f,z]of[[k.hoert,B.z==='hoert'?1:0],[k.denkt,B.z==='denkt'?.12:0],[k.spricht,B.z==='spricht'?1:0],[k.stumm,B.ohr==='stumm'&&B.z==='ruhe'?1:0],[k.holo,k.form?1:0]]){f.w=z;f.v=0}k.pegel=B.z==='spricht'?.45:B.z==='hoert'?.3:0;k.luft=0;k.boot=1;k.m=1;k.wirke(.02);k.ort(.02);k.male()}
