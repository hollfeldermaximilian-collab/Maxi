/* Das Bild des Auftakts, ganz auf der Grafikkarte: L.E.O. fährt als Hologramm hoch, aus denselben Lichtpunkten, Farben und Glasfeldern wie die Seite, und das Lied treibt jede Bewegung:
   der Projektor glimmt – 0,73 der Kern zündet, Achtel für Achtel legen sich Spulen und Ringe um ihn – 2,89 die Ringe stellen sich quer und werden zur Kugel, ringsum klappen die Felder der Seite auf –
   5,06 aus der Kugel wird die Erde, die Ringe legen sich als Scheibe um sie, und mit 6,14, 7,17 und 7,69 gehen Lichtbögen in die Welt –
   in der Pause stürzt die Kamera auf die Erde zu, dorthin, wo L.E.O. zu Hause ist, und mit 9,34 zerspringt sie in die Bauteile eines Reaktors –
   sie schweben ringsum im Raum, und mit dem Schlagzeug fliegen sie Gruppe für Gruppe heran und rasten ein; er zündet, und daraus wird eine große Kugel aus Geflechten, die sich Schlag für Schlag zum Kern der Seite zusammenzieht, während die Felder sich auf ihren Plätzen zeichnen; mit 17,01 gibt eine Welle vom Kern aus die Seite frei. Diesen Teil rechnet 20-auftakt-netz.js. Schrift kommt keine vor.
   Die Punkte am Anfang und am Ende sind dieselben. Wo alles steht, rechnet sich allein aus der Zeit: Fallen Bilder aus, bleibt der Takt.
   auftaktMaler(leinwand, ort) gibt {mal(t,warte), klang(aufnahme), weg()} zurück oder null, wenn das Gerät es nicht kann. ort() sagt, wo die Mitte ist und wie groß das Maß: {x,y,h}.
   mal() liefert false, wenn der Rechner selbst mit der kleinsten Stufe nicht mitkommt: Dann übernimmt auftaktSchlicht. weg() gibt alles wieder frei.
   Zur Seite hin gibt es nur diese Übergabe: KERN.orte(z,n) füllt je Punkt x, y, Farbe und Helligkeit, Größe; KERN.saat(i) die Tönung; KERN.n und KERN.RUHE sagen, wie viele es in Ruhe sind. */
/* Anschläge der Aufnahme. 0 bis 5 die Gitarre, dann die Pause, 6 sie allein, 7 der Auftakt des Schlagzeugs, 8 sein Einsatz, 9 bis 19 die Schläge danach. Der nächste, bei 17,01, gehört der Seite; der Gesang beginnt erst bei 18,65, da ist die Musik schon aus. */
const LIEDTAKT=[.73,2.89,5.06,6.14,7.17,7.69,9.34,10.17,10.70,11.22,11.77,12.29,12.81,13.34,13.87,14.39,14.92,15.44,15.96,16.48],/* gilt für dieses Öffnen: nach der Aufnahme, die auf dem Gerät liegt, sonst wie LIEDTAKT */AUFTAKTSCHLAG=[...LIEDTAKT],AUFTAKTSOG=8.28,/* die Seite baut sich im Verborgenen auf, dann gibt die Welle sie frei */AUFTAKTSEITE=16.05,AUFTAKTWELLE=17.01,AUFTAKTLANG=19;
/* Lautstärke der Aufnahme über neunzehn Sekunden, 256 Werte von 0 bis z, jeder gemessen an seiner Umgebung: So leuchtet die Gitarre allein so hell wie später mit dem Schlagzeug. Kommt der Ton, wird sie an ihm neu gemessen. */
const AUFTAKTHUELLE='0000000001wywwzzyzzztg63222211111111112vzzxxxuvvvvf74322111111111111rzyzxwvyxxyn549yyxzywxxxync5exwxqa5fyzwtyvwd6332200000000166555656665z531100ql61110r933666vzd7777zf42110kxc3111aw43277bzg76667x632677xj85776x632678zi6h966xa87211yl62211zb43777zm7a521000000';
const auftaktPegel=w=>{const m=w.reduce((a,b)=>Math.max(a,b),1e-6);return w.map((v,i)=>{let u=m*.06;for(let k=Math.max(0,i-20);k<=i+20&&k<w.length;k++)u=Math.max(u,w[k]);return klemm(v/u*1.04)})};
/* Die Ringe. g: Anschlag, mit dem ein Teil kommt, s: so viele Achtel danach. art: 0 Linie, 1 Skala, 2 Striche, 3 Punkte, 4 Platte, 5 Lichtspur, 7 Funke.
   r1: Halbmesser im Reaktor, rk: in der Kugel. b: halbe Breite. a, l: Anfang und Länge in Umläufen. ax, kipp: wie der Reifen in der Kugel steht. */
const AUFTAKTRINGE=(()=>{let z=41;const zuf=()=>(z=z*16807%2147483647)/2147483647,L=[];let nr=0;
 const r=(g,s,art,r1,r2,b,o={})=>L.push({g,s,art,r1,r2:r2+.044,b,n:0,voll:.5,hell:1,v:0,z:0,a:zuf(),l:1,saat:zuf()*90,ax:nr*2.4+.3,kipp:.35+1.2*((nr*.618)%1),rk:.60+.10*((nr*.382)%1),...o}),
 /* k gleiche Stücke mit Lücken */teile=(k,luecke,g,s,art,r1,r2,b,o={})=>{const a=zuf();nr++;for(let i=0;i<k;i++)r(g,s,art,r1,r2,b,{...o,a:a+i/k,l:(1-luecke)/k})},
 /* ungleiche Bögen: [Anfang, Länge] */boegen=(B,g,s,art,r1,r2,b,o={})=>{nr++;for(const[a,l]of B)r(g,s,art,r1,r2,b,{...o,a,l})},eins=(...a)=>{nr++;r(...a)};
 /* der Kern und seine zehn Spulen */
 eins(0,0,0,.150,1.000,.0034,{hell:1.3});r(0,0,0,.164,1.012,.0013,{hell:.7});teile(10,.24,0,0,4,.236,1.040,.040,{v:.10,n:420,hell:1.15,rk:.40});eins(0,0,0,.292,1.062,.0026,{hell:1.1});
 eins(0,1,1,.322,1.082,.013,{n:144,v:-.16,hell:.85,z:.03});eins(0,1,0,.346,1.096,.0014,{hell:.8,z:.03});
 eins(0,2,2,.370,1.112,.0045,{n:56,voll:.62,v:.30,hell:.9,z:.05});boegen([[.02,.27],[.52,.19]],0,2,5,.402,1.134,.018,{v:-.24,n:190,hell:.95,z:.06});boegen([[.12,.2],[.45,.08],[.62,.2]],0,2,0,.436,1.156,.0036,{v:.5,hell:1.15,z:.06});
 boegen([[0,.155],[.185,.07],[.30,.235],[.60,.11],[.745,.215]],0,3,4,.480,1.190,.026,{v:-.17,n:240,hell:1,z:-.03});eins(0,3,0,.518,1.216,.0030,{hell:1.15,z:-.03});eins(0,3,1,.548,1.236,.018,{n:180,v:.09,hell:.95,z:-.03});
 eins(0,4,3,.588,1.262,.0044,{n:96,v:.2,z:.04});eins(0,4,0,.610,1.276,.0014,{hell:.7,z:.04});boegen([[.05,.33],[.55,.31]],0,4,5,.648,1.300,.021,{v:.13,n:260,hell:.95,z:.02});
 eins(0,5,0,.690,1.326,.0034,{hell:1.2,z:-.05});boegen([[.08,.12],[.41,.12],[.74,.12]],0,5,4,.722,1.346,.014,{v:.34,hell:1.15,n:300,z:-.05});eins(0,5,1,.768,1.376,.015,{n:200,v:-.07,hell:.8,z:-.05});
 /* mit der Kugel kommen Reifen, die sie weit umfassen */
 eins(1,0,0,.800,1.394,.0026,{hell:1.15,rk:.74,kipp:1.32,ax:.35});r(1,0,1,.820,1.406,.011,{n:140,v:.25,hell:.85,rk:.765,kipp:1.32,ax:.35});eins(1,1,0,.850,1.424,.0024,{rk:.80,kipp:1.12,ax:2.5});r(1,1,2,.868,1.436,.005,{n:84,voll:.55,v:-.3,hell:.9,rk:.82,kipp:1.12,ax:2.5});
 boegen([[.03,.17],[.28,.17],[.53,.17],[.78,.17]],1,2,4,.900,1.456,.012,{v:.12,n:340,hell:1.05,rk:.87,kipp:1.22,ax:1.45});
 /* Funken, die auf ihren Bahnen laufen und einen Schweif ziehen */
 for(const[g,s,r1,r2,rk,v]of[[0,1,.292,1.062,.62,1.9],[0,3,.436,1.156,.70,-1.3],[0,4,.518,1.216,.66,1.1],[1,1,.800,1.394,.74,-.8],[1,1,.850,1.424,.80,.9]])eins(g,s,7,r1,r2,.0034,{v,l:.13,hell:1.7,rk});
 return L})();
/* Von zu Hause in die Welt: Breite und Länge, je Anschlag drei, beim letzten vier. */
const AUFTAKTZIELE=[[51,10],[40.7,-74],[-22.9,-43.2],[14.7,-17.4],[25.2,55.3],[-33.9,18.4],[-1.3,36.8],[35.7,139.7],[1.35,103.8],[28.6,77.2],[34,-118.2]],auftaktRichtung=([b,l])=>HOLOBAU.aufKugel(l,b);
/* Stufen des Bildes: 0 voll; 1 weniger Punkte und kein großer Schimmer; 2 und 3 je halbe Auflösung und halbe Punktzahl; 4 nur noch auftaktSchlicht.
   Ohne Grafikchip geht es gleich bei 2 los, und die gefundene Stufe gilt auch fürs nächste Öffnen. */
let auftaktStufe=2;
/* Wo die Felder der Seite stehen und was darin zu sehen ist (Chat 0, Kalender 1, Heute 2, Uhr 3, Mitteilungen 4, Rechner oder die nächsten Tage 5), dazu die runden Knöpfe darunter. Alles in Bildschirmpunkten, x und y sind die Mitte. */
function auftaktPlaetze(){const W=innerWidth,H=innerHeight,L=[],platz=r=>({x:r.left+r.width/2,y:r.top+r.height/2,b:r.width,h:r.height});[['uhr',3],['heute',2],['kalender',1],['chat',0],['meldungen',4],['tage',5],['rechner',5]].forEach(([k,art])=>{const e=document.querySelector('.sk-'+k),r=e?.getBoundingClientRect();if(!r||r.width<60||r.height<40||r.bottom<20||r.top>H-20||getComputedStyle(e).display==='none')return;L.push({art,...platz(r),rund:parseFloat(getComputedStyle(e).borderTopLeftRadius)||22})});
 L.knoepfe=[...document.querySelectorAll('#leiste .knopf>span')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>20&&r.bottom>0&&r.top<H).slice(0,9-L.length).map(r=>({...platz(r),rund:Math.min(r.width,r.height)/2}));return Object.assign(L,{W,H})}
