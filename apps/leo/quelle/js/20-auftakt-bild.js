/* Das Bild des Auftakts, ganz auf der Grafikkarte: L.E.O. fährt als Hologramm hoch, aus denselben Lichtpunkten, Farben und Glasfeldern wie die Seite, und das Lied treibt jede Bewegung:
   der Projektor glimmt – 0,73 der Kern zündet, Achtel für Achtel legen sich Spulen und Ringe um ihn – 2,89 die Ringe stellen sich quer und werden zur Kugel, ringsum klappen die Felder der Seite auf –
   5,06 aus der Kugel wird die Erde, die Ringe legen sich als Scheibe um sie, und mit 6,14, 7,17 und 7,69 gehen Lichtbögen in die Welt –
   in der Pause stürzt die Kamera durch eine Reihe von Zielringen auf die Erde zu, dorthin, wo L.E.O. zu Hause ist – mit 9,34 steht dort, auf einem Projektortisch im Dunkeln, der Plan einer Stadt (20-auftakt-stadt.js) –
   10,70 setzt das Schlagzeug ein: Die Häuser wachsen, und mit jedem Schlag rastet ein Teil des höchsten Hauses ein, während die Kamera darum kreist; Ringe laufen um den Tisch, und links und rechts stehen wieder die Felder –
   14,39 setzt sich der Reaktor obenauf, 15,44 zündet er, und der Strom läuft durch die Straßen – dann geht es senkrecht darüber, und ab 17,01 lösen sich die Lichter und fliegen auf die Plätze des Kerns der Seite, und die Felder landen auf ihrem Platz. Schrift kommt keine vor.
   Die Punkte am Anfang und am Ende sind dieselben. Wo alles steht, rechnet sich allein aus der Zeit: Fallen Bilder aus, bleibt der Takt.
   auftaktMaler(leinwand, ort) gibt {mal(t,warte), klang(aufnahme), weg()} zurück oder null, wenn das Gerät es nicht kann. ort() sagt, wo die Mitte ist und wie groß das Maß: {x,y,h}.
   mal() liefert false, wenn der Rechner selbst mit der kleinsten Stufe nicht mitkommt: Dann übernimmt auftaktSchlicht. weg() gibt alles wieder frei.
   Zur Seite hin gibt es nur diese Übergabe: KERN.orte(z,n) füllt je Punkt x, y, Farbe und Helligkeit, Größe; KERN.saat(i) die Tönung; KERN.n und KERN.RUHE sagen, wie viele es in Ruhe sind. */
/* Anschläge der Aufnahme. 0 bis 5 die Gitarre, dann die Pause, 6 sie allein, 7 der Auftakt des Schlagzeugs, 8 sein Einsatz, 9 bis 19 die Schläge danach. Der nächste, bei 17,01, gehört der Seite; der Gesang beginnt erst bei 18,65, da ist die Musik schon aus. */
const LIEDTAKT=[.73,2.89,5.06,6.14,7.17,7.69,9.34,10.17,10.70,11.22,11.77,12.29,12.81,13.34,13.87,14.39,14.92,15.44,15.96,16.48],/* gilt für dieses Öffnen: nach der Aufnahme, die auf dem Gerät liegt, sonst wie LIEDTAKT */AUFTAKTSCHLAG=[...LIEDTAKT],AUFTAKTSOG=8.28,AUFTAKTZERFALL=17.01,AUFTAKTLANG=19;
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
function auftaktMaler(leinwand,ort){const Z=i=>AUFTAKTSCHLAG[i].toFixed(3);let g=null;try{g=leinwand.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'high-performance'})}catch{}if(!g||!g.getExtension('EXT_color_buffer_float')&&!g.getExtension('EXT_color_buffer_half_float'))return null;
 /* R: Ziel in Bildpunkten, Bildpunkte je Bildschirmpunkt, Größe der Punkte. C: Mitte und Maß in Bildpunkten. T: Zeit, Lautstärke, 0, Zerfall. */
 const ST=auftaktStadt(),WECHSEL=ST.WECHSEL,KOPF=`#version 300 es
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
 SCHWARMV=KOPF+BLICK+ST.KAMERA+`in vec4 a,b,c,d;out vec4 f;flat out float weit;uniform vec4 P,N,C1;uniform highp sampler2D Z;
float laut(float t){return textureLod(H,vec2(t/${AUFTAKTLANG}.,.5),0.).r;}
/* der Reaktor: jeder Punkt kreist auf seiner Bahn, a = Halbmesser, Winkel, Höhe. Er steigt aus dem Projektor und schraubt sich an seinen Platz. */
vec3 reaktor(float t,float auf){float v=fract(sin(floor(a.x*17.)*12.9898)*43758.5453)-.5,w=a.y+t*(.25*sign(v)+v*.9)/(.35+a.x)+(1.-auf)*(4.5-a.x);vec3 p=vec3(cos(w)*a.x,sin(w)*a.x,a.z+(1.-auf)*.5);p.xy*=mix(.12,1.,auf);p.yz=dr(p.yz,L.x);return mix(vec3(0.,-1.72,0.),p,smoothstep(0.,.85,auf));}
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
 float mehrer=1.+1.5*(R.w-1.),hell=1.,gr,i,tz=0.,fern=0.;vec2 o;vec3 w;
 const float AB=${(ST.WECHSEL-ST.VOR).toFixed(3)},AN=${(ST.WECHSEL+ST.NACH).toFixed(3)};bool erde=t<AN;float i1=0.,g1=0.;vec2 o1=vec2(0.);vec3 w1=vec3(0.);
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
 vec3 v=blick(p);float tief=-v.z;if(tief<.10&&t<AB)return;tief=max(tief,.10);float m=C1.z*6./tief;o=C1.xy+v.xy*vec2(1.,-1.)*m;
 float kl=m*.0125*(.62+1.05*z1*z1*z1)*R.w*(1.-.28*hebt),un=abs(1./tief-1./K.w)*C1.z*mix(.40,.30,hebt),g=sqrt(kl*kl+un*un),mi=1.35*R.z;gr=clamp(g,mi,46.*R.z);
 i=hell*mehrer*min(1.,kl*kl/(gr*gr)*2.2/mix(1.,R.w,smoothstep(3.,12.,un/R.z)))*smoothstep(.10,.55,tief)*exp(-max(tief-7.,0.)*.13);
 w=mix(vec3(.09,.31,.84),vec3(.44,.80,1.),smoothstep(.03,.45,hell));w=mix(w,vec3(.93,.98,1.),smoothstep(.55,1.5,hell));if(z2>.988)w=vec3(1.,.74,.44);
 weit=smoothstep(3.,11.,un/R.z);
 o1=clamp(o,-.6*R.xy,1.6*R.xy);g1=min(gr,20.*R.z);i1=i;w1=w;weit*=1.-smoothstep(AB,AB+.2,t);}
 if(t>AB){/* die Stadt: Lichter an den Häusern, im Verkehr, in der Luft und im Reaktor */
 vec3 p;float g=.016;bool gold=z2>.965;
 if(c.w<.5){bool bau=c.w>.05;if(bau){float los=t-ZEIT[int((c.w-.1)*100.+.5)];p=c.xyz;hell=los<0.?0.:(.20+1.05*z1*z1*z1)*(.75+.7*T.y)+2.2*exp(-los*5.)*z1;}
  else{p=vec3(c.x,c.y*wuchs(floor(c.xz)+.5),c.z);float m=length(c.xz);hell=m>W.w-.5?0.:(.13+.95*z1*z1*z1)*(.55+.45*strom(m)+.6*T.y)+1.3*wellen(c.xz)*z1+1.5*front(m)*z1;gold=gold&&strom(m)>.5;}}
 else if(c.w<1.5){float r=sign(c.z),s=mod(c.y*27.+r*t*(1.5+2.2*z1),27.)-13.5;p=abs(c.z)<1.5?vec3(c.x,.03,s):vec3(s,.03,c.x);float m=length(p.xz);hell=m>W.w-.25||wasser(p.xz)>-.05?0.:(.5+.9*z1)*(.12+.88*strom(m));gold=r<0.&&z2>.45;g=.018;}
 else if(c.w<2.5){p=vec3(c.x*52.-26.,mod(c.y*17.+t*.12*(z1-.3),17.)+.1,c.z*52.-26.);hell=.05+.75*pow(z1,7.);g=.013;gold=false;}
 else if(c.z<0.){/* im Reaktor kreisen sie um die Spitze */float los=t-${Z(15)},an=clamp(los/.45+.35*z1,0.,1.),zu=1.-an*an,w=c.y+t*(2.2+3.*z1)*(z2<.5?1.:-.7)+zu*3.,q=c.x+zu*5.;p=vec3(cos(w)*q,${ST.HOCH.toFixed(1)}+c.z*.16+.08+zu*(z2-.5)*5.,sin(w)*q);hell=los<-.15?0.:(.22+.9*z1*z1)*(.5+1.1*step(${ST.ZUEND.toFixed(3)},t)+.6*T.y);g=.015;gold=false;}
 else{/* der Strom hinauf zu ihm */float h=fract(c.z+t*(.20+.25*z1+.35*step(${ST.ZUEND.toFixed(3)},t))),w=c.y+h*5.+t*.8,q=c.x*mix(1.35,.42,h);p=vec3(cos(w)*q,h*${ST.HOCH.toFixed(1)},sin(w)*q);hell=smoothstep(${Z(11)},${Z(14)},t)*(.07+.55*z1*z1*z1)*(1.+1.5*step(${ST.ZUEND.toFixed(3)},t))*sin(3.14*h);g=.012;gold=false;}
 fern=length(p.xz);vec3 v=sicht(p);float tief=v.z;if(tief<.25&&t<P.x)return;tief=max(tief,.25);o=C.xy+v.xy*vec2(1.,-1.)*F.w/tief;
 float kl=F.w/tief*g*(.55+1.25*z1*z1*z1)*R.w;gr=clamp(kl,1.35*R.z,20.*R.z);i=hell*mehrer*min(1.,kl*kl/(gr*gr)*2.4)*smoothstep(.25,1.6,tief)*(c.w>1.5&&c.w<2.5?smoothstep(1.,7.,tief):1.);
 w=gold?vec3(1.,.72,.40):mix(vec3(.30,.66,1.),vec3(.93,.98,1.),smoothstep(.25,1.1,hell));tz=tiefe(max(tief*.995-.02,.05));
 if(erde){/* jeder Punkt der Erde fliegt auf seinen Platz im Plan; er kommt an, wenn die Gitarre anschlägt */float e=clamp((t-AB-z1*.10-z2*.06)/(AN-AB-.16),0.,1.);e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e);vec2 l=o-o1;o=o1+l*e+vec2(-l.y,l.x)*bo*(.22+.16*(z2-.5));gr=mix(g1,max(gr,1.5*R.z),e);i=mix(i1,max(i,.45*z1*(1.-smoothstep(AN-.1,AN,t))),e)+bo*.25*z1;w=mix(w1,w,e);tz=mix(-.99,tz,step(.999,e));}}
 /* Zerfall: jeder Punkt fliegt auf den Platz, den er im Kern hat; die überzähligen vergehen auf dem Weg dorthin */
 float ab=t-P.x-z1*.12-min(fern*.012,.17);if(ab>0.){int n=int(P.z),j=gl_VertexID%n;vec4 z=texelFetch(Z,ivec2(j%128,j/128),0);float e=clamp(ab/.50,0.,1.);e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e);o=clamp(o,-.15*R.xy,1.15*R.xy);vec2 l=z.xy*R.z-o;o+=l*e+vec2(-l.y,l.x)*bo*(.30+.35*(z2-.5))+(vec2(z1,fract(z1*17.3+z2))-.5)*bo*C.z*1.5;
  float fa=floor(z.z),he=fract(z.z)/.98,mehr=gl_VertexID<n?1.:1.-smoothstep(.35,.95,e);w=mix(w,vec3(.70,.91,1.),smoothstep(0.,.08,ab));w=mix(w,fa>1.5?vec3(1.,.70,.36):fa>.5?vec3(.82,.95,1.):mix(vec3(.16,.44,1.),vec3(.34,.77,1.),a.z),e*e);gr=mix(max(gr,C.z*.016),z.w*R.z,e);i=mix(mix(i,gl_VertexID<n?1.:.55,smoothstep(0.,.12,ab)*(1.-e)),he,e*e)*P.y*mehr;weit*=1.-e;tz=-.99;}
 gl_Position=vec4(o/R.xy*vec2(2.,-2.)+vec2(-1.,1.),tz,1.);gl_PointSize=gr;f=vec4(w,i);}`,
 SCHWARMF=`#version 300 es