function auftaktMaler(leinwand,ort){const Z=i=>AUFTAKTSCHLAG[i].toFixed(3);let g=null;try{g=leinwand.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'high-performance'})}catch{}if(!g||!g.getExtension('EXT_color_buffer_float')&&!g.getExtension('EXT_color_buffer_half_float'))return null;
 /* R: Ziel in Bildpunkten, Bildpunkte je Bildschirmpunkt, Größe der Punkte. C: Mitte und Maß in Bildpunkten. T: Zeit, Lautstärke. */
 const ST=auftaktNetz(),{WECHSEL,INNEN}=ST,KOPF=`#version 300 es
precision highp float;precision highp int;uniform vec4 R,C,T;uniform highp sampler2D H;
/* schwer und weich: zieht an, holt auf, kommt zur Ruhe */
float zieh(float x,float a){x=max(x,0.)*a;return 1.-(1.+x)*exp(-x);}
`,BLICK=`vec2 dr(vec2 p,float w){float c=cos(w),e=sin(w);return vec2(c*p.x-e*p.y,e*p.x+c*p.y);}
uniform vec4 K,B,L;
/* aus dem Raum vor die Kamera, die um die Mitte kreist; der Abstand steht in -z */
vec3 blick(vec3 p){vec3 v=p;v.xz=dr(v.xz,B.x);v.yz=dr(v.yz,B.y);v.xy=dr(v.xy,B.z);return v-K.xyz;}
vec4 bild(vec3 v){float d=max(-v.z,.05);vec2 o=C.xy+v.xy*vec2(1.,-1.)*C.z*6./d;return vec4((o/R.xy*vec2(2.,-2.)+vec2(-1.,1.))*d,0.,d);}
`,VOLL=`#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`,
 SCHWARMV=KOPF+BLICK+ST.TEILV+`in vec4 a,b,c,d,e;out vec4 f;flat out float weit;uniform vec4 P,N;uniform highp sampler2D Z;`+ST.NETZV+`
float laut(float t){return textureLod(H,vec2(t/${AUFTAKTLANG}.,.5),0.).r;}
/* der Reaktor: jeder Punkt kreist auf seiner Bahn, a = Halbmesser, Winkel, Höhe. Er kommt von weit draußen und schraubt sich an seinen Platz. */
vec3 reaktor(float t,float auf){float v=fract(sin(floor(a.x*17.)*12.9898)*43758.5453)-.5,w=a.y+t*(.25*sign(v)+v*.9)/(.35+a.x)+(1.-auf)*(4.5-a.x);vec3 p=vec3(cos(w)*a.x,sin(w)*a.x,a.z+(1.-auf)*.5);p.xy*=mix(.12,1.,auf);p.yz=dr(p.yz,L.x);float fern=1.-smoothstep(0.,.95,auf);vec3 z=fract(vec3(a.y*5.37+a.w*17.31,a.y*11.9+a.x*7.7,a.w*41.3+a.x*3.1))-.5;z.xz=dr(z.xz,fern*1.6);return p+normalize(z+.0001)*vec3(1.25,.72,1.)*fern*(.9+2.2*a.w);}
/* die Kugel: Schalen aus Lichtplatten, jede dreht sich um ihre eigene Achse. b = Länge, Höhe, Halbmesser. */
vec3 kugel(float t){float s=b.z,w=b.x+t*(s>1.6?.12:s>1.3?.55:s>.95?-.85:1.3),q=sqrt(max(1.-b.y*b.y,0.));vec3 p=vec3(cos(w)*q,b.y,sin(w)*q)*s;p.xy=dr(p.xy,s>1.6?.2:s>1.3?.38:s>.95?-.62:1.05);p.yz=dr(p.yz,.24);return p;}
/* die Erde, von Deutschland aus gesehen. N: Halbmesser, Stärke, Drehung */
vec3 welt(vec3 p){p.xz=vec2(p.x*cos(N.z)+p.z*sin(N.z),p.z*cos(N.z)-p.x*sin(N.z));p.yz=dr(p.yz,.52);return p*N.x;}
const vec3 ZIEL[11]=vec3[11](${AUFTAKTZIELE.map(o=>`vec3(${auftaktRichtung(o).map(v=>v.toFixed(4))})`).join()});
void main(){float t=T.x,z1=a.w,z2=b.w;gl_PointSize=1.;gl_Position=vec4(3.,3.,0.,1.);f=vec4(0.);weit=0.;
 /* der erste Punkt, aus dem alles wird: ein heller Kern und zwei weiche Höfe */
 float keim=1.-zieh(t-${Z(0)},5.4);if(gl_VertexID<3&&keim>.02){float i=float(gl_VertexID),at=B.w,s=(i<.5?.075:i<1.5?.34:1.5)*C.z*(1.+.10*at)*(1.+2.2*max(1.-keim,0.)+.5*T.y);gl_Position=vec4(C.x/R.x*2.-1.,1.-C.y/R.y*2.,0.,1.);gl_PointSize=max(s,3.);f=vec4(i<.5?vec3(.96,.99,1.):i<1.5?vec3(.50,.82,1.):vec3(.16,.44,.95),(i<.5?1.:i<1.5?.40:.13)*(.80+.20*at+.9*T.y)*keim);return;}
 if(t<${Z(0)})return;
 /* weniger Punkte leuchten dafür heller, in derselben Farbe */
 float mehrer=1.+1.5*(R.w-1.),hell=1.,gr=1.,i=0.;vec2 o=C.xy;vec3 w=vec3(.44,.80,1.);
 const float AB=${ST.AB.toFixed(3)},AN=${(WECHSEL+ST.NACH).toFixed(3)},INNEN=${INNEN.toFixed(3)};bool erde=t<AN;float i1=0.,g1=0.;vec2 o1=vec2(0.);vec3 w1=vec3(0.);
 if(erde){
 float auf=zieh(t-${Z(0)}-.72*a.x-.12*z2,6.5),hebt=zieh(t-${Z(1)}-.16*z1-.05*b.z,5.2);vec3 p=vec3(0.);
 if(hebt<.999){p=reaktor(t-${Z(0)},auf);float in_=exp(-a.x*a.x*7.),e=laut(t-a.x*.10);hell=smoothstep(0.,.12,auf)*((.10+.42*z1*z1+1.05*in_*(.3+T.y))*(.55+.75*e)*mix(.16,1.,auf*auf)+.30*(1.-auf)*z1*z1);}
 if(hebt>0.){vec3 q=kugel(t-${Z(1)});float band=laut(t-.06-abs(q.y)*.22),vorn=smoothstep(-1.5,1.5,q.z);p=mix(p,q,hebt);p+=normalize(p+vec3(.001,.002,.003))*sin(3.14159*hebt)*(.35+1.1*z1*z1);
  hell=mix(hell,b.z>1.6?.05+.3*z1*z1*z1:b.z<.5?(.25+1.1*band)*(.3+z1):(.10+.62*band*band+.10*sin(b.x*6.-t*5.+b.y*4.))*(.45+1.1*z1*z1)*mix(.42,1.25,vorn),hebt);}
 /* aus der Kugel wird die Erde: Küsten, Land und Gradnetz; ein kleiner Teil der Punkte läuft als Lichtbogen von zu Hause hinaus */
 float erd=zieh(t-${Z(2)}-.13*z2-.05*(1.-b.y),6.2);if(erd>0.){vec3 q;float h;if(d.w<.5){q=p*1.12;h=.05+.22*z1*z1*z1;}
  else if(d.w<2.5){q=welt(d.xyz);float s=smoothstep(-.35,.75,q.z/N.x);h=(d.w-1.)*(.62+.55*z1)*mix(.10,1.,s)*(.80+.35*T.y);}
  else{int j=int(d.y+.5);vec3 u=ZIEL[0],w=ZIEL[j+1];float om=acos(clamp(dot(u,w),-1.,1.)),los=t-(j<3?${Z(3)}:j<6?${Z(4)}:${Z(5)})-.05*float(j%3),g=1.-pow(1.-clamp(los/.62,0.,1.),3.);u=(sin((1.-d.x)*om)*u+sin(d.x*om)*w)/sin(om);q=welt(u)*(1.+.30*om*d.x*(1.-d.x)*2.+.004*z2);float s=smoothstep(-.5,.3,q.z/N.x);
   h=step(d.x,g)*step(0.,los)*(.42+1.5*exp(-(g-d.x)*14.)*step(g,.999)+.9*pow(fract(d.x*1.3-t*.75+d.y*.37),14.))*mix(.12,1.,s);}
  p=mix(p,q,erd);p+=normalize(p+vec3(.003,.001,.002))*sin(3.14159*erd)*(.10+.55*z1*z1);hell=mix(hell,h,erd);}
 /* Kamera */
 vec3 v=blick(p);float tief=-v.z;if(tief<.10&&t<AB)return;tief=max(tief,.10);float m=C.z*6./tief;o=C.xy+v.xy*vec2(1.,-1.)*m;
 float kl=m*.0125*(.62+1.05*z1*z1*z1)*R.w*(1.-.28*hebt),un=abs(1./tief-1./K.w)*C.z*mix(.40,.30,hebt),g=sqrt(kl*kl+un*un),mi=1.35*R.z;gr=clamp(g,mi,46.*R.z);
 i=hell*mehrer*min(1.,kl*kl/(gr*gr)*2.2/mix(1.,R.w,smoothstep(3.,12.,un/R.z)))*smoothstep(.10,.55,tief)*exp(-max(tief-7.,0.)*.13);
 w=mix(vec3(.09,.31,.84),vec3(.44,.80,1.),smoothstep(.03,.45,hell));w=mix(w,vec3(.93,.98,1.),smoothstep(.55,1.5,hell));if(z2>.988)w=vec3(1.,.74,.44);
 weit=smoothstep(3.,11.,un/R.z);
 o1=clamp(o,-.6*R.xy,1.6*R.xy);g1=min(gr,20.*R.z);i1=i;w1=w;weit*=1.-smoothstep(AB,AB+.2,t);}
 if(t>AB){/* drei Zufallszahlen je Punkt, dann sein Platz: erst in einem Bauteil, dann im Geflecht */
 vec3 h=fract(vec3(a.y*5.37+z1*17.31,b.x*3.17+z2*23.7+z1*5.1,a.y*11.9+z2*41.3+z1*7.7)),v=vec3(0.);float glueht=0.;
 if(t<INNEN+.04){vec4 q=werk(z1);v=blickN(q.xyz);hell=q.w;if(e.w<100.)glueht=clamp((TB[int(e.w)].w-1.2)*.9,0.,.92);}
 if(t>INNEN-.46){vec4 q=netz(z1);vec3 n=blickN(q.xyz),l=n-v;float e=clamp((t-INNEN+.42-z1*.08-z2*.06)/.40,0.,1.);e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e);v=v+l*e+vec3(-l.y,l.x,0.)*bo*.14;hell=mix(hell,q.w,e)+bo*.10*z1;glueht*=1.-e;}
 float tief=-v.z;if(tief<.12&&t<${Z(12)})return;tief=max(tief,.12);float m=C.z*6./tief;o=C.xy+v.xy*vec2(1.,-1.)*m;
 float kl=m*.0125*(.62+1.05*z1*z1*z1)*R.w,un=abs(1./tief-1./KN.w)*C.z*mix(.13,.24,step(INNEN,t)),g=sqrt(kl*kl+un*un);gr=clamp(g,1.35*R.z,40.*R.z);
 i=hell*mehrer*min(1.,kl*kl/(gr*gr)*2.2/mix(1.,R.w,smoothstep(3.,12.,un/R.z)))*smoothstep(.12,.7,tief);
 w=mix(vec3(.09,.31,.84),vec3(.44,.80,1.),smoothstep(.03,.45,hell));w=mix(w,vec3(.93,.98,1.),smoothstep(.55,1.5,hell));if(z2>.988)w=vec3(1.,.74,.44);/* frisch eingerastet glüht ein Teil kurz nach */w=mix(w,vec3(1.,.60,.20),glueht);i*=1.-.45*glueht;weit=smoothstep(3.,11.,un/R.z);
 if(erde){/* jeder Punkt der Erde fliegt in eines der Teile; er kommt an, wenn die Gitarre anschlägt */float e=clamp((t-AB-z1*.10-z2*.06)/(AN-AB-.16),0.,1.);e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e);o=clamp(o,-.6*R.xy,1.6*R.xy);vec2 l=o-o1;o=o1+l*e+vec2(-l.y,l.x)*bo*(.12+.10*(z2-.5));gr=mix(g1,gr,e);i=mix(i1*(1.-.75*smoothstep(AB+.16,AN-.16,t)),i,e)*(1.-.45*bo);w=mix(w1,w,e);}
 int n=int(P.z);
 if(gl_VertexID>=n&&FZ.x>.5&&c.w<256.&&h.y<FZ.y){/* er zeichnet den Rand eines Felds; oben links geht es los, unten rechts schließt er sich mit dem Schlag */
  int j=min(int(h.x*FZ.x),int(FZ.x)-1);float u=h.z,T1=FT[j].x,e=clamp((t-T1+.26*abs(2.*u-1.)+.50)/.48,0.,1.);if(e>0.){e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e),x=max(t-T1,0.);
  o=clamp(o,-.15*R.xy,1.15*R.xy);vec2 l=(rand(FR[j],FT[j].y,u)+(vec2(z1,z2)-.5)*.9)*R.z-o;o+=l*e+vec2(-l.y,l.x)*bo*(.10+.22*(z2-.5));
  float s=(.16+.50*z1*z1)*(.55+2.3*exp(-x*4.2)+1.5*pow(fract(u*2.-t*.24+float(j)*.37),14.));gr=mix(gr,(1.5+1.2*z1*z1*z1)*R.z,e);i=mix(i,s,e*e)+bo*.20*z1;w=mix(w,mix(vec3(.34,.70,1.),vec3(.93,.98,1.),smoothstep(.3,1.1,s)),e);weit*=1.-e;}}
 else{/* oder er fliegt auf den Platz, den er im Kern der Seite hat; die überzähligen vergehen auf dem Weg dorthin */
  const float KZ[5]=float[5](${[15,16,17,18,19].map(Z).join()});float ab=t-KZ[int(h.z*4.999)]+.42-z1*.08;if(ab>0.){int j=gl_VertexID%n;vec4 z=texelFetch(Z,ivec2(j%128,j/128),0);float e=clamp(ab/.46,0.,1.);e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e);o=clamp(o,-.15*R.xy,1.15*R.xy);vec2 l=(FZ.zw+(z.xy-FZ.zw)*P.w)*R.z-o;o+=l*e+vec2(-l.y,l.x)*bo*(.22+.25*(z2-.5));
  float fa=floor(z.z),he=fract(z.z)/.98,mehr=gl_VertexID<n?1.:1.-smoothstep(.55,1.,e);w=mix(w,fa>1.5?vec3(1.,.70,.36):fa>.5?vec3(.82,.95,1.):mix(vec3(.16,.44,1.),vec3(.34,.77,1.),fract(z1*7.7+z2)),e*e);gr=mix(gr,z.w*R.z,e);i=mix(i+bo*.25*z1,he*P.x,e*e)*P.y*mehr;weit*=1.-e;}}}
 gl_Position=vec4(o/R.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);gl_PointSize=gr;f=vec4(w,i);}`,
 SCHWARMF=`#version 300 es
precision highp float;in vec4 f;flat in float weit;out vec4 o;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;float a=min(mix(exp(-r*4.2)*(1.-r*r),(1.-smoothstep(.55,1.,r))*(.62+.38*r),weit)*f.a,1.);o=vec4(f.rgb*a,a);}`,
 /* ein Stück Ring als Band; der Schattierer rechnet darin mit dem wahren Kreis, deshalb ist jede Kante rund und scharf. L: Kippung des Reaktors, Abstand, aus dem eine Linie ihre Breite hat. */
 RINGV=KOPF+BLICK+ST.TEILV+`in vec2 p;in vec4 a,b,c,d;out vec2 q;flat out vec4 A,I,D;flat out float HE;out float tief;out vec3 raum;const float E=2.18;void main(){float rand=1.8*max(1.,(d.z>1.5&&d.z<9.?6.:L.y)/6.)/(C.z*E)+a.x*.0016,ganz=step(6.283,a.w),e=(1.-ganz)*rand/a.x,w=a.z-e+p.x*(a.w+2.*e);q=vec2(cos(w),sin(w))*(a.x+p.y*(a.y+rand));
vec3 v=vec3(q,b.x),n=vec3(cos(b.y),sin(b.y),0.);float s=sin(b.z),k=cos(b.z);v=v*k+cross(n,v)*s+n*dot(n,v)*(1.-k);if(abs(d.w)<1.5)v.yz=dr(v.yz,L.x);/* 10 und mehr: gehört zu diesem Bauteil und bewegt sich mit ihm. 2: steht immer gleich groß vor der Kamera, wie auf einer Scheibe */if(d.z>9.5){v=blick(teilOrt(vec3(q,b.x)*E,int(d.z-9.5)));tief=clamp((L.y+v.z)*.34,-.7,1.);}else if(d.z>1.5){v=v*E-vec3(0.,0.,6.);tief=0.;}else{v=blick(v*E+vec3(d.z>.5?K.xy:vec2(0.),0.));tief=clamp((L.y+v.z)*.5,-1.2,1.2);}raum=v;A=a;I=c;D=d;HE=b.w;gl_Position=bild(v);if(v.z>-.3)gl_Position=vec4(9.,9.,0.,1.);}`,
 RINGF=KOPF+`uniform vec4 G,N,K;in vec3 raum;in vec2 q;flat in vec4 A,I,D;flat in float HE;in float tief;out vec4 f;
float hash(float n){return fract(sin(n)*43758.5453);}
/* Deckung einer Kante; Linien, die schmaler sind als ein Bildpunkt, werden blasser statt breiter */
float kante(float x,float w,float p){float u=max(w,.5*p);return clamp((u-abs(x))/p+.5,0.,1.)*min(1.,w/(.5*p)*.75+.25*G.x);}
void main(){float r=length(q),w=atan(q.y,q.x)-A.z;w=mod(w+.02,6.2831853)-.02;vec2 h=q/r,t=vec2(-h.y,h.x),dx=dFdx(q),dy=dFdy(q);float p=max(1e-5,length(vec2(dot(dx,h),dot(dy,h)))),pa=max(1e-5,length(vec2(dot(dx,t),dot(dy,t)))),d=r-A.x,s=w*A.x,l=A.w*A.x,ganz=step(6.283,A.w);
float enden=mix(clamp(s/pa+.5,0.,1.)*clamp((l-s)/pa+.5,0.,1.),1.,ganz),b=A.y,i=0.;int art=int(I.x+.5);float n=I.y,zell=w*n/6.2831853,breit=6.2831853*A.x/max(n,1.);
if(art==0)i=kante(d,b,p);
else if(art==1){float k=floor(zell+.5),x=(zell-k)*breit,z=mod(k+2400.,10.)<.5?1.:mod(k+2400.,5.)<.5?.74:.42,lang=b*z;i=kante(x,min(.0011+.0008*step(.9,z),breit*.25),pa)*clamp((lang-abs(d+b-lang))/p+.5,0.,1.)*(.55+.45*z);if(breit<pa*2.6)i=mix(.22*step(abs(d+b*.4),b*.5),i,smoothstep(1.4,2.6,breit/pa));}
else if(art==2){float k=floor(zell),x=(zell-k-.5)*breit,z=hash(k*1.7+I.w);i=kante(d,b,p)*clamp((breit*I.z*.5-abs(x))/pa+.5,0.,1.)*step(.16,z)*(.5+.6*hash(k+I.w*3.));}
else if(art==3){float k=floor(zell+.5),x=(zell-k)*breit;float m=length(vec2(x,d));i=clamp((b-m)/max(p,pa)+.5,0.,1.)*(mod(k+2400.,8.)<.5?1.25:.6);}
else if(art==4){float drin=clamp((b-abs(d))/p+.5,0.,1.),lin=max(.0013,.5*p),ra=max(kante(abs(d)-b+lin,lin,p),0.),en=(1.-ganz)*max(kante(s-lin,lin,pa),kante(l-s-lin,lin,pa));float x=abs(fract(zell)-.5)*breit,ras=n>0.?(1.-smoothstep(.12*breit,.12*breit+pa,.5*breit-x))*smoothstep(1.6,3.,breit/pa):0.;
 float u=s/max(l,1e-4),lauf=.5+.5*sin(u*6.2831853*1.5-T.x*1.1+I.w);i=drin*(.07+.13*lauf+.30*ras*step(d,b*.1))+max(ra,en*drin)*(.62+.3*lauf);}
else if(art==5){float y=(d/b*.5+.5)*3.,k=floor(clamp(y,0.,2.99)),x=w*n/6.2831853*(1.+k*.31),j=floor(x),z=hash(j*.73+k*17.+I.w),da=step(.42,z),neb=step(.42,hash((j+1.)*.73+k*17.+I.w)),fr=fract(x),bb=6.2831853*A.x/(n*(1.+k*.31));da*=mix(clamp((.86-fr)*bb/pa+.5,0.,1.),1.,neb*step(.7,hash(j+I.w)));
 float puls=.45+.55*step(.72,hash(floor(j*.25)+k*9.+floor(T.x*2.6+hash(j*.31+k)*5.)));i=da*clamp((.30-abs(fract(y)-.5))*b*.6667/p+.5,0.,1.)*step(abs(d),b)*(.45+.9*z)*puls;}
else if(art==7){float u=clamp(s/l,0.,1.);if(D.w<0.)u=1.-u;i=kante(d,b*(.35+.65*u),p)*u*u*(1.+2.2*smoothstep(.93,1.,u));}
/* wo der Bogen gerade wächst, läuft ein heller Kopf voran */
float bl=D.x>1.?.16:D.x;i+=D.y*exp(-abs(l-s)/(.05+.04*A.x))*kante(d,b,p)*(art>3?.55:1.5);i*=enden*HE;
i*=clamp(1.+tief*.62,.26,1.7);/* was hinter der Erde liegt, scheint nur schwach durch */if(N.y>0.){vec3 w=normalize(raum);float m=dot(-K.xyz,w),h=sqrt(max(dot(K.xyz,K.xyz)-m*m,0.));i*=1.-.86*N.y*(1.-smoothstep(N.x*.985,N.x*1.01,h))*step(m,length(raum));}/* dieselben Blautöne wie die Punkte */
vec3 k=mix(vec3(.09,.31,.84),vec3(.44,.80,1.),clamp(i*1.05+bl*.4,0.,1.))*i*1.15+vec3(.93,.98,1.)*(max(i-.66,0.)*.60+bl*i*.85);/* über 1: frisch eingerastet, es glüht nach */k=mix(k,vec3(1.,.58,.19)*min(i,1.)*.95,clamp(D.x-1.,0.,1.));
if(G.x>.5)k=1.-exp(-k*1.25);else k=k*.50/(1.+.55*max(k.r,max(k.g,k.b)));f=vec4(k,min(1.,max(k.r,max(k.g,k.b))));}`,
 /* die Felder der Seite als Glas im Raum. a: Ort und Drehung, b: Breite, Höhe, wie weit offen, Helligkeit, c: ihr Platz auf dem Bildschirm, d: Inhalt, Landung, Saat, Eckradius; Landung über 1: Es entsteht gleich auf seinem Platz und behält seinen Inhalt */
 FELDV=KOPF+BLICK+`in vec2 p;in vec4 a,b,c,d;out vec2 q;flat out vec4 G,O;void main(){float la=min(d.y,1.);vec2 u=p-.5,s=mix(b.xy,c.zw/C.z,la);q=u*s;vec3 v=vec3(u.x*b.x,u.y*b.y*b.z,0.);v.xz=dr(v.xz,a.w);v=blick(v+a.xyz);vec4 k=bild(v);vec2 z=(c.xy+vec2(u.x,-u.y)*c.zw)/R.xy*vec2(2.,-2.)+vec2(-1.,1.);float w=mix(k.w,1.,la);gl_Position=vec4(mix(k.xy/k.w,z,la)*w,0.,w);q.y*=mix(b.z,1.,la);G=vec4(s*vec2(1.,mix(b.z,1.,la)),b.zw);O=d;}`,
 FELDF=KOPF+`in vec2 q;flat in vec4 G,O;out vec4 f;
float laut(float t){return textureLod(H,vec2(t/${AUFTAKTLANG}.,.5),0.).r;}
float hash(float n){return fract(sin(n)*43758.5453);}
float kasten(vec2 p,vec2 h,float r){vec2 e=abs(p)-h+r;return length(max(e,0.))+min(max(e.x,e.y),0.)-r;}
void main(){float px=length(fwidth(q))*.7071;vec2 h=G.xy*.5;float ra=min(O.w,min(h.x,h.y)),d=kasten(q,h,ra),da=clamp(.5-d/px,0.,1.);if(da<=0.)discard;
vec2 o=vec2(q.x+h.x,h.y-q.y)/G.x;/* von oben links, die Breite ist 1 */float hoch=G.y/G.x,pu=px/G.x,i=0.,t=T.x;int art=int(O.x+.5);
#define BALKEN(x,y,b,hh) clamp(.5-kasten(o-vec2((x)+(b)*.5,y),vec2((b)*.5,hh),hh)/pu,0.,1.)
if(art==0){for(int k=0;k<4;k++){float z=hash(float(k)+O.z),y=.16+.17*float(k),b=.28+.34*z;if(y<hoch-.24)i+=BALKEN(k%2==0?.92-b:.08,y,b,.045)*(k%2==0?.34:.20);}i+=BALKEN(.07,hoch-.11,.86,.052)*.26;}
else if(art==1){vec2 g=(o-vec2(.12,.22))/vec2(.127,.127),k=floor(g+.5);if(k.x>=0.&&k.x<7.&&k.y>=0.&&k.y<5.){float n=k.x+k.y*7.,m=length((g-k)*.127),an=step(abs(n-24.),.5);i+=clamp((mix(.013,.040,an)-m)/pu+.5,0.,1.)*mix(.30+.45*step(.8,hash(n+O.z))*laut(t-n*.012),1.1,an);}i+=BALKEN(.08,.09,.34,.018)*.45;}
else if(art==2){for(int k=0;k<4;k++){float y=.17+.135*float(k),z=hash(float(k)*3.+O.z);float m=abs(length(o-vec2(.115,y))-.028)-.004;i+=clamp(.5-m/pu,0.,1.)*.8;i+=BALKEN(.19,y,.26+.36*z,.017)*.42;}}
else if(art==3){float e=laut(t);i+=BALKEN(.08,.17,.20,.085)*(.42+.3*e)+BALKEN(.34,.17,.20,.085)*(.42+.3*e)+BALKEN(.08,.30,.40,.018)*.4;float m=abs(length(o-vec2(.115,hoch-.10))-.030)-.004;i+=clamp(.5-m/pu,0.,1.)*.8+BALKEN(.19,hoch-.10,.34,.018)*.4;}
else if(art==5){for(int k=0;k<3;k++){float x=.20+.30*float(k),m=abs(length(o-vec2(x,hoch*.56))-.085)-.007;i+=clamp(.5-m/pu,0.,1.)*(.4+.5*laut(t-float(k)*.09));}i+=BALKEN(.08,.085,.30,.018)*.45;}
else{for(int k=0;k<3;k++){float y=.18+.19*float(k),z=hash(float(k)*5.+O.z);i+=BALKEN(.08,y,.20+.12*z,.014)*.75;i+=BALKEN(.08,y+.062,.46+.32*z,.017)*.36;}}
/* ein Lichtstreif läuft beim Aufklappen einmal hinunter */
bool da0=O.y>1.;float zug=exp(-pow((o.y/hoch-(da0?G.z*1.1:O.y*1.3+max(0.,(1.-abs(2.*G.z-1.)))))*9.,2.))*sin(3.14159*G.z);if(da0)da*=smoothstep(0.,.10,G.z*1.15-o.y/hoch);
 float inn=da0?1.:1.-O.y,gl=.052+.022*(1.-o.y/hoch);/* wie die Felder der Seite: Nachtblau, fast schwarz */vec3 k=vec3(.34,.60,1.)*gl*mix(1.,.85,min(O.y,1.))+(vec3(.44,.80,1.)*i*1.15+vec3(.93,.98,1.)*max(i-.7,0.)*.8)*inn*inn+vec3(.44,.80,1.)*zug*.6;k+=vec3(.30,.62,1.)*exp(d*22.)*.10*inn;
f=vec4(k*G.w,.42*G.w)*da;}`,
 /* weicher Schimmer: verkleinern und wieder aufziehen */
 KLEINF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 f;void main(){vec2 u=gl_FragCoord.xy/R.xy,o=.5/R.xy;vec4 k=texture(S,u)*4.;for(int i=0;i<4;i++)k+=texture(S,u+o*(4.*vec2(i&1,i>>1)-2.));f=k/8.;}`,
 GROSSF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 f;void main(){vec2 u=gl_FragCoord.xy/R.xy,o=1.1*R.zw;vec4 k=texture(S,u)*4.;k+=(texture(S,u+vec2(o.x,0.))+texture(S,u-vec2(o.x,0.))+texture(S,u+vec2(0.,o.y))+texture(S,u-vec2(0.,o.y)))*2.;k+=texture(S,u+o)+texture(S,u-o)+texture(S,u+vec2(o.x,-o.y))+texture(S,u+vec2(-o.x,o.y));f=k/16.;}`,
 /* der Grund: Schwarz mit einem Hauch Blau, darauf der Schimmer aller Punkte */
 GRUNDF=KOPF+`uniform sampler2D S;uniform vec4 E,Q,N;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/R.xy,m=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y);vec3 k=texture(S,u).rgb*.85+vec3(.004,.011,.024)*exp(-dot(m,m)*7.);
 /* der Projektor wie auf der Seite: heller Fleck am Boden, darüber ein Hauch Licht. E: Kern, Boden, Streif, Größe. Q: Ort und Maß des Projektors. */
 vec2 b=(gl_FragCoord.xy-Q.xy)/Q.z,c=vec2(gl_FragCoord.x-C.x,gl_FragCoord.y-R.y+C.y)/C.z;if(E.y>0.){float y=max(b.y,0.),w=.95+.5*y;k+=E.y*(vec3(.10,.27,.72)*exp(-b.x*b.x/(w*w))*exp(-y*2.1)*smoothstep(-.05,.12,b.y)*.13+vec3(.62,.86,1.)*exp(-b.x*b.x*7.-b.y*b.y*1500.)*.95+vec3(.10,.30,.80)*exp(-b.x*b.x*1.1-b.y*b.y*26.)*.28);}
 /* das Licht im Kern */
 float l=length(c)/E.w;k+=E.x*(vec3(.93,.98,1.)*exp(-l*l*26.)*1.5+vec3(.44,.80,1.)*exp(-l*4.6)*.55+vec3(.10,.31,.84)*exp(-l*1.5)*.22)+E.z*vec3(.30,.62,1.)*(exp(-abs(c.y)*34.)*.40+exp(-abs(c.y)*7.)*.05)*exp(-abs(c.x)*.55);
 /* die Lufthülle der Erde, oben links am hellsten */
 if(N.y>0.){float r=N.w,x=l*E.w,s=.55+.45*dot(c/max(x,1e-3),vec2(-.55,.83));k+=N.y*(x<r?vec3(.010,.034,.085)+vec3(.12,.36,.88)*exp((x-r)*7.)*.42*s:vec3(.12,.36,.88)*(exp((r-x)*9.)*.40+exp((r-x)*2.6)*.09)*s);}
 k=1.-exp(-k);k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;o=vec4(max(k,0.),1.);}`;
 const HABE=[],hab=(art,o)=>{HABE.push([art,o]);return o},loese=()=>{for(const[art,o]of HABE)g['delete'+art](o);g.getExtension('WEBGL_lose_context')?.loseContext()};
 /* erst alle Schattierer übersetzen lassen, dann fragen, ob es ging: So arbeitet die Karte an allen zugleich */
 const bau=(v,q)=>{const p=hab('Program',g.createProgram()),l=[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,q]].map(([a,t])=>{const s=hab('Shader',g.createShader(a));g.shaderSource(s,t);g.compileShader(s);g.attachShader(p,s);return s});for(const[n,i]of[['p',0],['a',v===SCHWARMV?0:1],['b',v===SCHWARMV?1:2],['c',v===SCHWARMV?2:3],['d',v===SCHWARMV?3:4],...(v===SCHWARMV?[['e',4]]:[])])g.bindAttribLocation(p,i,n);g.linkProgram(p);return{p,l,u:{}}},
  fertig=({p,l,u})=>{if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error('Auftakt: '+l.map(s=>g.getShaderInfoLog(s)).join(' ')+g.getProgramInfoLog(p));for(let i=g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i--;){const n=g.getActiveUniform(p,i).name;u[n.replace('[0]','')]=g.getUniformLocation(p,n)}g.useProgram(p);['S','H','Z'].forEach((n,i)=>u[n]&&g.uniform1i(u[n],i))};
 const schwarm=bau(SCHWARMV,SCHWARMF),ringe=bau(RINGV,RINGF),feldP=bau(FELDV,FELDF),klein=bau(VOLL,KLEINF),gross=bau(VOLL,GROSSF),grund=bau(VOLL,GRUNDF),licht=bau(VOLL,KOPF+ST.LICHTF),maske=bau(VOLL,KOPF+ST.MASKEF);
 try{[schwarm,ringe,feldP,klein,gross,grund,licht,maske].forEach(fertig)}catch(e){if(!g.isContextLost())console.error(e);loese();return null}
 /* Die Punkte. Jeder hat seinen Platz im Reaktor, in der Kugel, auf der Erde und im Geflecht. Auch die ersten paar Tausend allein ergeben das ganze Bild. */
 const VIELE=96e3,KARG=14e3,U2=Math.PI*2,kn=Math.min(KERN.n,KERN.RUHE);
 const raum=n=>{const e=HOLOBAU.ERDE(),W=new Float32Array(n*4),A=new Float32Array(n*4),B=new Float32Array(n*4),C=new Float32Array(n*4),zuf=Math.random,glocke=()=>(zuf()+zuf()+zuf()-1.5)*1.15;
  const BAHN=[.327,.358,.637,.702,.754,.807,.951,1.129,1.195,1.282,1.330,1.504,1.574,1.674],loch=(a,b,s)=>{const x=Math.sin(a*12.9898+b*78.233+s*37.7)*43758.5453;return x-Math.floor(x)>.40};
  for(let i=0;i<n;i++){const k=i*4,u=((i*.6180339887)%1),z1=zuf();let r,w=zuf()*U2,h=glocke()*.012;
   if(u<.17){r=.30*Math.sqrt(zuf());h=glocke()*.05}else if(u<.40){r=.43+.17*zuf();w=(Math.floor(zuf()*10)+.12+.76*zuf())/10*U2;h=glocke()*.03}else if(u<.82){r=BAHN[Math.floor(zuf()*BAHN.length)]+glocke()*.006}else{r=.25+1.65*Math.sqrt(zuf());h=glocke()*.12}
   A[k]=r;A[k+1]=w;A[k+2]=h;A[k+3]=z1;
   const v=(i*.7548776662)%1,S=v<.46?[1.45,26,13]:v<.68?[1.12,18,9]:v<.84?[.80,12,6]:null;
   if(S){let a=0,b=0,d=0;do{a=Math.floor(zuf()*S[1]);b=Math.floor(zuf()*S[2])}while(++d<6&&!loch(a,b,S[0]));const gitter=!loch(a,b,S[0])||zuf()<.12,f=gitter?zuf():.08+.84*zuf(),e=gitter?(zuf()<.5?0:zuf()):(Math.floor(zuf()*5)+.5)/5*.86+.07;B[k]=(a+(gitter&&e?0:f))/S[1]*U2;B[k+1]=Math.sin(((b+e)/S[2]-.5)*Math.PI);B[k+2]=S[0]+glocke()*.006}
   else if(v<.92){B[k]=zuf()*U2;B[k+1]=zuf()*2-1;B[k+2]=.34*Math.cbrt(zuf())}else{B[k]=zuf()*U2;B[k+1]=zuf()*2-1;B[k+2]=1.62+2.2*zuf()}B[k+3]=zuf();
   const q=(i*.5698402910)%1;if(q<.06){W[k]=zuf();W[k+1]=i%10;W[k+3]=3}else if(q<.88){let x,y,hell;const u=(q-.06)/.82;if(u<(n<3e4?.62:.34)){/* mit wenigen Punkten zuerst die Küsten */const w=zuf()*e.g;let a=0,z=e.G.length-1;while(a<z){const o=a+z>>1;e.G[o]<w?a=o+1:z=o}const K=e.kante[a],s=zuf();x=K[0]+(K[2]-K[0])*s;y=K[1]+(K[3]-K[1])*s;hell=.80}
     else if(u<.90){let v=0;do{y=Math.asin(2*zuf()-1)*360/U2;x=zuf()*360-180}while(++v<40&&!e.land(x,y));hell=v<40?.30:.05}else{const g=zuf()<.5;y=Math.asin(2*zuf()-1)*360/U2;x=zuf()*360-180;if(g)y=Math.round(y/15)*15;else x=Math.round(x/15)*15;hell=.13}
     W.set([...HOLOBAU.aufKugel(x,y),1+hell],k)}}
  return[A,B,ST.punkte(n,C),W,ST.bauteile(n)]};
 const feld=(n,w,b)=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.enableVertexAttribArray(n);g.vertexAttribPointer(n,w,g.FLOAT,false,0,0)},fuell=(b,d)=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,d,g.STATIC_DRAW)},
  va=hab('VertexArray',g.createVertexArray()),vf=hab('VertexArray',g.createVertexArray()),vr=hab('VertexArray',g.createVertexArray()),vk=hab('VertexArray',g.createVertexArray()),P=[0,1,2,3,4,5,6,7,8,9].map(()=>hab('Buffer',g.createBuffer()));g.bindVertexArray(va);for(let i=0;i<5;i++)feld(i,4,P[i<3?i:5+i]);g.bindVertexArray(vf);feld(0,2,P[3]);fuell(P[3],new Float32Array([-1,-1,1,-1,-1,1,1,1]));
 /* ein Streifen für alle Ringe und einer für alle Felder, dazu je Stück sechzehn Werte */
 const TEILE=72,RINGE=new Float32Array(Math.max(AUFTAKTRINGE.length+44,190)*16),FELDER=new Float32Array(6*16),FR=new Float32Array(36),FT=new Float32Array(36),stueck=(v,streifen,werte,s,w)=>{g.bindVertexArray(v);feld(0,2,streifen);fuell(streifen,s);g.bindBuffer(g.ARRAY_BUFFER,werte);g.bufferData(g.ARRAY_BUFFER,w.byteLength,g.DYNAMIC_DRAW);for(let i=0;i<4;i++){g.enableVertexAttribArray(i+1);g.vertexAttribPointer(i+1,4,g.FLOAT,false,64,i*16);g.vertexAttribDivisor(i+1,1)}};
 stueck(vr,P[4],P[5],new Float32Array(Array.from({length:(TEILE+1)*4},(_,i)=>i%2?(i>>1)%2*2-1:(i>>2)/TEILE)),RINGE);stueck(vk,P[6],P[7],new Float32Array(Array.from({length:18*4},(_,i)=>i%2?(i>>1)%2:(i>>2)/17)),FELDER);
 let geladen=0;const lade=n=>{if(n<=geladen)return;geladen=n;raum(n).forEach((d,i)=>fuell(P[i<3?i:5+i],d))};
 const stoff=(w,h,fein,innen,art,typ,d=null)=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,innen,w,h,0,art,typ,d);for(const[k,v]of[[g.TEXTURE_MIN_FILTER,fein],[g.TEXTURE_MAG_FILTER,fein],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v);return t},
  tuch=(w,h)=>{const t=stoff(w,h,g.LINEAR,g.RGBA16F,g.RGBA,g.HALF_FLOAT),f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);return{t,f,w,h}},frei=s=>{g.deleteTexture(s.t);g.deleteFramebuffer(s.f)},
  auf=s=>{g.bindFramebuffer(g.FRAMEBUFFER,s?s.f:null);g.viewport(0,0,s?s.w:leinwand.width,s?s.h:leinwand.height)},nimm=(i,t)=>{g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,t)},
  mit=(p,v)=>{g.useProgram(p.p);for(const n in v)if(p.u[n])g.uniform4fv(p.u[n],v[n])},flaeche=()=>{g.bindVertexArray(vf);g.drawArrays(g.TRIANGLE_STRIP,0,4)};
 /* die Hüllkurve, einmal für den Schattierer und einmal hier */
 const huelle=Float32Array.from(AUFTAKTHUELLE,z=>parseInt(z,36)/35),geschaetzt=huelle.slice(),kurve=hab('Texture',stoff(256,1,g.LINEAR,g.R8,g.RED,g.UNSIGNED_BYTE)),kurveNeu=()=>{nimm(1,kurve);g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.texImage2D(g.TEXTURE_2D,0,g.R8,256,1,0,g.RED,g.UNSIGNED_BYTE,Uint8Array.from(huelle,v=>v*255))},laut=t=>{let s=0;for(let i=0;i<6;i++)s+=huelle[Math.round(klemm((t-i*.05)/AUFTAKTLANG)*255)]||0;return s/6};
 const z=new Float32Array(128*Math.ceil(kn/128)*4),ziel=hab('Texture',stoff(128,z.length/512,g.NEAREST,g.RGBA32F,g.RGBA,g.FLOAT,z));
 const teil=(t,a,b)=>klemm((t-a)/(b-a)),weich=x=>x*x*(3-2*x),zieh=(x,a)=>{x=Math.max(x,0)*a;return 1-(1+x)*Math.exp(-x)},S=AUFTAKTSCHLAG;
 const M=AUF.mass={bilder:0,zeiten:[],D:0};let W=0,H=0,D=0,fein=1,zahl=0,stufe=0,karg=false,zuvor=0,summe=0,laengst=0,menge=-1,fort=false,STUFEN=[];
 const messe=neu=>{const w=innerWidth,h=innerHeight;if(w===W&&h===H&&!neu)return;W=w;H=h;D=karg?2**(1-stufe):Math.min(devicePixelRatio||1,2)*fein;while(W*H*D*D>5.2e6)D*=.95;M.D=D;leinwand.width=Math.round(W*D);leinwand.height=Math.round(H*D);
  STUFEN.forEach(frei);STUFEN=[];let l=Math.sqrt((karg?2.6e4:2.4e5)/(W*H)),x=Math.round(W*l),y=Math.round(H*l);for(let i=0;i<(karg?3:6)&&Math.min(x,y)>4;i++,x=Math.ceil(x/2),y=Math.ceil(y/2))STUFEN.push(tuch(x,y));};
 const setz=s=>{stufe=M.stufe=s;karg=s>0;zahl=karg?KARG*2**(1-s):VIELE;lade(zahl);messe(true)};
 leinwand.addEventListener('webglcontextlost',e=>{e.preventDefault();fort=true});
 /* Wohin die Kamera mit jedem Akt zieht: x, y, z, Schwenk, Neigung, Rollen */
 const ERDR=1.34,FAHRT=[[0,-.10,6.7,0,0,0],[0,-.12,4.75,.16,.05,.05],[0,.02,6.35,-.20,-.04,-.03],[0,-.02,5.35,.05,.02,-.02]],WANN=[[S[0],2.6],[S[1],3.4],[S[2],3.2]],
  /* in der Pause stürzt sie auf die Erde zu, dorthin, wo L.E.O. zu Hause ist */
  sturz=t=>teil(t,AUFTAKTSOG-.06,WECHSEL),erdBei=t=>weich(teil(t,S[2],S[2]+.62)),erdDreh=t=>-.24-3.1*Math.exp(-Math.max(0,t-S[2])*2.1)+.05*(t-S[2]),
  kamera=t=>{let k=FAHRT[0];WANN.forEach(([s,v],i)=>{if(t>s){const e=zieh(t-s,v);k=k.map((x,j)=>x+(FAHRT[i+1][j]-FAHRT[i][j])*e)}});k=[...k];const u=sturz(t);if(u>0){const p=auftaktRichtung(AUFTAKTZIELE[0]),w=erdDreh(t),e=weich(Math.min(1,u*1.25)),x=p[0]*Math.cos(w)+p[2]*Math.sin(w),z=p[2]*Math.cos(w)-p[0]*Math.sin(w),y=Math.cos(.52)*p[1]-Math.sin(.52)*z;k[0]+=(x*ERDR-k[0])*e;k[1]+=(y*ERDR-k[1])*e;k[2]+=(ERDR+.10-k[2])*u**1.45;for(let i=3;i<6;i++)k[i]*=1-e;k[5]+=.5*u*u}return k};
 const TEILE_=[null,null],aus=x=>1-(1-klemm(x))**4,schlag=(t,s,ab)=>t<s?0:Math.min(1,(t-s)/.03)*Math.exp(-(t-s)*ab),ACHTEL=.27,E=2.18;
 /* Lage und Licht aller Ringe zur Zeit t */
 const ringLage=(t,warte,k)=>{const u=warte?0:sturz(t),erd=weich(klemm((t-S[2]+.04)/.70)),quer=weich(klemm((t-S[1]+.04)/.62));let n=0;
  const setz=(r,b,a,l,z,ax,k,h,art,nn,v,saat,bl,kopf,ri,mit=0)=>{if(h<.004||r<=0||n*16>=RINGE.length)return;RINGE.set([r,b,((a%1)+1)%1*U2,Math.min(l,1)*U2+(l>=1?.001:0),z,ax,k,h,art,nn,v,saat,bl,kopf,mit,ri],n++*16)};
  /* die zwei gepunkteten Ringe des Projektors, wie auf der Seite */
  const pr=warte?.55+.12*Math.sin(t*1.5):teil(t,.02,.5)*(.75+.6*laut(t))*(1-teil(u,0,.3));if(pr>0){const da=warte?1:aus(teil(t,.02,.62));setz(.70,.0050,t*.02,da,-.80,0,-1.43,pr*.9,3,96,0,0,0,da<1?1:0,2);setz(.52,.0042,-t*.03,da,-.80,0,-1.43,pr*.6,3,66,0,0,0,0,-2)}
  if(warte)return n;if(t>=WECHSEL)netzRinge(t,setz,k);if(u>=1)return n;
  let letzter=S[0];for(const s of S)if(t>=s)letzter=s;/* beim Sturz rasen sie nach außen vorbei */const vorbei=1+2.6*u**1.5,rest=(1-teil(u,.18,.58))**2;
  for(const r of AUFTAKTRINGE){const s=S[r.g]+r.s*ACHTEL,x=t-s,vor=r.s?.17:.30;if(x<-vor)continue;const an=x<0?-x/vor:0,e=an*an,blitz=x>=0?Math.exp(-x*(r.s?12:9)):0,platte=r.art===4?.6:1;
   /* im Reaktor flach, in der Kugel jeder für sich, um die Erde als eine Scheibe */
   const scheibe=.72+.36*klemm((r.r1-.15)/.75),bahn=(r.r1+(r.rk-r.r1)*quer)*(1-erd)+scheibe*erd*vorbei;
   /* mit jedem Anschlag rückt jeder Ring um eine Raste weiter */
   let raste=0;for(let i=r.g+1;i<6;i++)raste+=aus((t-S[i]+.01)/.35);const ri=Math.sign(r.v)||1,l=r.l>=1&&x<.34&&r.art!==1&&r.art!==3?Math.max(.02,aus(teil(x,-vor*.6,.30))):r.l*(r.art===7?1:.25+.75*aus(teil(x,-vor*.5,.34)));
   const h=rest*r.hell*(x<0?(1-an)**1.6*.7:1)*((.84-.30*erd)*(.80+.35*laut(t-.05*r.r1))+1.5*blitz*platte+.18*Math.exp(-Math.max(0,t-letzter)*5));
   const axK=r.ax+t*.30,axE=Math.PI+.20,axN=axE+U2*Math.round((axK-axE)/U2),ax=axK+(axN-axK)*erd,kipp=(r.kipp*(1+.10*Math.sin(t*.9+r.ax))*quer)*(1-erd)+1.0*erd;
   setz(bahn,r.b*(1+.5*blitz)*(1-.25*erd),r.a+r.v*.16*t+raste*.045*ri+e*.22*ri+u*u*.5*ri,l,r.z*(1-quer)+e*(r.g<1?.45:0),ax,kipp,h,r.art,r.n,r.voll,r.saat,klemm(blitz*.9*platte),l<r.l*.98||r.l>=1&&l<.98?1:0,ri)}
  /* Wellen auf der Erde: zu Hause mit jedem Anschlag, dann dort, wo die Bögen ankommen */
  if(erd>.2&&u<.9){const w=erdDreh(t),R=ERDR*1.004/E,c=Math.cos(.52),q=Math.sin(.52),welle=(o,s,m)=>{const x=t-s;if(x<0||x>1.1)return;const p=auftaktRichtung(o),X=p[0]*Math.cos(w)+p[2]*Math.sin(w),z0=p[2]*Math.cos(w)-p[0]*Math.sin(w),Y=c*p[1]-q*z0,Zz=q*p[1]+c*z0,a=.02+m*aus(x/1.1);setz(R*Math.sin(a),.0030*(1-.8*u),0,1,R*Math.cos(a),Math.atan2(X,-Y),Math.acos(klemm(Zz,-1,1)),1.5*(1-x/1.1)**1.6,0,0,0,0,.4,0,2)};
   for(const i of[3,4,5]){welle(AUFTAKTZIELE[0],S[i],.42);welle(AUFTAKTZIELE[0],S[i]+.11,.26)}AUFTAKTZIELE.slice(1).forEach((o,j)=>welle(o,S[j<3?3:j<6?4:5]+.05*(j%3)+.52,.14));/* und einmal, bevor es hinuntergeht */welle(AUFTAKTZIELE[0],AUFTAKTSOG-.08,.30);welle(AUFTAKTZIELE[0],AUFTAKTSOG+.10,.14)}
  /* beim Sturz legen sich drei flache Ringe um den Ort und rasten ein */
  if(u>0)for(let i=0;i<3;i++){const x=t-AUFTAKTSOG-i*.16;if(x<0)continue;const e=aus(x/.34),r=(.10+.12*i)*(1+(1-e)*1.6),h=(.35+.6*e+1.1*Math.exp(-Math.max(0,x-.16)*9))*Math.min(1,x/.08)*(1-.6*u),v=i%2?1:-1,w=i*.21+v*(1-e)*.45+v*t*.05,zr=(r,b,a,l,art,n,h)=>setz(r,b*(1-.75*u),a,l,(ERDR+.03)/E,0,0,h,art,n,.6,i*9,.25*e,0,2,1);zr(r,.0024,0,1,0,0,h);if(i)zr(r+.030,.011,w,1,1,120,h*.8);for(let j=0;j<3;j++)zr(r+.052,i%2?.009:.004,w+j/3,.16,i%2?4:0,i%2?150:0,h)}
  /* die Druckwelle der ersten drei Anschläge */
  for(let i=0;i<3;i++){const x=t-S[i];if(x<0||x>.9)continue;setz([.12,.55,.62][i]+[1.5,1.5,1.3][i]*aus(x/.9),.0022+.010*x,0,1,0,0,0,.85*(1-x/.9)**2.4,0,0,0,0,.2,0,2)}
  return n},
 /* Bauteile und Ringe um die große Kugel: Jeder kommt mit seinem Schlag, mit jedem weiteren rücken alle um eine Raste, und wenn sich die Kugel zusammenzieht, geht einer nach dem anderen in ihr auf. k: wo die Kamera steht */
 netzRinge=(t,setz,k)=>{const ton=.72+.42*laut(t),blitz=i=>t<S[i]?0:Math.exp(-(t-S[i])*6),/* solange der Reaktor davorsteht, liegen die Ringe auf einer Scheibe vor der Kamera; danach wachsen sie mit der Kugel mit */nah=6/(k[2]+(8.3-k[2])*(1-weich(teil(t,S[12],INNEN+.2)))),
   /* wenn der Reaktor zündet, lösen sich seine Kanten in der Kugel auf */rest=1-weich(teil(t,S[12]+.10,INNEN+.06));
  if(rest>0){const auf=teil(t,WECHSEL,WECHSEL+.25);ST.TEIL.forEach((p,i)=>{const B=i*4,an=TEILE_[1][B+3],h=rest*auf*(.42+.34*an),glut=(an>1.2?1:.16)+(an>1.2?Math.min(.95,(an-1.2)*1.1):0),
    zr=(r,b,z,art,nn,f=1,a=p.m-p.l/2,l=p.l,voll=.6)=>setz(r,b,a,l,z,0,0,h*f,art,nn,voll,i*7.3,glut,0,2,10+i);
   if(!p.g){zr(.168,.0030,p.d,0,0,1.5,0,1);zr(.168,.0022,-p.d,0,0,.8,0,1);zr(.140,.0050,p.d,3,48,1.2,0,1);zr(.112,.0100,p.d,2,30,1.1,0,1);zr(.058,.0026,p.d*1.4,0,0,1.6,0,1);for(let j=0;j<3;j++)zr(.083,.016,p.d,4,90,1.2,j/3+t*.10,.22);return}
   /* vorn und hinten dieselbe Form, dadurch hat es Tiefe */
   zr(p.r,p.b,p.d,4,[0,150,0,200,0,128,90][p.g],1);zr(p.r,p.b,-p.d,4,0,.5);
   if(p.g===1)zr(p.r,.0030,p.d*1.25,0,0,1.4);else if(p.g===2)zr(p.r,p.b*.7,p.d*1.1,5,220,1.2);else if(p.g===3)zr(p.r+.012,.0045,p.d*1.3,2,120,1.1,p.m-p.l*.38,p.l*.76,.55);else if(p.g===4){zr(p.r,p.b*.8,p.d*1.2,1,180,1.2);zr(p.r,.0022,0,0,0,.8)}
   else if(p.g===5){zr(p.r-.018,.0060,p.d*1.15,2,140,1.1,p.m-p.l*.42,p.l*.84,.6);zr(p.r+.024,.0080,p.d*1.15,1,300,1);zr(p.r,p.b,0,0,0,.28)}else zr(p.r,.0060,p.d*1.1,0,0,1.5,p.m-p.l*.3,p.l*.6)})}
  if(t>S[9]-.2){/* sie werden mit der Kugel enger */const enger=1-.565*ST.eng(t),raste=[9,10,11,12,13,14,15,16,17].reduce((a,i)=>a+aus((t-S[i]+.01)/.3),0);
   /* Schlag, Halbmesser, Breite, Art, Teilung, Länge, Stücke, Drehung, Licht, wann er vergeht */
   for(const[i,r,b,art,nn,l,n,v,h,zu]of[[9,1.155,.0036,0,0,1,1,0,1.2,14],[9,1.195,.016,1,240,1,1,.030,1,14],[10,1.265,.022,4,260,.17,5,-.045,1.1,15],[10,1.305,.0018,0,0,1,1,0,.7,15],[11,1.365,.020,5,300,.27,3,.060,1.05,16],[11,1.410,.0050,2,110,1,1,-.050,.95,16],[12,1.475,.0055,3,132,1,1,.040,1,17],[12,1.530,.013,1,300,1,1,-.025,.85,17],[12,1.590,.020,4,260,.07,4,.035,1.2,17]]){
    const e=aus((t-S[i]+.04)/.45),x=t-S[zu],w=x<0?0:aus(x/.42),R1=((r+(1-e)*.55)*(1-w)+.80*w)*enger*nah;if(e<=0||w>=1)continue;
    for(let j=0;j<n;j++)setz(R1,b*(1-.5*w),j/n+v*t+raste*.016*Math.sign(v||1)+(1-e)*.15,l>=1?Math.max(.02,e):l*e,0,0,0,h*e*(1-w)**1.3*(ton*1.15+1.3*blitz(i)+(x>0?1.2*blitz(zu):0)),art,nn,.6,r*50+j,.5*blitz(i),l>=1&&e<.98&&art!==1&&art!==3?1:0,2,2)}
   /* zwei Reifen, die schräg um sie kreisen, auf jedem ein Funke */
   for(const[i,r,ax,ki,v]of[[12,1.085,.5,1.25,.55],[12,1.120,2.3,1.05,-.45]]){const e=aus((t-S[i]-.06)/.5),w=weich(teil(t,S[13],S[17])),h=e*(1-w)*(ton+.8*blitz(i));if(h<=0)continue;const R1=r*enger;setz(R1,.0022,0,Math.max(.02,e),0,ax+t*.25,ki,h*.8,0,0,0,0,0,e<.98?1:0,2);setz(R1,.0044,v*t,.14,0,ax+t*.25,ki,h*1.8,7,0,0,0,0,0,Math.sign(v)*2)}}
  /* mit jedem Schlag läuft ein feiner Ring nach außen; zum Schluss einer nach innen */
  for(let i=6;i<13;i++){if(i===7)continue;const x=(t-S[i])/.8;if(x>=0&&x<1)setz([.1,0,.2,.30,.48,.70,.80][i-6]+1.7*aus(x),.0020+.008*x,0,1,0,0,0,.75*(1-x)**2,0,0,0,0,.3,0,2)}
  for(let i=18;i<20;i++){const x=(t-S[i]+.34)/.34;if(x>=0&&x<1)setz(.45+1.1*(1-x)**1.6,.0026,0,1,0,0,0,.8*x*x,0,0,0,0,.3,0,2)}},
 maleRinge=(v,n,scharf)=>{if(!n)return;mit(ringe,{...v,G:[scharf,0,0,0]});g.bindVertexArray(vr);g.drawArraysInstanced(g.TRIANGLE_STRIP,0,(TEILE+1)*2,n)};
 /* Die Felder: Wo sie auf der Seite stehen, sagt die Seite. Hier schweben sie links und rechts der Kugel, auf dem Handy darüber und darunter. */
 let plaetze=null;
 const felderDa=()=>plaetze?.W===W&&plaetze.H===H?plaetze:plaetze=auftaktPlaetze(),
 /* die Ränder, die die Punkte zeichnen: je Feld ein Schlag, die Knöpfe miteinander */
 rahmen=()=>{const L=felderDa(),A=[...L,...L.knoepfe];A.forEach((f,i)=>{FR.set([f.x,f.y,f.b,f.h],i*4);FT.set([S[i<L.length?13+i:18],f.rund,0,0],i*4)});return A.length},
 feldLage=(t,o)=>{const L=t<S[1]-.1||t>AUFTAKTWELLE+1.3||t>WECHSEL-.1&&t<S[13]-.2?[]:felderDa(),hb=W/2/o.h,breitB=W>H*1.05;let n=0;const mass=f=>{const m=breitB?.66:Math.min(.5,hb*.80*o.h/f.b),b=f.b/o.h*m;return[m,b,Math.min(f.h/o.h*m,b*(f.art===3?.42:.82))]};L.forEach((f,i)=>{if(t>=WECHSEL){/* auf seinem Platz; die Punkte ziehen gerade den Rand */const T=S[13+i],da=teil(t,T-.12,T+.46);if(da>0)FELDER.set([0,0,0,0,f.b/o.h,f.h/o.h,da,Math.min(1,da*2)*(1+.45*Math.max(...S.slice(13+i,20).map(s=>schlag(t,s,5)))),f.x*D,f.y*D,f.b*D,f.h*D,f.art,2,i*7.3+1.7,f.rund/o.h],n++*16);return}
   const da=aus((t-S[1]-.10-i*ACHTEL*.5)/.42);if(da<=0)return;const li=f.x<W/2-4,seit=breitB?(li?-1:1):(i%2?1:-1),vor=sturz(t),reihe=L.filter(q=>(q.x<W/2-4)===li),[m,b,h]=mass(f),luft=.17,stapel=reihe.reduce((a,q)=>a+mass(q)[2]+luft,-luft),ueber=reihe.slice(0,reihe.indexOf(f)).reduce((a,q)=>a+mass(q)[2]+luft,0);
   let x,y,z,w;if(breitB){x=seit*(Math.min(2.52,hb-b*.5-.12)-(hb<3.6?.32*erdBei(t):0))+seit*.08*Math.sin(i*2.1);y=stapel/2-ueber-h/2+.05;z=.22*Math.cos(i*2.7);w=seit*.58}else{x=(i%2?1:-1)*hb*.46;y=i<2?1.85+h/2:-2.15-h/2-(i>3?h+luft:0);z=-.1;w=(i%2?1:-1)*.24}
   y+=.035*Math.sin(t*1.7+i*1.9);x+=seit*(1-da)*.9;z+=(1-da)*1.2;/* um die Erde rücken sie ein Stück ab; beim Sturz fliegen sie an der Kamera vorbei */z-=.55*erdBei(t)*(1-vor);x*=1+.5*vor*vor;y*=1+.3*vor*vor;z+=5.2*vor**1.7;
   const hell=da*(1+.35*.6*Math.max(...[3,4,5].map(i=>schlag(t,S[i],5))))*(1-teil(vor,.35,.75));FELDER.set([x,y,z,w,b,h,klemm(da*1.05),hell,f.x*D,f.y*D,f.b*D,f.h*D,f.art,0,i*7.3+1.7,f.rund/o.h*m],n++*16)});return n},
 maleFelder=(v,n)=>{if(!n)return;mit(feldP,v);g.bindVertexArray(vk);g.drawArraysInstanced(g.TRIANGLE_STRIP,0,36,n)};
 /* Die Bremse misst im Lauf mit, jeweils über acht Bilder oder eine halbe Sekunde, ein einzelner Aussetzer zählt nicht: über 60 ms je Bild eine Stufe kleiner, auf der kleinsten über 150 ms ist Schluss.
    Dazwischen genügen weniger Punkte und ein etwas gröberes Bild. Der Takt bleibt, denn jedes Bild rechnet allein aus der Zeit. Während die Seite sich darunter aufbaut und übernimmt, ändert sich nichts mehr. */
 const neuMessen=()=>{summe=laengst=0;menge=-1},bremse=(d,t)=>{if(document.hidden||d>4e3||t>AUFTAKTSEITE-.1)return neuMessen();if(++menge<1)return;summe+=d;laengst=Math.max(laengst,d);if(menge<8&&(summe-laengst<400||menge<3))return;const m=(summe-laengst)/(menge-1);neuMessen();
  if(m>60){if(stufe<3)setz(stufe+1);else if(m>150)stufe=4;if(ohneChip)auftaktStufe=stufe}else if(m>21&&zahl>6e3)zahl=Math.max(6e3,Math.round(zahl*.66));if(m>26&&stufe<1&&fein>.5){fein*=.8;messe(true)}};
 const mal=(t,warte)=>{if(fort)return;messe();const jetzt=performance.now();if(zuvor){const d=jetzt-zuvor;M.bilder++;M.zeiten.push(d);bremse(d,warte?0:t);if(stufe>3){M.stufe=4;return false}}zuvor=jetzt;
  let alt=null;const o=ort(),zeit=warte?0:t,nach=zeit>=WECHSEL,atem=Math.sin((warte?t:t+2)*1.55),k=nach?ST.fahrt(t,W<H):kamera(zeit);
  /* jeder Anschlag gibt der Kamera einen kleinen Ruck */
  const ruck=warte||zeit>WECHSEL?0:[.9,1,.8,.35,.35,.45].reduce((a,w,i)=>a+w*schlag(t,S[i],4.5),0),u=warte?0:sturz(t);if(!warte&&!nach){const frei=1-u;k[2]-=.10*ruck*frei;k[3]+=(.10*Math.sin(t*.9)+.05*Math.min(t-S[0],S[2]-S[0])*(1-erdBei(t)))*frei*(t>S[0]?1:0);k[4]+=.05*Math.sin(t*1.3)*frei;k[0]+=Math.sin(t*91)*ruck*.006;k[1]+=Math.cos(t*77)*ruck*.006}
  /* auch danach, und er holt das Bild ein kleines Stück heran; zum Schluss steht es still, denn da sitzt schon alles auf seinem Platz */
  const stoss=zeit<WECHSEL?0:[1.3,.5,1,.9,.9,1,1.6,.6,.5,.5,.45,.4,.3,.3].reduce((a,w,i)=>a+w*schlag(t,S[i+6],7),0),still=weich(teil(t,S[13],S[16])),mi=weich(teil(t,S[12],S[15]));
  const fokus=!nach?k[2]-ERDR*.9*u:k[2]-.9*weich(teil(t,INNEN-.2,INNEN+.3)),kern={x:KERN.x||W/2,y:KERN.y||H*.46},mx=o.x+(kern.x-o.x)*mi+Math.sin(t*83)*stoss*2.2*(1-still),my=o.y+(kern.y-o.y)*mi+Math.cos(t*71)*stoss*2.2*(1-still),kipp=-(1.10+(.26-1.10)*weich(klemm((t-S[1]+.04)/.62))),dreh=(a,b,w)=>[Math.cos(w)*a-Math.sin(w)*b,Math.sin(w)*a+Math.cos(w)*b],fuss=(()=>{const[y,z]=dreh(-1.72,0,k[4]),[x,y2]=dreh(0,y,k[5]),m=6/Math.max(.5,k[2]-z);return{x:(o.x+(x-k[0])*o.h*m)*D,y:(o.y-(y2-k[1])*o.h*m)*D,m:o.h*D*m}})(),erd=warte?0:erdBei(t),
   drin=weich(teil(t,INNEN-.06,INNEN+.35)),/* in der Werkstatt: die Mitte glimmt, der Kern geht mit dem ersten Schlag an, und mit jedem weiteren wird er heller, bis er zündet */werkLicht=zeit<WECHSEL?0:(1-drin)*(.16*teil(t,S[6],S[6]+.3)+teil(t,S[8]-.02,S[8]+.03)*(.30+.26*laut(t)+.10*[9,10,11].filter(i=>t>=S[i]).length)+[8,9,10,11].reduce((a,i)=>a+.55*schlag(t,S[i],6),0)+2.4*schlag(t,S[12],3.4)),glut=warte?0:zeit>=WECHSEL?werkLicht+drin*(.20+.24*laut(t)+.34*Math.min(1,stoss))*Math.min(1,k[2]/5)*(1+.5*teil(t,S[13],S[19])):teil(t,S[0]-.02,S[0]+.03)*(.52+.62*laut(t)+1.2*schlag(t,S[0],5)+.8*schlag(t,S[1],5))*(1-.93*erd),kegel=(warte?.42+.06*atem:teil(t,.02,.45)*(.55+.7*laut(t)+.5*schlag(t,S[0],4)))*(1-teil(u,0,.4)),
   v={R:[leinwand.width,leinwand.height,D,(VIELE/zahl)**.36],C:[mx*D,my*D,o.h*D*(1+.030*stoss*(1-still)),0],T:[zeit,laut(t),0,0],K:[k[0],k[1],k[2],Math.max(.12,fokus)],B:[k[3],k[4],k[5],atem],/* P: wie hell der Kern der Seite, wie viel davon noch von hier kommt, seine Punkte, sein Maß: Vor der Welle holt er Luft */P:[1+.35*teil(t,S[18],AUFTAKTWELLE)+1.1*schlag(t,AUFTAKTWELLE,4),1-weich(teil(t,AUFTAKTWELLE+.62,AUFTAKTWELLE+.84)),kn,1-.13*weich(teil(t,S[19]+.02,AUFTAKTWELLE-.02))*(1-aus(teil(t,AUFTAKTWELLE-.02,AUFTAKTWELLE+.34)))+.05*Math.sin(3.14159*teil(t,AUFTAKTWELLE+.04,AUFTAKTWELLE+.60))],L:[warte?-1.1:kipp,nach?k[2]:6,0,0],E:[glut,kegel,.42*ruck,zeit>=WECHSEL?(.5+.12*(1-drin))*6/Math.max(2,k[2])*(1-.3*ST.eng(t)):.62+.30*teil(t,S[0],S[1])],N:[ERDR,erd*(1-weich(teil(t,WECHSEL-.40,WECHSEL-.02))),erdDreh(t),ERDR*6/Math.sqrt(Math.max(.02,k[2]*k[2]-ERDR*ERDR))],Q:[fuss.x,leinwand.height-fuss.y,fuss.m,0]};
  if(zeit>ST.AB){const n=nach?k:ST.fahrt(t,W<H);v.KN=[n[0],n[1],n[2],Math.max(.12,nach?fokus:n[2])];v.BN=[n[3],n[4],n[5],0];/* die Erde sieht noch die Kamera von vorher */if(nach&&zeit<WECHSEL+ST.NACH){const a=kamera(WECHSEL);alt={K:[a[0],a[1],a[2],Math.max(.12,a[2]-ERDR*.9)],B:[a[3],a[4],a[5],atem]}}const T=ST.teile(t,laut(t),W<H);TEILE_[0]=v.TA=T.A;TEILE_[1]=v.TB=T.B;v.V=ST.lage(t,laut(t));v.X=ST.alter(t);v.FR=FR;v.FT=FT;v.FZ=[t>S[12]?rahmen():0,zahl<2e4?.5:.34,kern.x,kern.y]}
  if(zeit>S[15]-.5){KERN.orte(z,kn);nimm(2,ziel);g.texSubImage2D(g.TEXTURE_2D,0,0,0,128,z.length/512,g.RGBA,g.FLOAT,z)}else nimm(2,ziel);nimm(1,kurve);const nr=ringLage(t,warte,k),nf=warte?0:feldLage(t,o);if(nr){g.bindBuffer(g.ARRAY_BUFFER,P[5]);g.bufferSubData(g.ARRAY_BUFFER,0,RINGE.subarray(0,nr*16))}if(nf){g.bindBuffer(g.ARRAY_BUFFER,P[7]);g.bufferSubData(g.ARRAY_BUFFER,0,FELDER.subarray(0,nf*16))}
  const welle=!warte&&t>AUFTAKTWELLE,viele=zeit<S[0]?3:zahl,eigen=Math.min(kn,Math.floor(zahl*.7)),punkte=(v,ab=0,bis=viele)=>{if(bis<=ab)return;mit(schwarm,alt?{...v,...alt}:v);g.bindVertexArray(va);g.drawArrays(g.POINTS,ab,bis-ab)};v.P[2]=eigen;
  /* erst klein: daraus wird der Schimmer */
  if(!karg){const s=STUFEN[0],f=s.w/leinwand.width,kl={...v,R:[s.w,s.h,D*f,v.R[3]],C:v.C.map(x=>x*f)};g.disable(g.BLEND);auf(s);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);if(nr)maleRinge(kl,nr,0);punkte(kl);
   g.disable(g.BLEND);for(let i=1;i<STUFEN.length;i++){auf(STUFEN[i]);nimm(0,STUFEN[i-1].t);mit(klein,{R:[STUFEN[i].w,STUFEN[i].h,0,0]});flaeche()}
   g.enable(g.BLEND);g.blendColor(.72,.80,.90,1);g.blendFunc(g.CONSTANT_COLOR,g.CONSTANT_COLOR);for(let i=STUFEN.length-2;i>=0;i--){const b=STUFEN[i+1];auf(STUFEN[i]);nimm(0,b.t);mit(gross,{R:[STUFEN[i].w,STUFEN[i].h,1/b.w,1/b.h]});flaeche()}}
  /* dann das scharfe Bild */
  const voll=[leinwand.width,leinwand.height,D,0];auf(null);nimm(0,STUFEN[0].t);if(karg){g.clearColor(0,0,0,1);g.clear(g.COLOR_BUFFER_BIT)}else{g.disable(g.BLEND);mit(grund,{...v,R:voll});flaeche()}
  g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);maleFelder(v,nf);const dazu=()=>g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);dazu();maleRinge(v,nr,1);punkte(v,welle?eigen:0);
  /* Das Aufleuchten. Zum Schluss gibt die Welle die Seite frei: Hinter ihr ist dieses Bild durchsichtig, nur der Kern bleibt darüber, bis die Seite ihren eigenen zeigt. */
  const st=[warte?0:ST.blitz(t),0,0,0],E3=[kern.x*D,kern.y*D,o.h*D,zeit<S[17]?0:(.16*weich(teil(t,S[17],AUFTAKTWELLE))+.55*schlag(t,AUFTAKTWELLE,3.2))*(1-weich(teil(t,AUFTAKTWELLE+.30,AUFTAKTWELLE+.80)))],M2=[0,0,0,0];
  if(welle){const fern=Math.hypot(Math.max(kern.x,W-kern.x),Math.max(kern.y,H-kern.y))*D,saum=.11*fern,lauf=s=>{const x=klemm((t-s)/1.15);return(.5*x+.5*x*x*(3-2*x))*(fern+saum*1.1)},r=lauf(AUFTAKTWELLE);M2[0]=r;M2[1]=1-.55*teil(r,fern*.5,fern*1.2);if(t>AUFTAKTWELLE+.52){M2[2]=lauf(AUFTAKTWELLE+.52);M2[3]=.16*(1-teil(M2[2],fern*.2,fern*.7))}
   g.blendFunc(g.ZERO,g.SRC_ALPHA);mit(maske,{R:voll,C:v.C,T:v.T,E:E3,M:[r-saum,0,saum,0]});flaeche()}
  if(st[0]>.004||E3[3]>0||M2[1]>0){g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);mit(licht,{R:voll,C:v.C,T:v.T,O:st,E:E3,M:M2});flaeche();dazu()}
  if(welle)punkte(v,0,eigen)};
 kurveNeu();
 /* Vorher messen, was der Rechner schafft. Ein Schattierer ist erst fertig, wenn er einmal gemalt hat: Das erste Bild zählt nicht. */
 const probe=t=>{const a=performance.now();mal(t);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4));const d=performance.now()-a;M.probe.push(d);return d},
  info=g.getExtension('WEBGL_debug_renderer_info'),ohneChip=/swiftshader|llvmpipe|softpipe|basic render|software/i.test(info?g.getParameter(info.UNMASKED_RENDERER_WEBGL):'');M.probe=[];M.ohneChip=ohneChip;
 if(!ohneChip||auftaktStufe<4){setz(ohneChip?auftaktStufe:1);probe(15);let d=probe(15);if(!ohneChip&&d<16){setz(0);probe(AUFTAKTWELLE+.18);probe(7.4);probe(9.8);d=probe(15);if(d>90)setz(1);else if(d>22){fein=.75;messe(true);if(d>30)zahl=VIELE*.45}}else{while(d>60&&stufe<3){setz(stufe+1);d=probe(15)}if(d>150)stufe=4}if(ohneChip)auftaktStufe=stufe}else stufe=4;
 const weg=()=>{if(HABE.length){STUFEN.forEach(frei);loese();HABE.length=0}fort=true;leinwand.remove()};if(fort||stufe>3){weg();AUF.mass=null;return null}
 zuvor=0;mal(0);zuvor=M.bilder=0;neuMessen();M.zeiten=[];
 return{mal,weg,/* die Lautstärke der Aufnahme, die wirklich läuft */klang(b){const n=Math.round(b.sampleRate*AUFTAKTLANG/256),d=b.getChannelData(0),w=Array.from({length:256},(_,i)=>{let s=0;for(let k=i*n;k<(i+1)*n;k+=2)s+=(d[k]||0)**2;return Math.sqrt(s)});/* endet die Aufnahme früher, gilt danach die geschätzte Kurve */const da=Math.floor(d.length/n);huelle.set(auftaktPegel(w).map((v,i)=>i<da?v:geschaetzt[i]));if(!fort)kurveNeu()}}}
/* Für Rechner, denen das große Bild zu schwer ist: dieselbe Folge in klein, auf einer gewöhnlichen Zeichenfläche. Ein paar Hundert Punkte und Ringe; auch damit ist es nie schwarz. */
function auftaktSchlicht(leinwand,ort){/* Der Prozessor zeichnet selbst, und die Punkte rechnet die Seite gleich in den Speicher: Ohne Grafikchip kostet jeder einzelne Zeichenbefehl fast eine Millisekunde. Nach jedem Bild wird gewartet, bis es wirklich fertig ist, sonst stauen sich die Bilder und halten die Seite minutenlang an. */const g=leinwand.getContext('2d',{willReadFrequently:true});if(!g)return null;const N=1100,NE=auftaktNetz(),BT=NE.bauteile(N),UM=NE.umrisse(),S=AUFTAKTSCHLAG,U=Math.PI*2,teil=(t,a,b)=>klemm((t-a)/(b-a)),weich=x=>x*x*(3-2*x),P=Array.from({length:N},(_,i)=>{const y=1-2*(i+.5)/N,l=i*2.39996323,q=Math.sqrt(1-y*y);return{k:[Math.cos(l)*q,y,Math.sin(l)*q],z:(i*.5698402910)%1,w:(i*.7548776662)%1*U}});
 let W=0,H=0,D=1,zuletzt=-1,pause=.028,B1=null,F=null;
 /* ein weiches Quadrat aus Licht, zum schon vorhandenen dazu */
 const male=(x,y,s,r,v,a)=>{const w=B1.width,h=B1.height,D1=B1.data,x0=x-s/2,y0=y-s/2;for(let j=Math.max(0,Math.floor(y0)),je=Math.min(h-1,Math.ceil(y0+s)-1);j<=je;j++){const dy=Math.min(j+1,y0+s)-Math.max(j,y0);for(let i=Math.max(0,Math.floor(x0)),ie=Math.min(w-1,Math.ceil(x0+s)-1);i<=ie;i++){const k=(j*w+i)*4,d=a*255*dy*(Math.min(i+1,x0+s)-Math.max(i,x0));if(d<=0)continue;D1[k]=Math.max(D1[k],r);D1[k+1]=Math.max(D1[k+1],v);D1[k+2]=255;D1[k+3]+=d}}};
 const punkt=(p,t)=>{const a=t*.7,c=Math.cos(a),s=Math.sin(a);return[p.k[0]*c+p.k[2]*s,p.k[1],p.k[2]*c-p.k[0]*s]},glatt=x=>{x=klemm(x);return x*x*x*(x*(x*6-15)+10)},
  /* wo eine Stelle eines Bauteils auf dem Bildschirm liegt, durch dieselbe Kamera wie im großen Bild */
  sicht=(D,i,T,k,x0,y0,h)=>{const[a,b,c]=NE.ort(D,i,T),sy=Math.sin(k[3]),cy=Math.cos(k[3]),sx=Math.sin(k[4]),cx=Math.cos(k[4]),z1=a*sy+c*cy,d=Math.max(.5,k[2]-b*sx-z1*cx),m=h*6/d;return[x0+(a*cy-c*sy)*m,y0-(b*cx-z1*sx)*m,d]},
  /* die Umrisse aller Teile in zwei Zügen: die blauen und die, die eben eingerastet sind */
  umriss=(t,x0,y0,h)=>{const da=teil(t,NE.WECHSEL,NE.WECHSEL+.3)*(1-teil(t,S[12]+.1,NE.INNEN));if(da<=0)return;const T=NE.teile(t,.7,W<H),k=NE.fahrt(t,W<H);for(const warm of[false,true]){g.beginPath();let n=0;NE.TEIL.forEach((p,j)=>{if((t<S[12]-.05&&T.B[j*4+3]>1.25)!==warm)return;n++;for(let i=0;i<24;i++){const[x,y]=sicht(UM,j*24+i,T,k,x0,y0,h);i?g.lineTo(x,y):g.moveTo(x,y)}g.closePath()});if(!n)continue;g.fillStyle=warm?`rgba(239,160,60,${.42*da})`:`rgba(60,120,220,${(t>S[12]?.55:.20)*da})`;g.fill();g.strokeStyle=warm?`rgba(255,205,130,${.95*da})`:`rgba(120,195,255,${.85*da})`;g.lineWidth=1.4;g.stroke()}},
  /* Bauteile, große Kugel und Seite: dieselben Schläge wie im großen Bild, nur die Punkte. R: Maß der Kugel, rw: wie weit die Welle schon ist */
  danach=(t,x0,y0,h,R,rw,licht)=>{const T=t<NE.INNEN+.1?NE.teile(t,.7,W<H):null,k=NE.fahrt(t,W<H),stoss=Math.max(0,...S.slice(8,20).map(v=>t<v?0:Math.exp(-(t-v)*5))),A=t>S[12]?F.ziele:[];
   P.forEach((p,i)=>{let x=0,y=0,g=1.5,l=.7,innen=glatt((t-NE.INNEN+.40-p.z*.12)/.44);if(innen<1&&T){const j=BT[i*4+3];let d;[x,y,d]=sicht(BT,i,T,k,x0,y0,h);g=klemm(10/d,1.3,4)*(j<100?1:.7);l=klemm((j<100?.5+.5*p.z:.4)*(j<100?T.B[j*4+3]:1))}
    if(innen>0){const[a,c,z]=punkt(p,t),v=.5+.5*klemm(z,-1,1),welle=Math.exp(-((((1-c)/2-(t-Math.max(NE.INNEN,...S.slice(8,13).filter(q=>q<=t)))*1.7)*6)**2));x+=(x0+a*R-x)*innen;y+=(y0-c*R-y)*innen;g+=((1.3+2.1*v*p.z)-g)*innen;l+=(.34+.5*v+.5*welle+.25*stoss*v-l)*innen}
    let fest=true;if(A.length&&i%5<2){const f=A[i%A.length],u=(i*.3819660113)%1,e=glatt((t-f.T+.5)/.48);if(e>0){fest=false;const[a,c]=NE.rand([f.x,f.y,f.b,f.h],f.rund,u);x+=(a-x)*e;y+=(c-y)*e;l=l*(1-e)+e*(.45+.55*Math.exp(-Math.max(0,t-f.T)*4));g+=(2-g)*e;}}
    if(x<0||y<0||x>W||y>H||!fest&&rw>0&&Math.hypot(x-x0,y-y0)<rw)return;if(fest)l*=licht;l=klemm(l);if(l>.02)male(x*D,y*D,g*D,110+100*l|0,185+60*l|0,l)})};
 return{weg(){leinwand.remove()},mal(t,warte){if(!warte&&t-zuletzt<pause&&t>=zuletzt)return;const beginn=performance.now();zuletzt=t;const w=innerWidth,h=innerHeight;if(w!==W||h!==H){W=w;H=h;F=null;D=Math.min(devicePixelRatio||1,1.5);leinwand.width=w*D;leinwand.height=h*D;B1=g.createImageData(leinwand.width,leinwand.height)}B1.data.fill(0);
  if(!F&&t>S[6]){F=auftaktPlaetze();F.ziele=[...F,...F.knoepfe].map((f,i)=>({...f,T:S[i<F.length?13+i:18]}))}
  const o=ort(),R=o.h*1.05,spaet=!warte&&t>=NE.WECHSEL,u=warte?0:teil(t,AUFTAKTSOG-.06,NE.WECHSEL),an=warte?0:weich(teil(t,S[0]-.1,S[0]+1.3)),puls=warte?.5+.5*Math.sin(t*1.55):S.reduce((a,s)=>a+(t<s?0:Math.exp(-(t-s)*5)),0),gr=an*(1+.06*puls)*(1+5*u*u),licht=1-weich(teil(t,AUFTAKTWELLE+.3,AUFTAKTWELLE+.8)),
   mi=weich(teil(t,S[12],S[15])),x0=o.x+((KERN.x||o.x)-o.x)*(spaet?mi:0),y0=o.y+((KERN.y||o.y)-o.y)*(spaet?mi:0),fern=Math.hypot(Math.max(x0,W-x0),Math.max(y0,H-y0)),welle=!warte&&t>AUFTAKTWELLE,rw=welle?fern*1.3*(x=>.45*x+.55*weich(x))(teil(t,AUFTAKTWELLE,AUFTAKTWELLE+1.15)):0,
   glanz=licht*(spaet?Math.max(.34*teil(t,S[8]-.02,S[8]+.04),t<S[12]?0:Math.exp(-(t-S[12])*3))+weich(teil(t,NE.INNEN-.1,NE.INNEN+.3))*(.11+.55*teil(t,S[13],S[19])):1-u),blitz=warte||t<AUFTAKTSOG?0:t<S[6]?teil(t,AUFTAKTSOG+.3,S[6])**5*.7:.7*Math.exp(-(t-S[6])*8);
  /* wie groß die Kugel ist: Zum Schluss passt sie genau auf den Kern der Seite */
  const Rk=(KERN.r||R*.9)*(1+.92*(1-NE.eng(t)))*(1+.03*Math.min(1,puls))*(1-.12*weich(teil(t,S[19],AUFTAKTWELLE))*(1-teil(t,AUFTAKTWELLE,AUFTAKTWELLE+.3)));
  if(spaet)danach(t,x0,y0,o.h,Rk,rw,licht);else if(gr>.01)for(const p of P){const[x,y,z]=punkt(p,t),v=.5+.5*klemm(z,-1,1);male((o.x+x*R*gr)*D,(o.y-y*R*gr)*D,(1.3+2.1*v*p.z)*D,150+70*v|0,205+30*v|0,.40+.60*v)}
  g.setTransform(1,0,0,1,0,0);g.putImageData(B1,0,0);g.setTransform(D,0,0,D,0,0);g.globalCompositeOperation='lighter';if(glanz>.01){const hr=R*1.5,hof=g.createRadialGradient(x0,y0,0,x0,y0,hr),q=spaet?.55:1;hof.addColorStop(0,`rgba(200,234,255,${(.55+.45*Math.min(1,puls))*glanz*q})`);hof.addColorStop(.12,`rgba(101,183,255,${(.30+.25*Math.min(1,puls))*glanz*q})`);hof.addColorStop(1,'rgba(20,60,160,0)');g.fillStyle=hof;g.fillRect(x0-hr,y0-hr,hr*2,hr*2)}
  if(spaet&&t<NE.INNEN)umriss(t,x0,y0,o.h);
  /* Ringe um die Kugel, am Anfang und wieder ab dem zweiten Schlag danach */
  const ring=(i,r,d,hell,a)=>{if(d<=0||hell<.01||r>fern)return;g.strokeStyle=`rgba(101,183,255,${hell})`;g.lineWidth=[1.6,5,1.3,3,1.3][i];g.beginPath();g.arc(x0,y0,Math.max(1,r),a,a+[.62,.34,.8,.22,.5][i]*U*d);g.stroke()};g.lineCap='round';
  for(let i=0;i<5;i++){const a=t*[.5,-.35,.28,-.6,.2][i]+i*1.7,hell=.42+.45*Math.min(1,puls);if(!spaet&&gr>.01)ring(i,R*(1.28+.17*i)*(1+3*u*u),weich(teil(t,S[0]+i*.27,S[0]+i*.27+.5)),hell*(1-u),a);else if(spaet&&t>S[9]){const z=weich(teil(t,S[13+i],S[13+i]+.4));ring(i,Rk*(1.12+.09*i)*(1-z)+R*.4*z,weich(teil(t,S[9]+i*.5,S[9]+i*.5+.4)),hell*(1-z),a)}}
  if(blitz>.01){g.globalCompositeOperation='source-over';g.fillStyle=`rgba(58,112,214,${.9*blitz})`;g.fillRect(0,0,W,H)}
  /* zum Schluss die Welle: dahinter steht die Seite, davor bleibt es dunkel */
  if(!warte&&t>AUFTAKTWELLE-.1){if(rw>0&&rw<fern*1.3){for(const[b,a]of[[26,.10],[9,.22],[2,.8]]){g.strokeStyle=`rgba(150,210,255,${a*(1-.6*rw/fern/1.3)})`;g.lineWidth=b;g.beginPath();g.arc(x0,y0,rw,0,U);g.stroke()}}
   if(rw<fern*1.28){g.globalCompositeOperation='destination-over';const v=g.createRadialGradient(x0,y0,Math.max(0,rw*.78),x0,y0,Math.max(1,rw));v.addColorStop(0,rw>0?'rgba(5,5,6,0)':'#050506');v.addColorStop(1,'#050506');g.fillStyle=v;g.fillRect(0,0,W,H)}}
  g.globalCompositeOperation='source-over';g.getImageData(0,0,1,1);/* höchstens ein Drittel der Zeit geht ins Zeichnen */pause=klemm((performance.now()-beginn)*.003,.028,1)}}}