precision highp float;in vec4 f;flat in float weit;out vec4 o;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;float a=min(mix(exp(-r*4.2)*(1.-r*r),(1.-smoothstep(.55,1.,r))*(.62+.38*r),weit)*f.a,1.);o=vec4(f.rgb*a,a);}`,
 /* ein Stück Ring als Band; der Schattierer rechnet darin mit dem wahren Kreis, deshalb ist jede Kante rund und scharf. U: Verschiebung zum Kern der Seite. */
 RINGV=KOPF+BLICK+`in vec2 p;in vec4 a,b,c,d;uniform vec4 U;out vec2 q;flat out vec4 A,I,D;flat out float HE;out float tief;out vec3 raum;const float E=2.18;void main(){float rand=1.8/(C.z*E)+a.x*.0016,ganz=step(6.283,a.w),e=(1.-ganz)*rand/a.x,w=a.z-e+p.x*(a.w+2.*e);q=vec2(cos(w),sin(w))*(a.x+p.y*(a.y+rand));
vec3 v=vec3(q,b.x),n=vec3(cos(b.y),sin(b.y),0.);float s=sin(b.z),k=cos(b.z);v=v*k+cross(n,v)*s+n*dot(n,v)*(1.-k);if(abs(d.w)<1.5)v.yz=dr(v.yz,L.x);v=blick(v*E+vec3(U.xy+(d.z>.5?K.xy:vec2(0.)),0.));raum=v;tief=clamp((6.+v.z)*.5,-1.2,1.2);A=a;I=c;D=d;HE=b.w;gl_Position=bild(v);if(v.z>-.3)gl_Position=vec4(9.,9.,0.,1.);}`,
 /* dieselben Ringe um den Tisch und das höchste Haus: E Blöcke je Einheit, d.z die Höhe. U: Blöcke je Bildpunkt in Einheiten, Abstand der Kamera. */
 RINGSV=KOPF+ST.KAMERA+`in vec2 p;in vec4 a,b,c,d;uniform vec4 U;out vec2 q;flat out vec4 A,I,D;flat out float HE;out float tief;out vec3 raum;void main(){float rand=1.8*U.x+a.x*.0016,ganz=step(6.283,a.w),e=(1.-ganz)*rand/a.x,w=a.z-e+p.x*(a.w+2.*e);q=vec2(cos(w),sin(w))*(a.x+p.y*(a.y+rand));
vec3 v=vec3(q,b.x),n=vec3(cos(b.y),sin(b.y),0.);float s=sin(b.z),k=cos(b.z);v=v*k+cross(n,v)*s+n*dot(n,v)*(1.-k);v=sicht(v.xzy*8.+vec3(0.,d.z,0.));raum=v;tief=clamp((U.y-v.z)*.055,-.9,.9);A=a;I=c;D=d;HE=b.w;gl_Position=v.z<.3?vec4(9.,9.,9.,1.):schirm(v);}`,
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
i+=D.y*exp(-abs(l-s)/(.05+.04*A.x))*kante(d,b,p)*(art>3?.55:1.5);i*=enden*HE;
i*=clamp(1.+tief*.62,.26,1.7);/* was hinter der Erde liegt, scheint nur schwach durch */if(N.y>0.){vec3 w=normalize(raum);float m=dot(-K.xyz,w),h=sqrt(max(dot(K.xyz,K.xyz)-m*m,0.));i*=1.-.86*N.y*(1.-smoothstep(N.x*.985,N.x*1.01,h))*step(m,length(raum));}/* dieselben Blautöne wie die Punkte */
vec3 k=mix(vec3(.09,.31,.84),vec3(.44,.80,1.),clamp(i*1.05+D.x*.4,0.,1.))*i*1.15+vec3(.93,.98,1.)*(max(i-.66,0.)*.60+D.x*i*.85);
if(G.x>.5)k=1.-exp(-k*1.25);else k=k*.50/(1.+.55*max(k.r,max(k.g,k.b)));f=vec4(k,min(1.,max(k.r,max(k.g,k.b))));}`,
 /* die Felder der Seite als Glas im Raum. a: Ort und Drehung, b: Breite, Höhe, wie weit offen, Helligkeit, c: ihr Platz auf dem Bildschirm, d: Inhalt, Landung, Saat, Eckradius */
 FELDV=KOPF+BLICK+`in vec2 p;in vec4 a,b,c,d;out vec2 q;flat out vec4 G,O;void main(){vec2 u=p-.5,s=mix(b.xy,c.zw/C.z,d.y);q=u*s;vec3 v=vec3(u.x*b.x,u.y*b.y*b.z,0.);v.xz=dr(v.xz,a.w);v=blick(v+a.xyz);vec4 k=bild(v);vec2 z=(c.xy+vec2(u.x,-u.y)*c.zw)/R.xy*vec2(2.,-2.)+vec2(-1.,1.);float w=mix(k.w,1.,d.y);gl_Position=vec4(mix(k.xy/k.w,z,d.y)*w,0.,w);q.y*=mix(b.z,1.,d.y);G=vec4(s*vec2(1.,mix(b.z,1.,d.y)),b.zw);O=d;}`,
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
else if(art==3){float x=o.x-.5,m=hoch*.56,e=laut(t-abs(x)*.55)*exp(-x*x*9.),n=floor(o.x*46.),fx=(fract(o.x*46.)-.5)/46.,hh=.006+e*hoch*.34*(.35+.65*hash(n+O.z+floor(t*14.)*.37));i+=step(.06,o.x)*step(o.x,.94)*clamp(.5-kasten(vec2(fx,o.y-m),vec2(.0055,hh),.0055)/pu,0.,1.)*(.45+.9*e);}
else{for(int k=0;k<3;k++){float y=.18+.19*float(k),z=hash(float(k)*5.+O.z);i+=BALKEN(.08,y,.20+.12*z,.014)*.75;i+=BALKEN(.08,y+.062,.46+.32*z,.017)*.36;}}
/* ein Lichtstreif läuft beim Aufklappen einmal hinunter */
float zug=exp(-pow((o.y/hoch-(1.-G.z)*0.-O.y*1.3-max(0.,(1.-abs(2.*G.z-1.)))*1.0)*9.,2.))*sin(3.14159*G.z);
float inn=1.-O.y,gl=.105+.05*(1.-o.y/hoch);vec3 k=vec3(.62,.80,1.)*gl*mix(1.,.85,O.y)+(vec3(.44,.80,1.)*i*1.15+vec3(.93,.98,1.)*max(i-.7,0.)*.8)*inn*inn+vec3(.44,.80,1.)*zug*.6;k+=vec3(.30,.62,1.)*exp(d*22.)*.10*inn;
f=vec4(k*G.w,.42*G.w)*da;}`,
 /* weicher Schimmer: verkleinern und wieder aufziehen */
 KLEINF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 f;void main(){vec2 u=gl_FragCoord.xy/R.xy,o=.5/R.xy;vec4 k=texture(S,u)*4.;for(int i=0;i<4;i++)k+=texture(S,u+o*(4.*vec2(i&1,i>>1)-2.));f=k/8.;}`,
 GROSSF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 f;void main(){vec2 u=gl_FragCoord.xy/R.xy,o=1.1*R.zw;vec4 k=texture(S,u)*4.;k+=(texture(S,u+vec2(o.x,0.))+texture(S,u-vec2(o.x,0.))+texture(S,u+vec2(0.,o.y))+texture(S,u-vec2(0.,o.y)))*2.;k+=texture(S,u+o)+texture(S,u-o)+texture(S,u+vec2(o.x,-o.y))+texture(S,u+vec2(-o.x,o.y));f=k/16.;}`,
 /* der Grund: Schwarz mit einem Hauch Blau, darauf der Schimmer aller Punkte */
 GRUNDF=KOPF+`uniform sampler2D S;uniform vec4 E,Q,N;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/R.xy,m=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y);vec3 k=texture(S,u).rgb*.85+vec3(.004,.011,.024)*exp(-dot(m,m)*7.)*(1.-T.w);
 /* der Projektor wie auf der Seite: heller Fleck am Boden, darüber der Lichtkegel. E: Kern, Kegel, Streif, Größe. Q: Ort und Maß des Projektors. */
 vec2 b=(gl_FragCoord.xy-Q.xy)/Q.z,c=vec2(gl_FragCoord.x-C.x,gl_FragCoord.y-R.y+C.y)/C.z;if(E.y>0.){float y=max(b.y,0.),w=.10+.62*y;k+=E.y*(vec3(.10,.27,.72)*exp(-b.x*b.x/(w*w))*exp(-y*1.05)*smoothstep(-.012,.03,b.y)*.62+vec3(.62,.86,1.)*exp(-b.x*b.x*7.-b.y*b.y*1500.)*.95+vec3(.10,.30,.80)*exp(-b.x*b.x*1.1-b.y*b.y*26.)*.28);}
 /* das Licht im Kern */
 float l=length(c)/E.w;k+=E.x*(vec3(.93,.98,1.)*exp(-l*l*26.)*1.5+vec3(.44,.80,1.)*exp(-l*4.6)*.55+vec3(.10,.31,.84)*exp(-l*1.5)*.22)+E.z*vec3(.30,.62,1.)*(exp(-abs(c.y)*34.)*.40+exp(-abs(c.y)*7.)*.05)*exp(-abs(c.x)*.55);
 /* die Lufthülle der Erde, oben links am hellsten */
 if(N.y>0.){float r=N.w,x=l*E.w,s=.55+.45*dot(c/max(x,1e-3),vec2(-.55,.83));k+=N.y*(x<r?vec3(.010,.034,.085)+vec3(.12,.36,.88)*exp((x-r)*7.)*.42*s:vec3(.12,.36,.88)*(exp((r-x)*9.)*.40+exp((r-x)*2.6)*.09)*s);}
 k=1.-exp(-k);k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;o=vec4(max(k,0.),max(1.-R.w,max(k.r,max(k.g,k.b))));}`;
 const HABE=[],hab=(art,o)=>{HABE.push([art,o]);return o},loese=()=>{for(const[art,o]of HABE)g['delete'+art](o);g.getExtension('WEBGL_lose_context')?.loseContext()};
 /* erst alle Schattierer übersetzen lassen, dann fragen, ob es ging: So arbeitet die Karte an allen zugleich */
 const bau=(v,q)=>{const p=hab('Program',g.createProgram()),l=[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,q]].map(([a,t])=>{const s=hab('Shader',g.createShader(a));g.shaderSource(s,t);g.compileShader(s);g.attachShader(p,s);return s});for(const[n,i]of[['p',0],['a',v===SCHWARMV?0:1],['b',v===SCHWARMV?1:2],['c',v===SCHWARMV?2:3],['d',v===SCHWARMV?3:4]])g.bindAttribLocation(p,i,n);g.linkProgram(p);return{p,l,u:{}}},
  fertig=({p,l,u})=>{if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error('Auftakt: '+l.map(s=>g.getShaderInfoLog(s)).join(' ')+g.getProgramInfoLog(p));for(let i=g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i--;){const n=g.getActiveUniform(p,i).name;u[n]=g.getUniformLocation(p,n)}g.useProgram(p);['S','H','Z'].forEach((n,i)=>u[n]&&g.uniform1i(u[n],i))};
 const schwarm=bau(SCHWARMV,SCHWARMF),ringe=bau(RINGV,RINGF),stadtRinge=bau(RINGSV,RINGF),feldP=bau(FELDV,FELDF),klein=bau(VOLL,KLEINF),gross=bau(VOLL,GROSSF),grund=bau(VOLL,GRUNDF),STK=KOPF+ST.KAMERA,haus=bau(STK+ST.HAUSV,STK+ST.LICHT+ST.HAUSF),tisch=bau(VOLL,STK+ST.LICHT+ST.TISCHF),licht=bau(VOLL,KOPF+ST.LICHTF);
 try{[schwarm,ringe,stadtRinge,feldP,klein,gross,grund,haus,tisch,licht].forEach(fertig)}catch(e){if(!g.isContextLost())console.error(e);loese();return null}
 /* Die Punkte. Jeder hat seinen Platz im Reaktor, in der Kugel, auf der Erde und in der Stadt. Auch die ersten paar Tausend allein ergeben das ganze Bild. */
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
  return[A,B,ST.lichter(n,C),W]};
 const feld=(n,w,b)=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.enableVertexAttribArray(n);g.vertexAttribPointer(n,w,g.FLOAT,false,0,0)},fuell=(b,d)=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,d,g.STATIC_DRAW)},
  va=hab('VertexArray',g.createVertexArray()),vf=hab('VertexArray',g.createVertexArray()),vr=hab('VertexArray',g.createVertexArray()),vk=hab('VertexArray',g.createVertexArray()),P=[0,1,2,3,4,5,6,7,8].map(()=>hab('Buffer',g.createBuffer()));g.bindVertexArray(va);for(let i=0;i<4;i++)feld(i,4,P[i<3?i:8]);g.bindVertexArray(vf);feld(0,2,P[3]);fuell(P[3],new Float32Array([-1,-1,1,-1,-1,1,1,1]));
 /* ein Streifen für alle Ringe und einer für alle Felder, dazu je Stück sechzehn Werte */
 const TEILE=72,RINGE=new Float32Array((AUFTAKTRINGE.length+44)*16),FELDER=new Float32Array(6*16),stueck=(v,streifen,werte,s,w)=>{g.bindVertexArray(v);feld(0,2,streifen);fuell(streifen,s);g.bindBuffer(g.ARRAY_BUFFER,werte);g.bufferData(g.ARRAY_BUFFER,w.byteLength,g.DYNAMIC_DRAW);for(let i=0;i<4;i++){g.enableVertexAttribArray(i+1);g.vertexAttribPointer(i+1,4,g.FLOAT,false,64,i*16);g.vertexAttribDivisor(i+1,1)}};
 stueck(vr,P[4],P[5],new Float32Array(Array.from({length:(TEILE+1)*4},(_,i)=>i%2?(i>>1)%2*2-1:(i>>2)/TEILE)),RINGE);stueck(vk,P[6],P[7],new Float32Array(Array.from({length:18*4},(_,i)=>i%2?(i>>1)%2:(i>>2)/17)),FELDER);
 /* die Häuser: ein Würfel, hundertfach gesetzt; zuerst die Teile des höchsten */
 const KASTEN=ST.kasten(),HAUSZAHL=KASTEN.length/8,TEILZAHL=ST.teile(),vh=hab('VertexArray',g.createVertexArray()),[HW,HI]=[0,1].map(()=>hab('Buffer',g.createBuffer()));g.bindVertexArray(vh);feld(0,4,HW);fuell(HW,ST.wuerfel());fuell(HI,KASTEN);for(let i=0;i<2;i++){g.enableVertexAttribArray(i+1);g.vertexAttribPointer(i+1,4,g.FLOAT,false,32,i*16);g.vertexAttribDivisor(i+1,1)}
 let geladen=0;const lade=n=>{if(n<=geladen)return;geladen=n;raum(n).forEach((d,i)=>fuell(P[i<3?i:8],d))};
 const stoff=(w,h,fein,innen,art,typ,d=null)=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,innen,w,h,0,art,typ,d);for(const[k,v]of[[g.TEXTURE_MIN_FILTER,fein],[g.TEXTURE_MAG_FILTER,fein],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v);return t},
  tuch=(w,h)=>{const t=stoff(w,h,g.LINEAR,g.RGBA16F,g.RGBA,g.HALF_FLOAT),f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);return{t,f,w,h}},/* die Stufe, in der auch die Häuser stehen, braucht Tiefe */mitTiefe=s=>{s.r=g.createRenderbuffer();g.bindRenderbuffer(g.RENDERBUFFER,s.r);g.renderbufferStorage(g.RENDERBUFFER,g.DEPTH_COMPONENT24,s.w,s.h);g.bindFramebuffer(g.FRAMEBUFFER,s.f);g.framebufferRenderbuffer(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.RENDERBUFFER,s.r);return s},frei=s=>{g.deleteTexture(s.t);g.deleteFramebuffer(s.f);if(s.r)g.deleteRenderbuffer(s.r)},
  auf=s=>{g.bindFramebuffer(g.FRAMEBUFFER,s?s.f:null);g.viewport(0,0,s?s.w:leinwand.width,s?s.h:leinwand.height)},nimm=(i,t)=>{g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,t)},
  mit=(p,v)=>{g.useProgram(p.p);for(const n in v)if(p.u[n])g.uniform4f(p.u[n],...v[n])},flaeche=()=>{g.bindVertexArray(vf);g.drawArrays(g.TRIANGLE_STRIP,0,4)};
 /* die Hüllkurve, einmal für den Schattierer und einmal hier */
 const huelle=Float32Array.from(AUFTAKTHUELLE,z=>parseInt(z,36)/35),geschaetzt=huelle.slice(),kurve=hab('Texture',stoff(256,1,g.LINEAR,g.R8,g.RED,g.UNSIGNED_BYTE)),kurveNeu=()=>{nimm(1,kurve);g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.texImage2D(g.TEXTURE_2D,0,g.R8,256,1,0,g.RED,g.UNSIGNED_BYTE,Uint8Array.from(huelle,v=>v*255))},laut=t=>{let s=0;for(let i=0;i<6;i++)s+=huelle[Math.round(klemm((t-i*.05)/AUFTAKTLANG)*255)]||0;return s/6};
 const z=new Float32Array(128*Math.ceil(kn/128)*4),ziel=hab('Texture',stoff(128,z.length/512,g.NEAREST,g.RGBA32F,g.RGBA,g.FLOAT,z));
 const teil=(t,a,b)=>klemm((t-a)/(b-a)),weich=x=>x*x*(3-2*x),zieh=(x,a)=>{x=Math.max(x,0)*a;return 1-(1+x)*Math.exp(-x)},S=AUFTAKTSCHLAG;
 const M=AUF.mass={bilder:0,zeiten:[],D:0};let W=0,H=0,D=0,fein=1,zahl=0,stufe=0,karg=false,zuvor=0,summe=0,laengst=0,menge=-1,fort=false,STUFEN=[];
 const messe=neu=>{const w=innerWidth,h=innerHeight;if(w===W&&h===H&&!neu)return;W=w;H=h;D=karg?2**(1-stufe):Math.min(devicePixelRatio||1,2)*fein;while(W*H*D*D>5.2e6)D*=.95;M.D=D;leinwand.width=Math.round(W*D);leinwand.height=Math.round(H*D);
  STUFEN.forEach(frei);STUFEN=[];let l=Math.sqrt((karg?2.6e4:2.4e5)/(W*H)),x=Math.round(W*l),y=Math.round(H*l);for(let i=0;i<(karg?3:6)&&Math.min(x,y)>4;i++,x=Math.ceil(x/2),y=Math.ceil(y/2))STUFEN.push(i?tuch(x,y):mitTiefe(tuch(x,y)));};
 const setz=s=>{stufe=M.stufe=s;karg=s>0;zahl=karg?KARG*2**(1-s):VIELE;lade(zahl);messe(true)};
 leinwand.addEventListener('webglcontextlost',e=>{e.preventDefault();fort=true});
 /* Wohin die Kamera mit jedem Akt zieht: x, y, z, Schwenk, Neigung, Rollen */
 const ERDR=1.34,FAHRT=[[0,-.10,6.7,0,0,0],[0,-.12,4.75,.16,.05,.05],[0,.02,6.35,-.20,-.04,-.03],[0,-.02,5.35,.05,.02,-.02]],WANN=[[S[0],2.6],[S[1],3.4],[S[2],3.2]],
  /* in der Pause stürzt sie auf die Erde zu, dorthin, wo L.E.O. zu Hause ist */
  sturz=t=>teil(t,AUFTAKTSOG-.06,WECHSEL),erdBei=t=>weich(teil(t,S[2],S[2]+.62)),erdDreh=t=>-.24-3.1*Math.exp(-Math.max(0,t-S[2])*2.1)+.05*(t-S[2]),
  kamera=t=>{let k=FAHRT[0];WANN.forEach(([s,v],i)=>{if(t>s){const e=zieh(t-s,v);k=k.map((x,j)=>x+(FAHRT[i+1][j]-FAHRT[i][j])*e)}});k=[...k];const u=sturz(t);if(u>0){const p=auftaktRichtung(AUFTAKTZIELE[0]),w=erdDreh(t),e=weich(Math.min(1,u*1.25)),x=p[0]*Math.cos(w)+p[2]*Math.sin(w),z=p[2]*Math.cos(w)-p[0]*Math.sin(w),y=Math.cos(.52)*p[1]-Math.sin(.52)*z;k[0]+=(x*ERDR-k[0])*e;k[1]+=(y*ERDR-k[1])*e;k[2]+=(ERDR+.10-k[2])*u**1.45;for(let i=3;i<6;i++)k[i]*=1-e;k[5]+=.5*u*u}return k};
 const aus=x=>1-(1-klemm(x))**4,schlag=(t,s,ab)=>t<s?0:Math.min(1,(t-s)/.03)*Math.exp(-(t-s)*ab),ACHTEL=.27,E=2.18;
 /* Lage und Licht aller Ringe zur Zeit t */
 const ringLage=(t,warte)=>{const u=warte?0:sturz(t),erd=weich(klemm((t-S[2]+.04)/.70)),quer=weich(klemm((t-S[1]+.04)/.62));let n=0;
  const setz=(r,b,a,l,z,ax,k,h,art,nn,v,saat,bl,kopf,ri,mit=0)=>{if(h<.004||r<=0||n*16>=RINGE.length)return;RINGE.set([r,b,((a%1)+1)%1*U2,Math.min(l,1)*U2+(l>=1?.001:0),z,ax,k,h,art,nn,v,saat,bl,kopf,mit,ri],n++*16)};
  /* die zwei gepunkteten Ringe des Projektors, wie auf der Seite */
  const pr=warte?.55+.12*Math.sin(t*1.5):teil(t,.02,.5)*(.75+.6*laut(t))*(1-teil(u,0,.3));if(pr>0){const da=warte?1:aus(teil(t,.02,.62));setz(.70,.0050,t*.02,da,-.80,0,-1.43,pr*.9,3,96,0,0,0,da<1?1:0,2);setz(.52,.0042,-t*.03,da,-.80,0,-1.43,pr*.6,3,66,0,0,0,0,-2)}
  if(warte||u>=1)return n;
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
  /* beim Sturz ziehen sich Zielringe auf den Ort zusammen, rasten ein und bleiben hinter der Kamera zurück */
  if(u>0)for(let i=0;i<7;i++){const x=t-AUFTAKTSOG-i*.07;if(x<0)continue;const e=aus(x/.34),z=(ERDR+.06+i*i*.085+i*.10)/E,r=.30+.035*i+(1-e)*(1.1+.3*i),h=(.35+.75*e+1.1*Math.exp(-Math.max(0,x-.16)*9))*Math.min(1,x/.08),v=i%2?1:-1,w=i*.21+v*(1-e)*.45+v*t*.05,zr=(r,b,a,l,art,n,h)=>setz(r,b,a,l,z,0,0,h,art,n,.6,i*9,.25*e,0,2,1);const d=.45+.55*klemm((kamera(t)[2]-z*E)/2.4);zr(r,.0024*d,0,1,0,0,h);zr(r+.040,.013,w,1,1,120,h*.8);for(let j=0;j<3;j++)zr(r+.078,i%3?.010:.004*d,w+j/3,.16,i%3?4:0,i%3?150:0,h)}
  /* die Druckwelle der ersten drei Anschläge */
  for(let i=0;i<3;i++){const x=t-S[i];if(x<0||x>.9)continue;setz([.12,.55,.62][i]+[1.5,1.5,1.3][i]*aus(x/.9),.0022+.010*x,0,1,0,0,0,.85*(1-x/.9)**2.4,0,0,0,0,.2,0,2)}
  return n},
 /* Die Ringe um den Tisch, um das höchste Haus und im Reaktor. Maße in Blöcken, jeder kommt mit seinem Schlag. */
 stadtRingLage=t=>{let n=0;const ab=1-weich(teil(t,AUFTAKTZERFALL-.02,AUFTAKTZERFALL+.34)),an=(i,d=.45)=>aus((t-S[i]+.03)/d),blitz=i=>t<S[i]?0:Math.exp(-(t-S[i])*6),ton=.72+.42*laut(t),zu=weich(teil(t,ST.ZUEND-.05,ST.ZUEND+.9));let raste=0;for(let i=8;i<20;i++)raste+=aus((t-S[i]+.01)/.3);
  const setz=(r,b,a,l,y,h,art=0,nn=0,o={})=>{h*=ab;if(h<.004||r<=0||n*16>=RINGE.length)return;RINGE.set([r/8,b/8,((a%1)+1)%1*U2,Math.min(l,1)*U2+(l>=1?.001:0),0,o.ax||0,o.kipp||0,h,art,nn,o.voll??.5,o.saat||0,o.bl||0,o.kopf||0,y,1],n++*16)};
  /* der Rand des Tisches: Skalen, Platten und Lichtspuren, von innen nach außen */
  for(const[i,r,b,art,nn,l,k,v,h,voll]of[[6,13.22,.030,0,0,1,1,0,1.25],[6,13.62,.20,1,360,1,1,.006,1],[6,13.98,.010,0,0,1,1,0,.7],[7,14.55,.26,4,300,.21,4,.018,.95],[7,15.12,.045,2,120,1,1,-.022,1,.62],[8,15.75,.20,5,300,.36,2,.020,1],[8,16.35,.014,0,0,1,1,0,.75],[9,16.9,.14,1,240,1,1,-.010,.8],[10,17.7,.055,3,144,1,1,.012,.85],[11,18.7,.10,4,0,.10,6,-.016,.8],[12,19.5,.012,0,0,1,1,0,.5],[13,20.6,.05,2,90,1,1,.016,.55,.4]]){const e=an(i);if(e<=0)continue;for(let j=0;j<k;j++)setz(r+(1-e)*5,b,j/k+v*t+raste*.009*Math.sign(v)+(1-e)*.12,l>=1?Math.max(.02,e):l*e,-.02,h*e*(ton*1.35+1.3*blitz(i))*(.9+.25*zu),art,nn,{voll,saat:r*7+j,bl:.6*blitz(i),kopf:l>=1&&e<.98&&art!==1&&art!==3?1:0})}
  /* Reifen um das höchste Haus: Sie steigen aus dem Tisch, jeder bis auf seine Höhe, und drehen sich gegeneinander */
  for(const[i,r,y,b,art,nn,l,k,v,h]of[[9,2.55,1.5,.085,4,110,.25,3,.11,.9],[9,2.75,1.5,.012,0,0,1,1,0,.7],[10,2.15,3.55,.10,1,120,1,1,-.06,.9],[11,2.45,5.3,.018,0,0,1,1,0,.9],[11,2.62,5.3,.05,2,64,1,1,.10,1],[12,3.3,4.2,.07,5,120,.34,2,-.13,.9],[13,1.75,7.4,.075,4,80,.19,4,-.15,.95],[14,1.5,9.0,.07,1,96,1,1,.09,.9],[14,2.9,8.2,.014,0,0,.62,1,.16,.9]]){const e=an(i,.55);if(e<=0)continue;for(let j=0;j<k;j++)setz(r+(1-e)*1.6,b,j/k+v*t+raste*.03*Math.sign(v),l>=1?Math.max(.02,e):l*e,y*e,h*Math.min(1,e*1.4)*(ton*1.3+1.2*blitz(i)),art,nn,{voll:.6,saat:r*5+j,bl:.5*blitz(i)})}
  /* wo ein Teil einrastet, läuft in seiner Höhe ein Ring nach außen */
  [[8,.3,1.3],[9,2.0,.9],[10,3.2,1.2],[11,5.0,.8],[12,6.2,1.0],[13,7.8,.7],[14,9.9,.6],[15,ST.HOCH,1.2],[16,12.2,.4]].forEach(([i,y,r0])=>{const x=(t-S[i])/.62;if(x>=0&&x<1)setz(r0+4.2*aus(x),.024+.02*x,0,1,y,1.25*(1-x)**2,0,0,{bl:.4})});
  /* Der Reaktor: Zehn Spulen kommen von allen Seiten und schließen sich zum Ring, Reifen kreisen darum; wenn er zündet, legen sie sich flach und weiten sich */
  const H0=ST.HOCH,kraft=ton*(.95+.75*zu)+1.8*blitz(17);for(let j=0;j<10;j++){const u=klemm((t-S[15]+.42-j*.012)/.42),e=u**1.6;if(u>0)setz(.98+(1-e)*6,.20,j/10+.012+.05*t+(1-e)*.35,.076,H0+(1-e)*(j%2?1.6:-1.2),Math.min(1,u*3)*(kraft+1.4*blitz(15)),4,90,{saat:j*3,bl:.7*blitz(15)+.3*zu})}
  const e15=an(15,.3),e16=an(16,.4);if(e15>0){setz(.62,.030,0,e15,H0,1.3*kraft,0,0,{bl:.4});setz(1.30,.022,0,e15,H0,1.1*kraft);setz(1.46,.075,-.07*t,1,H0,.9*e15*kraft,1,110);setz(.40,.05,.3*t,1,H0,e15*kraft,2,24,{voll:.6})}
  if(e16>0)for(let i=0;i<3;i++){const flach=zu,r=[1.9,2.2,2.5][i]+flach*[.35,1.25,2.3][i];setz(r+(1-e16)*3,[.020,.055,.030][i],[.2,-.16,.12][i]*t,[1,.7,1][i]*e16,H0,e16*(kraft*.8),[0,4,0][i],[0,150,0][i],{ax:t*[1.1,-.8,.6][i]+i*2.1,kipp:[1.25,.95,1.45][i]*(1-flach),saat:i*11,bl:.2})}
  /* zwei Druckwellen, wenn er zündet, und eine zu jedem Schlag danach */
  for(const[s,r1,m]of[[S[17],15,1.6],[S[17]+.13,11,.9],[S[18],9,.9],[S[19],9,.9]]){const x=(t-s)/.85;if(x>=0&&x<1)setz(1.2+r1*aus(x),.028+.035*x,0,1,H0,m*(1-x)**2,0,0,{bl:.5})}
  return n},
 maleRinge=(v,n,scharf)=>{if(!n)return;mit(ringe,{...v,G:[scharf,0,0,0]});g.bindVertexArray(vr);g.drawArraysInstanced(g.TRIANGLE_STRIP,0,(TEILE+1)*2,n)},
 maleStadtRinge=(v,n,scharf)=>{if(!n)return;const fern=Math.hypot(v.F[0],v.F[1]-4,v.F[2]);mit(stadtRinge,{...v,G:[scharf,0,0,0],N:[0,0,0,0],K:[0,0,0,0],U:[fern/v.F[3]/8,fern,0,0]});g.bindVertexArray(vr);g.drawArraysInstanced(g.TRIANGLE_STRIP,0,(TEILE+1)*2,n)};
 /* Die Felder: Wo sie auf der Seite stehen, sagt die Seite. Hier schweben sie links und rechts der Kugel, auf dem Handy darüber und darunter. */
 const INHALT={chat:0,kalender:1,heute:2,ton:3,meldungen:4};let plaetze=null;
 const felderDa=()=>{if(plaetze&&plaetze.W===W&&plaetze.H===H)return plaetze;const L=[];for(const k in INHALT){const e=document.querySelector('.sk-'+k),r=e?.getBoundingClientRect();if(!r||r.width<60||r.height<40||r.bottom<20||r.top>H-20||getComputedStyle(e).display==='none')continue;L.push({art:INHALT[k],x:r.left+r.width/2,y:r.top+r.height/2,b:r.width,h:r.height,rund:parseFloat(getComputedStyle(e).borderTopLeftRadius)||22})}L.W=W;L.H=H;return plaetze=L},
 feldLage=(t,o)=>{const L=t<S[1]-.1||t>AUFTAKTZERFALL+.78||t>WECHSEL-.1&&t<S[9]-.05?[]:felderDa(),hb=W/2/o.h,breitB=W>H*1.05;let n=0;const mass=f=>{const m=breitB?.66:Math.min(.5,hb*.80*o.h/f.b),b=f.b/o.h*m;return[m,b,Math.min(f.h/o.h*m,b*(f.art===3?.42:.82))]};L.forEach((f,i)=>{const spaet=t>=WECHSEL,da=aus((t-(spaet?S[9]-.04:S[1]+.10)-i*ACHTEL*.5)/.42);if(da<=0)return;const li=f.x<W/2-4,seit=breitB?(li?-1:1):(i%2?1:-1),vor=spaet?0:sturz(t),land=weich(teil(t,AUFTAKTZERFALL-.02+i*.03,AUFTAKTZERFALL+.40+i*.03)),reihe=L.filter(q=>(q.x<W/2-4)===li),[m,b,h]=mass(f),luft=.17,stapel=reihe.reduce((a,q)=>a+mass(q)[2]+luft,-luft),ueber=reihe.slice(0,reihe.indexOf(f)).reduce((a,q)=>a+mass(q)[2]+luft,0);
   let x,y,z,w;if(breitB){x=seit*(Math.min(2.52,hb-b*.5-.12)-(hb<3.6?(spaet?.10:.32)*erdBei(t):0))+seit*.08*Math.sin(i*2.1);y=stapel/2-ueber-h/2+.05;z=.22*Math.cos(i*2.7);w=seit*.58}else{x=(i%2?1:-1)*hb*.46;y=i<2?1.85+h/2:-2.15-h/2-(i>3?h+luft:0);z=-.1;w=(i%2?1:-1)*.24}
   y+=.035*Math.sin(t*1.7+i*1.9);x+=seit*(1-da)*.9;z+=(1-da)*1.2;/* um die Erde und um den Tisch rücken sie ein Stück ab; beim Sturz fliegen sie an der Kamera vorbei */z-=.55*erdBei(t)*(1-vor);x*=1+.5*vor*vor;y*=1+.3*vor*vor;z+=5.2*vor**1.7;
   const puls=(spaet?.5:.6)*Math.max(...(spaet?[10,11,12,13,14,15,16,17,18,19]:[3,4,5]).map(i=>schlag(t,S[i],5))),/* hochkant stünden sie am Ende vor dem Reaktor */frei=breitB||!spaet?1:1-weich(teil(t,S[16],S[17]+.3))+weich(teil(t,AUFTAKTZERFALL+.05,AUFTAKTZERFALL+.35)),hell=da*frei*(1+.35*puls)*(1-teil(vor,.35,.75))*(1-weich(teil(t,AUFTAKTZERFALL+.40,AUFTAKTZERFALL+.72)));FELDER.set([x,y,z,w,b,h,klemm(da*1.05),hell,f.x*D,f.y*D,f.b*D,f.h*D,f.art,land,i*7.3+1.7,f.rund/o.h*(m+(1-m)*land)],n++*16)});return n},
 maleFelder=(v,n)=>{if(!n)return;mit(feldP,v);g.bindVertexArray(vk);g.drawArraysInstanced(g.TRIANGLE_STRIP,0,36,n)};
 /* Die Bremse misst im Lauf mit, jeweils über acht Bilder oder eine halbe Sekunde, ein einzelner Aussetzer zählt nicht: über 60 ms je Bild eine Stufe kleiner, auf der kleinsten über 150 ms ist Schluss.
    Dazwischen genügen weniger Punkte und ein etwas gröberes Bild. Der Takt bleibt, denn jedes Bild rechnet allein aus der Zeit. Während die Seite übernimmt, ändert sich nichts mehr. */
 const neuMessen=()=>{summe=laengst=0;menge=-1},bremse=(d,t)=>{if(document.hidden||d>4e3||t>AUFTAKTZERFALL-.2)return neuMessen();if(++menge<1)return;summe+=d;laengst=Math.max(laengst,d);if(menge<8&&(summe-laengst<400||menge<3))return;const m=(summe-laengst)/(menge-1);neuMessen();
  if(m>60){if(stufe<3)setz(stufe+1);else if(m>150)stufe=4;if(ohneChip)auftaktStufe=stufe}else if(m>21&&zahl>6e3)zahl=Math.max(6e3,Math.round(zahl*.66));if(m>26&&stufe<1&&fein>.5){fein*=.8;messe(true)}};
 const mal=(t,warte)=>{if(fort)return;messe();const jetzt=performance.now();if(zuvor){const d=jetzt-zuvor;M.bilder++;M.zeiten.push(d);bremse(d,warte?0:t);if(stufe>3){M.stufe=4;return false}}zuvor=jetzt;
  const o=ort(),zeit=warte?0:t,stadt=zeit>=WECHSEL,k=kamera(Math.min(zeit,WECHSEL)),atem=Math.sin((warte?t:t+2)*1.55),Z=teil(t,AUFTAKTZERFALL,AUFTAKTZERFALL+.42),offen=weich(teil(t,AUFTAKTZERFALL-.02,AUFTAKTZERFALL+.50));
  /* jeder Anschlag gibt der Kamera einen kleinen Ruck */
  const ruck=warte?0:[.9,1,.8,.35,.35,.45].reduce((a,w,i)=>a+w*schlag(t,S[i],4.5),0),u=warte?0:sturz(t);if(!warte){const frei=1-u;k[2]-=.10*ruck*frei;k[3]+=(.10*Math.sin(t*.9)+.05*Math.min(t-S[0],S[2]-S[0])*(1-erdBei(t)))*frei*(t>S[0]?1:0);k[4]+=.05*Math.sin(t*1.3)*frei;k[0]+=Math.sin(t*91)*ruck*.006;k[1]+=Math.cos(t*77)*ruck*.006}
  const fokus=k[2]-ERDR*.9*u,kern={x:KERN.x||W/2,y:KERN.y||H*.46},kipp=-(1.10+(.26-1.10)*weich(klemm((t-S[1]+.04)/.62))),dreh=(a,b,w)=>[Math.cos(w)*a-Math.sin(w)*b,Math.sin(w)*a+Math.cos(w)*b],fuss=(()=>{const[y,z]=dreh(-1.72,0,k[4]),[x,y2]=dreh(0,y,k[5]),m=6/Math.max(.5,k[2]-z);return{x:(o.x+(x-k[0])*o.h*m)*D,y:(o.y-(y2-k[1])*o.h*m)*D,m:o.h*D*m}})(),erd=warte?0:erdBei(t),
   glut=warte?0:teil(t,S[0]-.02,S[0]+.03)*(.52+.62*laut(t)+1.2*schlag(t,S[0],5)+.8*schlag(t,S[1],5))*(1-.93*erd),kegel=(warte?.42+.06*atem:teil(t,.02,.45)*(.55+.7*laut(t)+.5*schlag(t,S[0],4)))*(1-teil(u,0,.4)),
   v={R:[leinwand.width,leinwand.height,D,(VIELE/zahl)**.36],C:[o.x*D,o.y*D,o.h*D,0],T:[zeit,laut(t),0,Z],K:[k[0],k[1],k[2],Math.max(.12,fokus)],B:[k[3],k[4],k[5],atem],P:[AUFTAKTZERFALL,1-weich(teil(t,AUFTAKTZERFALL+.62,AUFTAKTZERFALL+.81)),kn,0],L:[warte?-1.1:kipp,0,0,0],U:[0,0,0,0],E:[glut,kegel,.42*ruck*(1-Z),.62+.30*teil(t,S[0],S[1])],N:[ERDR,erd*(1-weich(teil(t,ST.WECHSEL-.40,ST.WECHSEL-.02))),erdDreh(t),ERDR*6/Math.sqrt(Math.max(.02,k[2]*k[2]-ERDR*ERDR))],Q:[fuss.x,leinwand.height-fuss.y,fuss.m,0]};
  /* Die Kamera der Stadt. Ihre Mitte ist die des Bildschirms und wandert am Ende dorthin, wo der Kern der Seite steht. */
  v.C1=v.C;v.W=[-1,-1,-1,0];if(zeit>ST.WECHSEL-ST.VOR-.02){const q=ST.flug(t,W<H),r=[6,7,8,9,10,11,12,13,14,15,16,17,18,19].reduce((a,i)=>a+([.5,.3,1.3,.8,.5,.5,.8,.7,.5,.7,.4,1.5,.5,.5][i-6])*schlag(t,S[i],7),0),hoch=weich(teil(t,S[17],S[19])),cw=Math.cos(q.w),sw=Math.sin(q.w),cn=Math.cos(q.n),sn=Math.sin(q.n),mi=weich(teil(t,S[17],AUFTAKTZERFALL-.1)),breit=Math.max(W,H*.92),alter=S.slice(6,20).filter(s=>s<=t).slice(-3).reverse().map(s=>t-s);
   const c=[(W/2+(kern.x-W/2)*mi+Math.sin(t*83)*r*2.4)*D,(H*.5+(kern.y-H*.5)*mi+Math.cos(t*71)*r*2.4)*D,o.h*D,0];if(stadt)v.C=c;v.CS=c;v.F=[q.x,q.y,q.z,breit*D*q.f*(1+.030*r*(1-.6*hoch))];v.X=[cw,0,-sw,0];v.Y=[-sw*sn,cn,-cw*sn,0];v.V=[sw*cn,sn,cw*cn,0];v.W=[alter[0]??-1,alter[1]??-1,alter[2]??-1,ST.weite(t)]}
  v.O=[zeit,laut(t),weich(teil(t,AUFTAKTZERFALL+.03,AUFTAKTZERFALL+.50)),offen];
  if(zeit>AUFTAKTZERFALL){KERN.orte(z,kn);nimm(2,ziel);g.texSubImage2D(g.TEXTURE_2D,0,0,0,128,z.length/512,g.RGBA,g.FLOAT,z)}else nimm(2,ziel);nimm(1,kurve);const nr=stadt?stadtRingLage(t):ringLage(t,warte),nf=warte?0:feldLage(t,o);if(nr){g.bindBuffer(g.ARRAY_BUFFER,P[5]);g.bufferSubData(g.ARRAY_BUFFER,0,RINGE.subarray(0,nr*16))}if(nf){g.bindBuffer(g.ARRAY_BUFFER,P[7]);g.bufferSubData(g.ARRAY_BUFFER,0,FELDER.subarray(0,nf*16))}
  const punkte=v=>{mit(schwarm,v.CS?{...v,C:v.CS}:v);g.bindVertexArray(va);g.drawArrays(g.POINTS,0,zeit<S[0]?3:zahl)},
   /* Die Stadt: erst der Raum mit dem Tisch, dann die Häuser, darüber, durchsichtig, die Zeichnung der Teile, die noch fehlen */
   stadtMalen=(v,schimmer)=>{const bau=(z,n)=>{mit(haus,{...v,G:[z,schimmer,karg?1.7:1,0]});g.bindVertexArray(vh);g.drawArraysInstanced(g.TRIANGLES,0,30,n)};g.depthMask(true);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);g.disable(g.BLEND);g.disable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);mit(tisch,{...v,G:[0,schimmer,karg?1.7:1,0]});flaeche();if(v.O[2]>=1)return g.depthMask(false);g.enable(g.DEPTH_TEST);bau(0,HAUSZAHL);g.depthMask(false);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);if(v.O[0]<S[16])bau(1,TEILZAHL);if(!karg){g.depthFunc(g.GREATER);bau(2,HAUSZAHL);g.depthFunc(g.LEQUAL)}};
  /* erst klein: daraus wird der Schimmer */
  if(!karg){const s=STUFEN[0],f=s.w/leinwand.width,kl={...v,R:[s.w,s.h,D*f,v.R[3]],C:v.C.map(x=>x*f),C1:v.C1.map(x=>x*f)};if(v.CS){kl.CS=v.CS.map(x=>x*f);kl.F=[...v.F.slice(0,3),v.F[3]*f]}g.disable(g.BLEND);auf(s);if(stadt){nimm(0,kurve);stadtMalen(kl,0)}else{g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT)}g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);if(nr)(stadt?maleStadtRinge:maleRinge)(kl,nr,0);punkte(kl);g.disable(g.DEPTH_TEST);
   g.disable(g.BLEND);for(let i=1;i<STUFEN.length;i++){auf(STUFEN[i]);nimm(0,STUFEN[i-1].t);mit(klein,{R:[STUFEN[i].w,STUFEN[i].h,0,0]});flaeche()}
   g.enable(g.BLEND);g.blendColor(.72,.80,.90,1);g.blendFunc(g.CONSTANT_COLOR,g.CONSTANT_COLOR);for(let i=STUFEN.length-2;i>=0;i--){const b=STUFEN[i+1];auf(STUFEN[i]);nimm(0,b.t);mit(gross,{R:[STUFEN[i].w,STUFEN[i].h,1/b.w,1/b.h]});flaeche()}}
  /* dann das scharfe Bild */
  const voll=[leinwand.width,leinwand.height,D,offen];auf(null);nimm(0,STUFEN[0].t);if(stadt)stadtMalen({...v,R:voll},karg?0:.42);else if(karg){g.clearColor(0,0,0,1-offen);g.clear(g.COLOR_BUFFER_BIT)}else{g.disable(g.BLEND);mit(grund,{...v,R:voll});flaeche()}
  g.enable(g.BLEND);if(!stadt){g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);maleFelder(v,nf)}g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);(stadt?maleStadtRinge:maleRinge)(v,nr,1);punkte(v);g.disable(g.DEPTH_TEST);
  /* zuletzt der Lichtstrom des Sturzes und das Licht des Reaktors; aus ihm wird am Ende der Kern der Seite */
  const brennt=teil(t,ST.ZUEND-.03,ST.ZUEND+.05),kernlicht=stadt?(.30*weich(teil(t,S[15]-.05,S[15]+.1))*(.7+.6*laut(t))+brennt*(.45+.35*laut(t)+1.3*schlag(t,ST.ZUEND,3.2)+.5*schlag(t,S[18],6)+.5*schlag(t,S[19],6)))*(1-weich(teil(t,AUFTAKTZERFALL+.25,AUFTAKTZERFALL+.72))):0;g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);if(!warte&&zeit>AUFTAKTSOG&&zeit<S[6]+.9||kernlicht>0){let ex=kern.x*D,ey=kern.y*D,gross=o.h*D;if(stadt){const p=ST.SPITZE.map((x,i)=>x-v.F[i]),auf=a=>a[0]*p[0]+a[1]*p[1]+a[2]*p[2],q=Math.max(auf(v.V),.5),m=weich(teil(t,AUFTAKTZERFALL-.1,AUFTAKTZERFALL+.25));ex+=(v.C[0]+auf(v.X)*v.F[3]/q-ex)*(1-m);ey+=(v.C[1]-auf(v.Y)*v.F[3]/q-ey)*(1-m);gross+=(Math.min(o.h*D*1.4,v.F[3]/q*3.1)-gross)*(1-m)}
   mit(licht,{R:voll,C:v.C,T:[zeit,0,brennt*(.10+.9*schlag(t,ST.ZUEND,2.6))*(1-weich(teil(t,S[18],S[19]))),0],O:v.O,E:[ex,ey,gross,kernlicht]});flaeche()}
  if(stadt&&nf){v.C=[o.x*D,o.y*D,o.h*D,0];v.K=[0,0,6,6];v.B=[0,0,0,atem];maleFelder(v,nf)}};
 kurveNeu();
 /* Vorher messen, was der Rechner schafft. Ein Schattierer ist erst fertig, wenn er einmal gemalt hat: Das erste Bild zählt nicht. */
 const probe=t=>{const a=performance.now();mal(t);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4));const d=performance.now()-a;M.probe.push(d);return d},
  info=g.getExtension('WEBGL_debug_renderer_info'),ohneChip=/swiftshader|llvmpipe|softpipe|basic render|software/i.test(info?g.getParameter(info.UNMASKED_RENDERER_WEBGL):'');M.probe=[];M.ohneChip=ohneChip;
 if(!ohneChip||auftaktStufe<4){setz(ohneChip?auftaktStufe:1);probe(15);let d=probe(15);if(!ohneChip&&d<16){setz(0);probe(AUFTAKTZERFALL+.18);probe(7.4);d=probe(15);if(d>90)setz(1);else if(d>22){fein=.75;messe(true);if(d>30)zahl=VIELE*.45}}else{while(d>60&&stufe<3){setz(stufe+1);d=probe(15)}if(d>150)stufe=4}if(ohneChip)auftaktStufe=stufe}else stufe=4;
 const weg=()=>{if(HABE.length){STUFEN.forEach(frei);loese();HABE.length=0}fort=true;leinwand.remove()};if(fort||stufe>3){weg();AUF.mass=null;return null}
 zuvor=0;mal(0);zuvor=M.bilder=0;neuMessen();M.zeiten=[];
 return{mal,weg,/* die Lautstärke der Aufnahme, die wirklich läuft */klang(b){const n=Math.round(b.sampleRate*AUFTAKTLANG/256),d=b.getChannelData(0),w=Array.from({length:256},(_,i)=>{let s=0;for(let k=i*n;k<(i+1)*n;k+=2)s+=(d[k]||0)**2;return Math.sqrt(s)});/* endet die Aufnahme früher, gilt danach die geschätzte Kurve */const da=Math.floor(d.length/n);huelle.set(auftaktPegel(w).map((v,i)=>i<da?v:geschaetzt[i]));if(!fort)kurveNeu()}}}
/* Für Rechner, denen das große Bild zu schwer ist: dieselbe Folge in klein, auf einer gewöhnlichen Zeichenfläche. Ein paar Hundert Punkte und Ringe; auch damit ist es nie schwarz. */
function auftaktSchlicht(leinwand,ort){/* Der Prozessor zeichnet selbst, und die Punkte rechnet die Seite gleich in den Speicher: Ohne Grafikchip kostet jeder einzelne Zeichenbefehl fast eine Millisekunde. Nach jedem Bild wird gewartet, bis es wirklich fertig ist, sonst stauen sich die Bilder und halten die Seite minutenlang an. */const g=leinwand.getContext('2d',{willReadFrequently:true});if(!g)return null;const N=1100,ST=auftaktStadt(),S=AUFTAKTSCHLAG,U=Math.PI*2,teil=(t,a,b)=>klemm((t-a)/(b-a)),weich=x=>x*x*(3-2*x),P=Array.from({length:N},(_,i)=>{const y=1-2*(i+.5)/N,l=i*2.39996323,q=Math.sqrt(1-y*y);return{k:[Math.cos(l)*q,y,Math.sin(l)*q],z:(i*.5698402910)%1}}),LI=ST.umriss(),NS=LI.length/4;
 let W=0,H=0,D=1,zuletzt=-1,pause=.028,B1=null;
 /* ein weiches Quadrat aus Licht, zum schon vorhandenen dazu */
 const male=(x,y,s,r,v,a)=>{const w=B1.width,h=B1.height,D1=B1.data,x0=x-s/2,y0=y-s/2;for(let j=Math.max(0,Math.floor(y0)),je=Math.min(h-1,Math.ceil(y0+s)-1);j<=je;j++){const dy=Math.min(j+1,y0+s)-Math.max(j,y0);for(let i=Math.max(0,Math.floor(x0)),ie=Math.min(w-1,Math.ceil(x0+s)-1);i<=ie;i++){const k=(j*w+i)*4,d=a*255*dy*(Math.min(i+1,x0+s)-Math.max(i,x0));if(d<=0)continue;D1[k]=Math.max(D1[k],r);D1[k+1]=Math.max(D1[k+1],v);D1[k+2]=255;D1[k+3]+=d}}};
 const punkt=(p,t)=>{const a=t*.7,c=Math.cos(a),s=Math.sin(a);return[p.k[0]*c+p.k[2]*s,p.k[1],p.k[2]*c-p.k[0]*s]},
  /* die Stadt auf ihrem Tisch: dieselbe Fahrt und dieselben Schläge wie im großen Bild, nur die Punkte. Liefert, wo der Reaktor steht und wie groß er ist. */
  stadt=(t,o,R,zu)=>{const q=ST.flug(t,W<H),cw=Math.cos(q.w),sw=Math.sin(q.w),cn=Math.cos(q.n),sn=Math.sin(q.n),mi=weich(teil(t,S[17],AUFTAKTZERFALL-.1)),mx=W/2+(o.x-W/2)*mi,my=H/2+(o.y-H/2)*mi,F=Math.max(W,H*.92)*q.f,hoch=.02+[[8,.50],[9,.18],[10,.15],[12,.15]].reduce((a,[i,v])=>a+v*weich(teil(t,S[i],S[i]+.28)),0),weit=ST.weite(t),strom=(t-ST.ZUEND)*19,stoss=Math.max(...S.slice(8,20).map(s=>t<s?0:Math.exp(-(t-s)*5))),
    wo=(x,y,z)=>{x-=q.x;y-=q.y;z-=q.z;const v=sw*cn*x+sn*y+cw*cn*z;return[mx+(cw*x-sw*z)*F/v,my-(-sw*sn*x+cn*y-cw*sn*z)*F/v,v]};
   for(let i=0;i<NS;i++){const k=i*4,art=LI[k+3];let x=LI[k],y=LI[k+1],z=LI[k+2],l=.72,warm=false;if(art===1){const r=Math.sign(z),s=(((y*27+r*t*2.4)%27)+27)%27-13.5;if(Math.abs(z)<1.5)z=s;else{z=x;x=s}y=.03;l=.8;warm=i%4<1}
    const m=Math.hypot(x,z);if(m>weit+(m>ST.TISCH?7*teil(t,S[6],S[9]):0)-.01)continue;if(art===1&&m>strom)continue;
    if(art===4){if(t<S[15])continue;l=t<ST.ZUEND?.6:1}else if(art===0){if(y>0)y*=hoch;l=(m<strom?.85:.62)+.25*stoss}
    else if(art<1){const s=S[Math.round((art-.1)*100)],u=teil(t,s-.5,s);if(u<=0)l=.26;else if(u<1){const w=1-u**1.7,g=m||1;x+=x/g*w*6;z+=z/g*w*6;y+=w*3;warm=true;l=.9}else l=.62+.38*Math.exp(-(t-s)*5)+.15*stoss}
    let[X,Y,v]=wo(x,y,z);if(v<.3)continue;const g=klemm(F/v*.040,1.5,3.8);
    if(zu>0){if(i%5<1&&i<N*5){const[a,c]=punkt(P[i/5],t);X=klemm(X,-W*.1,W*1.1);Y=klemm(Y,-H*.1,H*1.1);X+=(o.x+a*R*.6-X)*zu;Y+=(o.y-c*R*.6-Y)*zu}else l*=1-zu}if(X<0||Y<0||X>W||Y>H)continue;male(X*D,Y*D,g*D,warm?255:120+90*l|0,warm?190:195+40*l|0,l)}
   const[X,Y,v]=wo(...ST.SPITZE);return[X+(o.x-X)*zu,Y+(o.y-Y)*zu,Math.min(R*1.5,F/v*3.2)*(1-zu)+R*1.5*zu]};
 return{weg(){leinwand.remove()},mal(t,warte){if(!warte&&t-zuletzt<pause&&t>=zuletzt)return;const beginn=performance.now();zuletzt=t;const w=innerWidth,h=innerHeight;if(w!==W||h!==H){W=w;H=h;D=Math.min(devicePixelRatio||1,1.5);leinwand.width=w*D;leinwand.height=h*D;B1=g.createImageData(leinwand.width,leinwand.height)}B1.data.fill(0);
  const o=ort(),R=o.h*1.05,inStadt=!warte&&t>=ST.WECHSEL,u=warte?0:teil(t,AUFTAKTSOG-.06,ST.WECHSEL),an=warte?0:weich(teil(t,S[0]-.1,S[0]+1.3)),zu=weich(teil(t,AUFTAKTZERFALL,AUFTAKTZERFALL+.6)),puls=warte?.5+.5*Math.sin(t*1.55):S.reduce((a,s)=>a+(t<s?0:Math.exp(-(t-s)*5)),0),gr=an*(1+.06*puls)*(1+5*u*u),licht=1-weich(teil(t,AUFTAKTZERFALL+.3,AUFTAKTZERFALL+.8)),
   glanz=licht*(inStadt?.35*teil(t,S[15],S[15]+.1)+.65*teil(t,ST.ZUEND-.03,ST.ZUEND+.05):1-u),blitz=warte||t<AUFTAKTSOG?0:t<S[6]?teil(t,AUFTAKTSOG+.3,S[6])**5:Math.exp(-(t-S[6])*7);let hx=o.x,hy=o.y,hr=R*1.5;
  if(inStadt)[hx,hy,hr]=stadt(t,o,R,zu);else if(gr>.01)for(const p of P){const[x,y,z]=punkt(p,t),v=.5+.5*klemm(z,-1,1);male((o.x+x*R*gr)*D,(o.y-y*R*gr)*D,(1.3+2.1*v*p.z)*D,150+70*v|0,205+30*v|0,.40+.60*v)}
  for(let i=3,d=B1.data;licht<1&&i<d.length;i+=4)d[i]*=licht;
  g.putImageData(B1,0,0);g.setTransform(D,0,0,D,0,0);g.globalCompositeOperation='lighter';if(glanz>.01){const hof=g.createRadialGradient(hx,hy,0,hx,hy,hr);hof.addColorStop(0,`rgba(200,234,255,${(.55+.45*Math.min(1,puls))*glanz})`);hof.addColorStop(.12,`rgba(101,183,255,${(.30+.25*Math.min(1,puls))*glanz})`);hof.addColorStop(1,'rgba(20,60,160,0)');g.fillStyle=hof;g.fillRect(hx-hr,hy-hr,hr*2,hr*2)}
  if(gr>.01&&!inStadt){g.lineCap='round';for(let i=0;i<5;i++){const a=t*[.5,-.35,.28,-.6,.2][i]+i*1.7,l=[.62,.34,.8,.22,.5][i]*U,r=R*(1.28+.17*i)*(1+3*u*u),d=weich(teil(t,S[0]+i*.27,S[0]+i*.27+.5));if(d<=0)continue;g.strokeStyle=`rgba(101,183,255,${(.42+.45*Math.min(1,puls))*(1-u)})`;g.lineWidth=[1.6,5,1.3,3,1.3][i];g.beginPath();g.arc(o.x,o.y,Math.max(1,r),a,a+l*d);g.stroke()}}
  if(blitz>.01){g.globalCompositeOperation='source-over';g.fillStyle=`rgba(58,112,214,${.9*blitz})`;g.fillRect(0,0,W,H)}
  g.globalCompositeOperation='source-over';g.getImageData(0,0,1,1);/* höchstens ein Drittel der Zeit geht ins Zeichnen */pause=klemm((performance.now()-beginn)*.003,.028,1)}}}
