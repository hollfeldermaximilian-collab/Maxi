/* Lebendiger Hintergrund: die Seite mit ?hintergrund=<Nummer ab 0, von links>&von=<Anzahl>. Dann läuft nur dieser Teil, die ganze übrige Seite bleibt aus.
   Jeder Bildschirm bekommt sein eigenes Motiv: Kern, Seide, Erde, Gebirge, Glas. Um L.E.O., die Erde und das Gebirge ist es still und dunkel, dort zieht kein Licht quer durchs Bild. Nur die Seide besteht selbst aus Lichtfäden, und die Glaskugeln brauchen welche, um etwas zu brechen; zum Nachbarn hin laufen sie aus.
   L.E.O. selbst, der Kern, steht nur auf dem linken Bildschirm, nie auf einem anderen; „Hintergrund wechseln“ schiebt die Motive der übrigen weiter (ion.wand.dreh). Nur wer einen einzigen Bildschirm hat, tauscht damit den Kern selbst.
   Start: Jeder Bildschirm hat seine eigene Animation, alle im Takt des Auftakts. Der Kern sammelt sich aus einer Scheibe, die Seide fächert sich aus einem Faden, die Erde geht auf, das Gebirge wächst aus der Fläche, die Kugeln fallen herein. Zum Schluss kommen die Anzeigen.
   Leo schickt über hintergrund.sag: {art:'leo',z,pegel}, gilt nur links; {art:'holo'…}, das Hologramm der App, es erscheint an der Stelle des Kerns (unten, W.holo); {art:'auftakt',um,weiter}, gilt überall. hintergrund.ruhe hält das Bild an, mit langsam läuft es mit halb so vielen Bildern (auf Akku). Die Anzeigen links, rechts und in der Mitte stehen in wandfelder.js; hier entsteht nur ihr Glas (W.platten). Farben: blaues Licht auf Schwarz, nie Ecken oder Ränder.
   Alle Bewegungen laufen in ganzen Zahlen je zehn Minuten, damit die Zeit ohne Sprung von vorn beginnt und alle Fenster gleich gehen. */
if(/[?&]hintergrund=\d/.test(location.search)){self.__wand=(()=>{
 const EIN=document.currentScript?.nonce||'',Q=new URLSearchParams(location.search),NR=+Q.get('hintergrund')||0,VON=Math.max(1,+Q.get('von')||1),MOTIVE=['kern','seide','erde','gebirge','glas'],T=Math.PI*2,klemm=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
 const lies=(k,v)=>{try{return JSON.parse(localStorage.getItem('ion.'+k))??v}catch{return v}};
 const W={nr:NR,von:VON,z:'ruhe',pegel:0,kraft:0,laut:0,ruhe:false,bilder:0,motiv:'',grund:'',haupt:NR===0,da:1,holo:null,frei:null,s:0,klang:0,mx:0,my:0,mr:.5,platten:[],mit:null};
 document.body.replaceChildren();document.body.removeAttribute('data-z');document.body.dataset.da='1';/* wie die Namen am Hologramm aussehen, steht in der Seite; nur das bleibt */const NAMEN=[];for(const e of document.querySelectorAll('style')){try{for(const r of e.sheet?.cssRules||[])if(/\.marke\b|^@keyframes (?:tropft|kreist|zieht|blitzt?)/.test(r.cssText))NAMEN.push(r.cssText)}catch{}e.remove()}document.head.append(Object.assign(document.createElement('style'),{textContent:'*{box-sizing:border-box}html{color-scheme:dark}html,body{margin:0;height:100%;overflow:hidden;background:#050506;cursor:default}#wand{position:fixed;inset:0;width:100%;height:100%;display:block}'}));
 const c=Object.assign(document.createElement('canvas'),{id:'wand'});document.body.append(c);

 /* Wer steht wo? Links der Kern, dann der Reihe nach. */
 const plan=()=>{const d=Math.abs(lies('wand',{}).dreh|0)%5;return VON===1?[{m:MOTIVE[d],v:0}]:Array.from({length:VON},(_,i)=>i?{m:MOTIVE[1+(i-1+Math.max(0,d-1))%4],v:(i-1)/4|0}:{m:'kern',v:0})};
 /* Die Schläge des Lieds in Sekunden, wie LIEDTAKT im Auftakt der Seite; was diese aus der Aufnahme liest, gilt auch hier. Danach ist alles so, wie es bleibt: W.s steht dann auf 99. */
 const GRUND=[.73,2.89,5.06,6.14,7.17,7.69,9.34,10.17,10.70,11.22,11.77,12.29,12.81,13.34,13.87,14.39,14.92,15.44,15.96,16.48],TAKT=lies('liedtakt',0),SCHLAG=Array.isArray(TAKT)&&TAKT.length===GRUND.length&&TAKT.every((x,i)=>Math.abs(x-GRUND[i])<.3)?TAKT:GRUND,DAUER=18.4;
 /* In der Pause des Lieds hält auch der Schreibtisch den Atem an: Er dunkelt ab und springt mit dem Schlagzeug wieder auf. */
 const pause=s=>{const x=s<9?klemm((s-8.28)/.55):1-klemm((s-10.66)/.12);return 1-.84*x*x*(3-2*x)};
 /* Motive mit Lichtfäden: Höhe der Mitte, Breite, Wellenhöhe, Helligkeit */
 const FAEDEN=104,STROM={seide:[.02,1.05,.3,.5],glas:[0,.84,.24,.6]};

 const KOPF=`#version 300 es
precision highp float;precision highp int;
uniform vec2 R;uniform float w,kraft,laut,nr,vor,an,weite;uniform vec4 P0,P1,P2;
#define T 6.28318530718
/* Farbe eines Lichts: h von tiefem Blau bis Weißblau. */
vec3 blau(float h){return h<.6?mix(vec3(.1,.33,.95),vec3(.36,.72,1.),h/.6):mix(vec3(.36,.72,1.),vec3(.9,.97,1.),clamp((h-.6)/.4,0.,1.));}
vec4 licht(float a,float h){return vec4(blau(h)*a,0.);}
/* Start: an läuft in Sekunden. ein(a,b) blendet zwischen zwei Zeiten auf, fern ist der Abstand von L.E.O. in Bildschirmbreiten. */
const float SCHLAG[20]=float[20](${SCHLAG.map(s=>s.toFixed(2)).join()});
float ein(float a,float b){return an>20.?1.:smoothstep(a,b,an);}
float fern(float u){return abs(nr+u-.5);}
/* zu jedem Schlag ein Lichtstoß, der von L.E.O. wegläuft */
float stoss(float f,float v){if(an>20.)return 0.;float s=0.;for(int i=0;i<20;i++){float t=an-SCHLAG[i];if(t>0.&&t<2.6){float q=(f-t*v)*3.4;s+=exp(-q*q)*(i==8?1.9:i>8?.8:1.)*exp(-t*1.1);}}return s*(1.-ein(17.3,18.3));}
float zuf(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
/* Grund: überall gleich hoch heller, damit die Bildschirme aneinander passen */
vec3 grund(vec2 p){float b=exp(-p.y*p.y*1.5);return vec3(.0165,.017,.021)+vec3(.006,.017,.046)*b*ein(.5,4.6);}
vec4 teil(float u){float b=smoothstep(0.,.36,u),e=smoothstep(.64,1.,u);vec4 a=mix((P0+P1)*.5,P1,b);return mix(a,(P1+P2)*.5,e);}
/* der Strom: s ist der Faden von -.5 bis .5, u der Ort auf diesem Bildschirm */
float faden(float s,float u,vec4 p){float X=nr+u;if(an<20.){float f=fern(u),b=smoothstep(2.1,4.9,an-f*.35);p.y*=mix(.010,1.,b);p.z*=mix(.34,1.,b)*(1.+.75*stoss(f,1.5));}return p.x+p.z*(1.+laut*1.1)*(.62*sin(X*2.3+w*17.)+.34*sin(X*4.9-w*26.+1.3)+.12*sin(X*9.3+w*41.+s*2.))+p.y*s*(.18+.82*cos(X*2.7+w*13.+s*1.9)*cos(X*1.3-w*7.))+p.y*.05*sin(X*11.+s*14.-w*37.);}
`;
 const PROG={
 grund:[`void main(){vec2 q=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(q,0.,1.);}`,
`uniform vec4 K;out vec4 o;void main(){vec2 p=(gl_FragCoord.xy*2.-R)/R.y;vec3 c=grund(p);
 if(K.w>0.){float d=length(p-K.xy)/K.z,g=exp(-d*d*.55)*.5+exp(-d*2.6)*.5;g*=K.w*(1.+kraft*.5)*ein(.73,3.4);c+=mix(vec3(.02,.10,.34),vec3(.12,.38,.80),g)*g*.34;}
 c+=vec3(.05,.17,.42)*stoss(fern(gl_FragCoord.x/R.x),1.5)*exp(-p.y*p.y*.9)*.1;
 o=vec4(c+(zuf(gl_FragCoord.xy+fract(w)*61.)-.5)/255.,1.);}`],
 faden:[`uniform float zahl,segm,dick;uniform vec2 rein;out float d,a,h;void main(){float s=(float(gl_InstanceID)+.5)/zahl-.5,u=float(gl_VertexID/2)/segm*1.04-.02,q=float(gl_VertexID%2)*2.-1.,e=.6/segm;
 vec4 p=teil(clamp(u,0.,1.)),p2=teil(clamp(u+e,0.,1.));float y=faden(s,u,p),y2=faden(s,u+e,p2);vec2 A=vec2(u*R.x,(y*.5+.5)*R.y),B=vec2((u+e)*R.x,(y2*.5+.5)*R.y),n=normalize(vec2(A.y-B.y,B.x-A.x));
 float X=nr+u,rand=exp(-pow(abs(s)*2.15,3.)*2.);a=p.w*rand*(.30+.70*pow(.5+.5*sin(X*3.1+s*7.-w*48.),2.))*(.8+kraft*.6+laut*.8);h=.32+.5*pow(.5+.5*sin(X*2.2-s*5.+w*31.),3.)+laut*.2;
 if(an<20.){/* erst ein einziger Faden, vorn ein heller Kopf, dann fächert er sich auf */float f=fern(u),k=(an-.73)/2.3*weite,b=smoothstep(2.1,4.9,an-f*.35),st=stoss(f,1.5);a*=smoothstep(k,k-.10,f)*mix(.055,1.,b)*(1.+2.6*st);a+=(1.-b)*exp(-pow((f-k)*24.,2.))*.16*step(.73,an);h+=st*.25+(1.-b)*.25;}
 /* hinter den Anzeigen nur ein Hauch: hell ist es allein in der freien Mitte */a*=mix(1.,mix(.16,1.,smoothstep(rein.x-.02,rein.x+.12,u)*smoothstep(rein.y-.02,rein.y+.12,1.-u)),ein(13.,18.));
 float b=dick+1.6;d=q*b;A+=n*q*b;gl_Position=vec4(A/R*2.-1.,0.,1.);}`,
`uniform float dick;in float d,a,h;out vec4 o;void main(){float x=abs(d),k=clamp(dick*.5+.5-x,0.,1.)+.22*exp(-x*x/(dick*dick*.6+.6));o=licht(k*a*vor,h);}`],
 punkt:[`uniform vec4 K;uniform float zahl,gr;out float a,h;void main(){float i=float(gl_VertexID),y=1.-2.*(i+.5)/zahl,r=sqrt(1.-y*y),l=i*2.39996323;vec3 n=vec3(cos(l)*r,y,sin(l)*r);
 float z=zuf(vec2(i,3.1)),v=sin(n.x*3.1+w*61.)*sin(n.y*3.7-w*47.)*sin(n.z*2.9+w*53.),f=sin(n.x*7.3-w*97.+n.y*4.)*sin(n.z*6.1+w*89.);
 float innen=step(z,.22),R0=mix(1.+v*(.03+.09*kraft+.26*laut)+f*(.010+.05*kraft+.16*laut)-.16*pow(zuf(vec2(i,9.4)),3.),.20+z*2.6+v*.05,innen);
 float A=w*9.+n.y*.0,c=cos(A),s=sin(A);n=vec3(n.x*c+n.z*s,n.y,n.z*c-n.x*s);float ne=.32;n=vec3(n.x,n.y*cos(ne)-n.z*sin(ne),n.z*cos(ne)+n.y*sin(ne));vec3 p=n*R0;float da=1.;
 if(an<20.){/* aus einer weiten, drehenden Scheibe zieht er sich zusammen */float v0=zuf(vec2(i,4.6)),e=clamp((an-.80-v0*1.7)/2.7,0.,1.),fl=pow(1.-e,2.6),dw=fl*(2.2+1.6*v0),cd=cos(dw),sd=sin(dw);vec3 q=normalize(vec3(n.x,.001,n.z))*(1.5+3.4*zuf(vec2(i,6.2)));q.y=(zuf(vec2(i,8.8))-.5)*.5;q=vec3(q.x*cd+q.z*sd,q.y,q.z*cd-q.x*sd);q=vec3(q.x,q.y*.92-q.z*.38,q.z*.92+q.y*.38);p=mix(p,q,fl);da=smoothstep(.73+v0*.5,1.6+v0*1.2,an)*(1.+1.4*stoss(length(p.xy)*.25,1.2));}
 float t=1./max(.3,1.-p.z*.22);
 a=mix(.16,1.,smoothstep(-1.,1.,p.z))*(.45+.55*zuf(vec2(i,7.7)))*mix(1.,.5,innen)*(.85+kraft*.3)*da;h=.34+.36*zuf(vec2(i,1.7))+.28*smoothstep(.2,1.2,length(p.xy)*step(0.,p.z))*0.+innen*.22+laut*.15;
 gl_Position=vec4((p.xy*t*K.z+K.xy)*vec2(R.y/R.x,1.),0.,1.);gl_PointSize=gr*(.75+.75*zuf(vec2(i,5.3)))*t*(p.z>0.?1.:.8);}`,
`in float a,h;out vec4 o;void main(){vec2 q=gl_PointCoord*2.-1.;float d=dot(q,q);if(d>1.)discard;o=licht((1.-d)*a*vor,h);}`],
 erde:[`uniform vec4 K;out vec2 p;void main(){vec2 q=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;p=q*1.34;gl_Position=vec4((p*K.z+K.xy)*vec2(R.y/R.x,1.),0.,1.);}`,
`uniform vec4 K;uniform vec2 dreh;uniform vec3 sonne;uniform sampler2D karte;in vec2 p;out vec4 o;void main(){float d=length(p),px=2./(R.y*K.z);
 float hof=exp(-max(d-1.,0.)*7.)*smoothstep(1.34,1.05,d);vec2 seite=normalize(p+1e-5);float oben=acos(clamp(seite.y,-1.,1.))/3.14159265,auf=ein(.9,3.8)*1.35,saum=an>20.?1.:smoothstep(oben-.02,oben+.30,auf),st=stoss(fern(gl_FragCoord.x/R.x),1.5);
 hof*=saum*(1.+1.3*st);
 if(d>1.+px){float g=hof*(.34+.30*clamp(dot(seite,vec2(-.35,.94)),0.,1.));o=vec4(vec3(.10,.36,.95)*g*vor,0.);return;}
 float z=sqrt(max(0.,1.-d*d));vec3 n=vec3(p,z);float cb=cos(dreh.y),sb=sin(dreh.y);vec3 m=vec3(n.x,n.y*cb+n.z*sb,n.z*cb-n.y*sb);float ca=cos(dreh.x),sa=sin(dreh.x);vec3 e=vec3(m.x*ca+m.z*sa,m.y,m.z*ca-m.x*sa);
 vec2 uv=vec2(atan(e.x,e.z)/T+.5,.5-asin(clamp(e.y,-1.,1.))/3.14159265);float lod=max(0.,log2(4096./(T*K.z*R.y*.5))+.5*log2(1./max(z,.06)));vec2 k=textureLod(karte,uv,lod).rg;
 float tag=smoothstep(-.18,.34,dot(e,sonne)),rand=pow(1.-z,2.6),kante=smoothstep(1.+px,1.-px,d);
 float lauf=(an-2.5)/2.5*2.7-1.35,mx=p.x/max(.12,sqrt(max(0.,1.-p.y*p.y))),da=an>20.?1.:smoothstep(lauf,lauf-.30,mx),strich=an>20.?0.:exp(-pow((mx-lauf)*9.,2.))*step(2.5,an);k*=da;tag*=da;rand*=saum*(1.+.9*st);
 float a=k.r*(.62+.38*tag)*(1.-rand*.5)+k.g*(.15+.34*tag)+.05*tag+rand*.62+strich*.34;float h=.30+.52*k.r*tag+.26*k.g*tag+rand*.26;
 vec3 koerper=mix(vec3(.004,.014,.042),vec3(.014,.055,.150),tag);
 vec3 f=blau(h);vec3 c=koerper*ein(.9,2.6)+f*a*.86;float zu=kante*vor*ein(.7,1.6);o=vec4(mix(vec3(0.),c,vor)*kante*ein(.7,1.6),zu);}`],
 grat:[`uniform float zahl,segm;out float y0,yp,z1,da,st;float g2(vec2 i){i.y=mod(i.y,120.);return fract(sin(dot(i,vec2(127.1,311.7)))*43758.5453);}float no(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(g2(i),g2(i+vec2(1,0)),f.x),mix(g2(i+vec2(0,1)),g2(i+vec2(1,1)),f.x),f.y);}
 float berg(vec2 p){float v=0.,a=.62;for(int i=0;i<3;i++){float n=1.-abs(2.*no(p)-1.);v+=a*n*n;p=vec2(p.x*2.03+17.3,p.y*2.);a*=.46;}return v;}
 void main(){float lauf=w/T*60.,i=float(gl_InstanceID)+fract(lauf),t=i/zahl,zt=mix(7.2,1.,pow(t,.62)),x=(float(gl_VertexID/2)/segm*2.-1.)*1.02,X=x*R.x/R.y*zt;float reihe=floor(lauf)-float(gl_InstanceID);
 float tal=smoothstep(.25,2.6,abs(X-.0)),h=berg(vec2(X*.42+nr*7.,reihe*.25+400.))*(.16+.95*tal)*(1.+laut*.5);da=1.;st=0.;
 if(an<20.){/* erst eine flache See aus Linien, dann wachsen die Berge von vorn nach hinten */da=smoothstep(0.,.7,an-.8-(1.-t)*1.5);float x=max(0.,an-2.7-(1.-t)*1.1);h*=1.-exp(-2.3*x)*cos(3.6*x);st=stoss((1.-t)*1.1,.9);}
 float y=P1.x*.0-.06-1.02/zt+.36+h*1.28/zt-.36*.62;z1=t;yp=y;y0=gl_VertexID%2==0?y+3./R.y:-1.3;gl_Position=vec4(x,y0,0.,1.);}`,
`in float y0,yp,z1,da,st;out vec4 o;void main(){vec2 p=(gl_FragCoord.xy*2.-R)/R.y;float d=(yp-y0)*R.y*.5,b=mix(.55,1.15,z1),l=clamp(b+.5-abs(d-b*.5),0.,1.),fern=smoothstep(0.,.18,z1),nah=1.-smoothstep(.86,1.,z1);
 float seite=1.-smoothstep(.52,1.,abs(p.x)*R.y/R.x),fuss=smoothstep(-1.02,-.45,p.y);nah*=seite*fuss*da;float a=l*(.30+.70*z1)*fern*nah,s=exp(-max(d,0.)/(R.y*.030*(.4+z1)))*.16*fern*nah;vec3 g=grund(p)*mix(1.,.62,z1);float h=.42+.42*exp(-abs(p.x)*1.1)*z1+laut*.2;vec3 f=blau(h);vec3 c=g+f*(a*.85*(1.+1.5*st)+s*(1.+2.*st));float da=clamp(d+.5+b,0.,1.);o=vec4(c,1.)*da*vor;}`],
 /* Glas unter einer Anzeige: das weichgezeichnete Bild dahinter, am Rand gebrochen, ohne Linie */
 platte:[`uniform vec4 F;uniform float mal;out vec2 p;void main(){vec2 q=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;p=q*(F.zw+46.*mal);gl_Position=vec4((F.xy+p)/R*2.-1.,0.,1.);}`,
`uniform vec4 F;uniform float mal,rund,deck;uniform sampler2D karte;in vec2 p;out vec4 o;
 vec3 hol(vec2 q,float l){vec2 t=exp2(l)*.62/R;return(textureLod(karte,q+t*vec2(1,.4),l).rgb+textureLod(karte,q+t*vec2(-.4,1),l).rgb+textureLod(karte,q-t*vec2(1,.4),l).rgb+textureLod(karte,q-t*vec2(-.4,1),l).rgb)*.25;}
 void main(){vec2 q=abs(p)-F.zw+rund;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-rund;
 if(d>.5){o=vec4(0.,0.,0.,.30*exp(-max(d,0.)/(15.*mal))*deck*smoothstep(46.*mal,30.*mal,d));return;}
 vec2 n=(q.x>0.&&q.y>0.?normalize(q):q.x>q.y?vec2(1,0):vec2(0,1))*sign(p);float b=pow(clamp(1.+d/(30.*mal),0.,1.),2.4),oben=clamp(p.y/F.w*.5+.5,0.,1.);
 vec3 c=hol((gl_FragCoord.xy-n*b*54.*mal)/R,log2(26.*mal));c=min(c*1.1,vec3(.24,.36,.54));c=mix(c,vec3(.030,.040,.062),.52)+vec3(.016,.026,.042)*(.35+.65*oben)+c*b*.34;
 o=vec4(c+(zuf(gl_FragCoord.xy)-.5)/255.,1.)*clamp(.5-d,0.,1.)*deck;}`],
 bild:[`out vec2 u;void main(){vec2 q=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);u=q*.5+.5;gl_Position=vec4(q,0.,1.);}`,`uniform sampler2D karte;in vec2 u;out vec4 o;void main(){o=vec4(texture(karte,u).rgb,1.);}`],
 glas:[`uniform vec4 G[7];out vec2 p;flat out vec4 g;void main(){g=G[gl_InstanceID];p=(vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.)*1.25;gl_Position=vec4((p*g.z+g.xy)*vec2(R.y/R.x,1.),0.,1.);}`,
`uniform sampler2D karte;in vec2 p;flat in vec4 g;out vec4 o;vec3 hol(vec2 q){return texture(karte,vec2(q.x*R.y/R.x,q.y)*.5+.5).rgb;}
 void main(){float d=length(p),px=2./(R.y*g.z);if(d>1.+px){float s=smoothstep(1.25,1.,d)*.10*smoothstep(-.2,1.,-p.y);o=vec4(vec3(0.),s)*vor;return;}
 float z=sqrt(max(0.,1.-d*d)),b=1.-z;vec2 n=p;vec2 q=g.xy-n*g.z*(.55-1.25*b);vec2 v=n*g.z*.03*b;vec3 c=vec3(hol(q-v).r,hol(q).g,hol(q+v).b);
 float oben=clamp(n.y*.8+.35*-n.x,0.,1.),fr=pow(b,2.2);vec2 l=n-vec2(-.34,.46);float gl=exp(-dot(l,l)*9.)*.30,gegen=fr*clamp(-n.y*.9+.2,0.,1.);
   c=c*1.22+vec3(.010,.030,.080)+vec3(.30,.58,1.)*(fr*oben*.46+gegen*.34)+vec3(.72,.88,1.)*gl;
 float k=smoothstep(1.+px,1.-px*1.5,d);o=vec4(c,1.)*k*vor;}`]};

 let gl=null,pr={},vao=null,karte=null,fbo=null,ziel=null,zw=0,zh=0,mal=1,probe=null,pw=0,ph=0;
 const bau=(v,f)=>{const p=gl.createProgram();for(const[a,q]of[[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){const s=gl.createShader(a);gl.shaderSource(s,KOPF+q);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)&&!gl.isContextLost())throw Error(gl.getShaderInfoLog(s));gl.attachShader(p,s)}gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS)&&!gl.isContextLost())throw Error(gl.getProgramInfoLog(p));const o={p,u:{}};for(let i=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i--;){const n=gl.getActiveUniform(p,i).name;o.u[n.replace('[0]','')]=gl.getUniformLocation(p,n)}return o};
 /* Umrisse der Länder auf eine flache Karte: rot die Linien, grün das Land */
 const weltkarte=()=>{const A={};let n=0;for(let c=35;c<127;c++){const z=String.fromCharCode(c);if(!"'\\`<$".includes(z))A[z]=n++}const SK=[.004,.01,.02,.03,.05,.08,.12,.2],B=LANDBOGEN.split(' ').map(z=>{const S=SK[A[z[0]]],v=k=>(A[z[k]]*n+A[z[k+1]])*n+A[z[k+2]],X=v(1)/100-180,Y=v(4)/100-90,l=[[X,Y]];let i=0,j=0;for(let k=7;k<z.length;k+=2)l.push([X+(i+=A[z[k]]-43)*S,Y+(j+=A[z[k+1]]-43)*S]);return l});
  const b=4096,h=2048,c=Object.assign(document.createElement('canvas'),{width:b,height:h}),x=c.getContext('2d'),ort=p=>[(p[0]+180)/360*b,(90-p[1])/180*h],oft=new Map,R=LANDRING.split(' ').flatMap(l=>l.split('!').map(r=>{const o=[];for(let i=0;i<r.length;i+=2)o.push(A[r[i]]*n+A[r[i+1]]);return o}));
  x.fillStyle='#000';x.fillRect(0,0,b,h);x.fillStyle='#0f0';for(const r of R){x.beginPath();let e=1;for(const q of r){oft.set(q>>1,(oft.get(q>>1)||0)+1);for(const p of q&1?[...B[q>>1]].reverse():B[q>>1]){x[e?'moveTo':'lineTo'](...ort(p));e=0}}x.closePath();x.fill()}
  x.globalCompositeOperation='lighter';x.lineJoin='round';B.forEach((l,i)=>{const grenze=oft.get(i)>1;x.strokeStyle=grenze?'rgba(255,0,0,.26)':'#f00';x.beginPath();let v=null;for(const p of l){const q=ort(p),am=Math.abs(p[0])>179.9&&v&&Math.abs(v[0])>179.9;x[v&&!am?'lineTo':'moveTo'](...q);v=p}for(const[d,a]of grenze?[[2.2,1]]:[[9,.16],[2.8,1]]){x.lineWidth=d;x.globalAlpha=a;x.stroke()}x.globalAlpha=1});
  const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,gl.RG,gl.UNSIGNED_BYTE,c);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t};
 const nimm=(n,z)=>{const p=pr[n]??=bau(...PROG[n]),u=p.u;gl.useProgram(p.p);gl.uniform2f(u.R,c.width,c.height);gl.uniform1f(u.w,z.w);gl.uniform1f(u.kraft,W.kraft);gl.uniform1f(u.laut,n==='punkt'?W.laut:Math.max(W.laut,W.klang));gl.uniform1f(u.nr,NR);gl.uniform1f(u.vor,z.vor);gl.uniform1f(u.an,z.an);gl.uniform1f(u.weite,VON-.4);for(let i=0;i<3;i++)gl.uniform4fv(u['P'+i],z.P[i]);return u};
 const misch=(z,deckt)=>{gl.enable(gl.BLEND);deckt?gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA):gl.blendFunc(gl.ONE,gl.ONE)};
 const boden=(z,K=[0,0,1,0])=>{const u=nimm('grund',z);gl.disable(gl.BLEND);gl.uniform4fv(u.K,K);gl.drawArrays(gl.TRIANGLES,0,3)},
  strom=z=>{const u=nimm('faden',z),n=Math.round(klemm(c.width/7,120,420));misch(z);gl.uniform1f(u.zahl,FAEDEN);gl.uniform1f(u.segm,n);gl.uniform1f(u.dick,1.1*mal);gl.uniform2f(u.rein,(W.frei?.l||0)/innerWidth,(W.frei?.r||0)/innerWidth);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,2*(n+1),FAEDEN)};
 const MAL={
  kern(z,v){const r=W.mr,d=W.da,K=[W.mx,W.my,r*(.8+.2*d),d];boden(z,K);if(d<.01)return;const u=nimm('punkt',{...z,vor:d}),n=v?14e3:22e3;misch(z);gl.uniform4fv(u.K,K);gl.uniform1f(u.zahl,n);gl.uniform1f(u.gr,klemm(c.height/430,1.7,6));gl.drawArrays(gl.POINTS,0,n)},
  seide(z,v){boden(z);strom(z)},
  erde(z,v){boden(z);karte??=weltkarte();const d=new Date(),tag=(d-Date.UTC(d.getUTCFullYear(),0,1))/864e5,b=-.4091*Math.cos(T/365*(tag+10)),l=-(d.getUTCHours()+d.getUTCMinutes()/60-12)*Math.PI/12,u=nimm('erde',z),a=c.width/c.height;misch(z,1);
   const x=Math.max(0,z.an-.6)*.95,tief=(1+x)*Math.exp(-x);gl.uniform4fv(u.K,a<1?[0,-.3-tief*1.1,.86*a*1.1,0]:[v?-.18*a:.14*a,-.36-tief*1.1,1.02,0]);gl.uniform2f(u.dreh,z.w+.18-tief*4.4,.42);gl.uniform3f(u.sonne,Math.cos(b)*Math.sin(l),Math.sin(b),Math.cos(b)*Math.cos(l));gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,karte);gl.uniform1i(u.karte,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)},
  gebirge(z){boden(z);const u=nimm('grat',z),n=Math.round(klemm(c.width/6,160,460));misch(z,1);gl.uniform1f(u.zahl,46);gl.uniform1f(u.segm,n);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,2*(n+1),46)},
  glas(z,v){const b=c.width,h=c.height,/* zu jedem Schlag fällt eine Kugel herein und federt nach */seit=i=>Math.max(0,z.an-[2.89,3.9,5.06,4.5,6.14,7.17,7.69][i]),fall=i=>1.5*Math.exp(-4.2*seit(i))*Math.cos(2.4*Math.min(1.9,seit(i))),wuchs=i=>Math.max(1e-4,1-Math.exp(-5*seit(i))*Math.cos(8*seit(i)));if(!fbo||zw!==b||zh!==h){fbo??=gl.createFramebuffer();if(ziel)gl.deleteTexture(ziel);ziel=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,ziel);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,b,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);for(const[k,w]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT],[gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT]])gl.texParameteri(gl.TEXTURE_2D,k,w);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,ziel,0);zw=b;zh=h}
   gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);boden(z);strom(z);gl.bindFramebuffer(gl.FRAMEBUFFER,null);let u=nimm('bild',z);gl.disable(gl.BLEND);gl.bindTexture(gl.TEXTURE_2D,ziel);gl.uniform1i(u.karte,0);gl.drawArrays(gl.TRIANGLES,0,3);
   const a=b/h,s=v?-1:1,G=[[-.62,.16,.40,3,5],[.34,-.10,.56,2,4],[.80,.42,.20,5,3],[-.20,-.52,.19,4,7],[-.93,-.44,.15,6,5],[.02,.60,.13,7,4],[.70,-.66,.12,5,8]].map(([x,y,r,p,q],i)=>[(x*s+.035*Math.sin(z.w*p+i))*a*.92,y+.06*Math.sin(z.w*q+i*2.1)*(1+W.laut)+fall(i),r*(a<1?a*1.05:1)*wuchs(i),0]);
   u=nimm('glas',z);misch(z,1);gl.uniform4fv(u.G,G.flat());gl.uniform1i(u.karte,0);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,7)}};

 /* Der Schirm wird einmal kopiert und stufenweise verkleinert, daraus liest jedes Glas. Das kostet eine Grafikkarte kaum etwas, einen CSS-Filter je Anzeige spart es. */
 const glasplatten=z=>{const L=W.platten;if(!L.length)return;const b=c.width,h=c.height,k=b/innerWidth;gl.activeTexture(gl.TEXTURE0);if(!probe||pw!==b||ph!==h){if(probe)gl.deleteTexture(probe);probe=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,probe);gl.texStorage2D(gl.TEXTURE_2D,Math.floor(Math.log2(Math.max(b,h)))+1,gl.RGB8,b,h);for(const[n,w]of[[gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,n,w);pw=b;ph=h}
  gl.bindTexture(gl.TEXTURE_2D,probe);gl.copyTexSubImage2D(gl.TEXTURE_2D,0,0,0,0,0,b,h);gl.generateMipmap(gl.TEXTURE_2D);const u=nimm('platte',z);misch(z,1);gl.uniform1i(u.karte,0);gl.uniform1f(u.mal,k*(W.u||1));for(const[x,y,w,t,r,an]of L){gl.uniform4f(u.F,(x+w/2)*k,h-(y+t/2)*k,w/2*k,t/2*k);gl.uniform1f(u.rund,r*k);gl.uniform1f(u.deck,an??1);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}};

 /* höchstens etwa 3,7 Millionen Bildpunkte: ein 4K-Schirm wird leicht hochgerechnet, das schont den PC */
 const mass=()=>{const d=devicePixelRatio||1,b=innerWidth*d,h=innerHeight*d,f=Math.min(1,Math.sqrt(3.7e6/Math.max(1,b*h)));mal=Math.max(1,d*f*Math.min(1.6,innerHeight/1000));const x=Math.max(2,Math.round(b*f)),y=Math.max(2,Math.round(h*f));if(c.width!==x||c.height!==y){c.width=x;c.height=y;return true}};
 const t0=Date.now()-performance.now();let PL=plan(),letzter=0,uhr=0,fest=null,weich=false;
 /* Hat der Nachbar keine Fäden, sind es dieselben mit umgekehrter Helligkeit: In der Mitte zwischen beiden, also am Rand, ist dann genau nichts mehr. */
 const faeden=i=>{const ich=STROM[PL[NR].m];return!ich?[0,0,0,0]:STROM[PL[klemm(i,0,VON-1)].m]||[...ich.slice(0,3),-ich[3]]};
 function male(n=performance.now()){if(!gl||gl.isContextLost())return;zeit();const w=((fest??(t0+n)/1e3)%600)/600*T,z={w,vor:1,an:war&&W.s<.5?99:W.s,P:[faeden(NR-1),faeden(NR),faeden(NR+1)]};gl.viewport(0,0,c.width,c.height);const ich=PL[NR];W.motiv=ich.m;MAL[ich.m](z,ich.v);glasplatten(z);W.bilder++}
 /* ---- Start. um: Zeitpunkt, an dem das Lied beginnt (Uhrzeit in ms). war: Vorher stand schon ein Bild da, das erst abdunkelt. bei: festgehalten, für die Prüfung. */
 let um=null,war=false,bei=null,warte=0,rast=0;const ohneStart=()=>lies('einst',{}).auftakt===false||matchMedia('(prefers-reduced-motion:reduce)').matches;
 function zeit(){const vorher=W.s;if(bei!=null)W.s=bei;else if(um!==null){if(rast){const j=Date.now();um-=(j-rast)*6;rast=j}const s=(Date.now()-um)/1e3;W.s=s>DAUER?99:Math.max(0,s);if(W.s===99)um=null}else return;const dunkel=war&&W.s<.5?1-W.s*2:W.s<99?pause(W.s):1;c.style.opacity=dunkel===1?'':dunkel;if(W.s!==vorher||W.s<99)W.mit?.('auf',{s:W.s,dunkel:war&&W.s<.5?dunkel:null})}
 function beginne(wann=Date.now()){clearTimeout(warte);warte=0;war=W.s===99;um=wann;rast=0;if(war)W.s=0;letzter=0;los()}
 const fertig=()=>{clearTimeout(warte);warte=0;um=null;W.s=99;c.style.opacity='';W.mit?.('auf',{s:99})};
 /* Kommt der Auftakt der Seite gleich, gehen alle zusammen los. Bleibt er aus, etwa weil Leo still im Hintergrund startet, beginnt der Schreibtisch allein. */
 function auftakt(d){if(W.ruhe||ohneStart()||!isFinite(d.um))return;if(d.weiter){if(um!==null&&!rast)rast=Date.now();return}const alt=Date.now()-d.um;if(alt>6e3||um!==null&&Math.abs(um-d.um)<400||um!==null&&W.s>3&&alt>1500)return;beginne(alt<2600?d.um:undefined)}
 /* rund dreißig Bilder je Sekunde genügen für ruhige Bewegung. Rechnet statt der Grafikkarte der Prozessor (weich), ist es im Stillen eins, sonst fünf. */
 function takt(n){uhr=0;if(W.ruhe||document.hidden)return;uhr=requestAnimationFrame(takt);if(n-letzter<(W.s<99?weich?120:12:weich?W.z==='ruhe'&&W.klang<.02&&W.da===(W.holo?.an?0:1)&&!W.holo?.sichtbar?1e3:200:W.langsam?64:W.holo?.fliegt?15:30))return;const dt=Math.min(1,(n-letzter)/1e3);letzter=n;const soll=W.z==='spricht'?.85:W.z==='hoert'?.7:W.z==='denkt'?.45:0,p=W.z==='ruhe'?0:klemm(W.pegel);W.kraft+=(soll-W.kraft)*(1-Math.exp(-dt*3));W.laut+=(p-W.laut)*(1-Math.exp(-dt*(p>W.laut?14:5)));if(W.pegelZeit&&n-W.pegelZeit>700)W.pegel=0;const da=W.holo?.an?0:1;if(W.zu){let weit=0;for(const k in W.zu){const d=W.zu[k]-W[k];W[k]+=d*(1-Math.exp(-dt*3.4));weit+=Math.abs(d)}if(weit<.002){Object.assign(W,W.zu);W.zu=null}}W.da=Math.abs(da-W.da)<.01?da:W.da+(da-W.da)*(1-Math.exp(-dt*(da?2.6:5)));male(n);W.holo?.bild(dt)}
 const los=()=>{if(!uhr&&!W.ruhe&&!document.hidden&&gl)uhr=requestAnimationFrame(takt)};
 /* Leos Zustand gilt nur dort, wo er steht. Alles andere geht an die Anzeigen. */
 function sag(d){if(!d||typeof d!=='object')return;if(d.art==='auftakt')return auftakt(d);if(d.art!=='leo'){if(/^holo/.test(d.art)){if(W.haupt){W.holo?.sag(d);los()}}else W.mit?.('sag',d);return}if(!W.haupt){PL=plan();if(W.ruhe||!uhr)male();return}if(typeof d.z==='string')W.z=d.z;if(isFinite(d.pegel)){W.pegel=+d.pegel;W.pegelZeit=performance.now()}PL=plan();if(W.ruhe||!uhr)male();los()}
 function ruhe(an){W.ruhe=!!an;if(an&&W.zu){Object.assign(W,W.zu);W.zu=null}if(an){cancelAnimationFrame(uhr);uhr=0;if(W.s<99&&bei==null){fertig();male()}W.holo?.steh()}else{letzter=performance.now();los()}}
 function start(){mass();try{gl=c.getContext('webgl2',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'});if(!gl)throw Error('ohne WebGL 2');const i=gl.getExtension('WEBGL_debug_renderer_info');weich=W.weich=/swiftshader|basic render|llvmpipe|warp|software/i.test(i?gl.getParameter(i.UNMASKED_RENDERER_WEBGL):'');vao=gl.createVertexArray();gl.bindVertexArray(vao);if(ohneStart())fertig();else if(um===null)warte=setTimeout(()=>beginne(),2500);male();los()}catch(e){W.grund=e.message;gl=null;fertig();c.remove();document.body.style.cssText='background:radial-gradient(90% 60% at 50% 50%,#08132c,#050506)!important'}}
 c.addEventListener('webglcontextlost',e=>{e.preventDefault();cancelAnimationFrame(uhr);uhr=0});c.addEventListener('webglcontextrestored',()=>{pr={};karte=fbo=ziel=probe=null;zw=pw=0;vao=gl.createVertexArray();gl.bindVertexArray(vao);male();los()});
 addEventListener('resize',()=>{if(mass())male()});document.addEventListener('visibilitychange',los);addEventListener('storage',e=>{if(e.key==='ion.wand'){PL=plan();male()}else if(e.key==='ion.wandfelder')W.mit?.('einst')});
 const h=self.__ionHuelle;self.__ionEreignis=(n,d)=>{if(n==='hintergrund.sag')sag(d);else if(n==='hintergrund.ruhe'){W.langsam=!!d?.langsam;ruhe(d?.ruhe);W.mit?.('ruhe',d)}else W.mit?.(n.replace('hintergrund.',''),d)};start();h?.tu?.('hintergrund.bereit',{}).then(d=>{W.langsam=!!d?.langsam;if(d?.ruhe)ruhe(true);W.mit?.('bereit',d||{})},()=>W.mit?.('bereit',{}));
 return{W,sag,ruhe,plan,male,lies,klemm,h,einmal:EIN,namen:NAMEN.join('\n'),setz:s=>{fest=s;male()},start:s=>{bei=s??null;if(s==null)fertig();male()}}})()}
/* Das Hologramm der App auf dem Schreibtisch, an der Stelle des Kerns. Es ist derselbe Schwarm: Der Hintergrund lässt den Kern der Seite (js/02-kern.js) noch einmal laufen und bekommt von der App nur die Zielpunkte. So fliegen die Punkte hier genauso, und nichts steht doppelt im Code.
   Die Seite liegt als Text im Dokument, auch wenn sie hier nicht läuft; daraus kommen der Kern, die Namen und die feinen Kartenlinien. Gebaut wird das erst, wenn es gebraucht wird.
   Nachrichten (js/29-hintergrund.js): holo {nr,um,wie,name,stil,weiter,dauer,g,f} eine Form, ohne Namen ist sie weg · holoo {nr,n,m,o} neue Orte, jeder vierte Punkt · holom {nr,namen,karte,schild} was daransteht · holoz {nr,l} Drehung, Nähe und Wirkungen.
   Gezeigt wird nur in der freien Mitte (W.frei), zum Rand hin läuft es aus: Keine Anzeige liegt darunter. */
if(self.__wand?.W.haupt)self.__wand.W.holo=(()=>{
 const{W,klemm,male,einmal,namen}=self.__wand,T=Math.PI*2;
 let e=null,X=null,kaputt='',nr=0,da=false,ab=0,basis=null,warteM=null,warteO=null,L={},Z=null,bild=null,schild=null,rang=null;
 const el=(t,k,x)=>{const n=document.createElement(t);if(k)n.className=k;if(x!=null)n.textContent=x;return n},roh=t=>{if(Uint8Array.fromBase64)return Uint8Array.fromBase64(t);const s=atob(t),u=new Uint8Array(s.length);for(let i=0;i<u.length;i++)u[i]=s.charCodeAt(i);return u};
 /* ---- den Kern der Seite holen */
 function baue(){if(X||kaputt)return!!X;try{
  const K='const KERN=(()'+'=>{',q=[...document.scripts].map(s=>s.textContent).find(t=>t.includes(K));if(!q)throw Error('Die Seite fehlt');
  const stueck=(a,b,ganz)=>{const i=q.indexOf(a),j=i<0?-1:q.indexOf(b,i);if(j<0)throw Error('Es fehlt: '+a);return q.slice(i,ganz?j+b.length:j)};
  const folge=stueck('const folge'+'=p=>{','\n'),kern=stueck('const T=Math.PI*2;\nlet stoss','return K})();',1),marken=stueck('function marken'+'(l){','/* je Bild'),karte=stueck('const KARTENBILD'+'=(()=>{','})();',1);
  e=el('div');e.id='wholo';const c=el('canvas');c.id='bild';e.append(c);schild=el('div','whs');rang=el('div','whr');e.append(rang,schild);
  const st=el('style');st.textContent=namen+`\n#wholo{--bg:#050506;--ink:#f5f5f7;--matt:#b9bac1;position:fixed;overflow:hidden;pointer-events:none;opacity:0;display:none;color:#f5f5f7;font:400 15px/1.3 -apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;-webkit-mask:linear-gradient(90deg,transparent,#000 7%,#000 93%,transparent),linear-gradient(transparent,#000 7%,#000 97%,transparent);-webkit-mask-composite:source-in;mask-composite:intersect}#wholo canvas{position:absolute;left:0;top:0;max-width:none}
#wholo .whs{position:absolute;left:8%;right:8%;bottom:calc(var(--u,1)*22px);text-align:center;transition:opacity .5s;opacity:0;text-shadow:0 0 14px #050506,0 0 6px #050506}#wholo .whs b{display:block;font-size:calc(var(--u,1)*26px);font-weight:600;letter-spacing:-.02em;line-height:1.15;text-wrap:balance}#wholo .whs span{display:block;color:#c9cbd3;font-size:calc(var(--u,1)*15.5px);margin-top:calc(var(--u,1)*4px)}
#wholo .whr{position:absolute;left:0;top:0;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;text-align:center;transition:opacity .4s .3s;opacity:0}#wholo .whr b{display:block;font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}#wholo .whr small{display:block;padding:0 3px;font-size:13px;line-height:1.2;color:#b9bac1;overflow-wrap:anywhere}`;document.head.append(st);document.body.insertBefore(e,document.getElementById('wfeld'));
  const buehne={offsetLeft:0,offsetTop:0,offsetWidth:1,offsetHeight:1},teile={bild:c,buehne,app:e,schein:{style:{}},kegel:{style:{}}},B={z:'ruhe',ohr:'',form:'gross'},HOLO={jetzt:null,nah:1,marken:[]},PFADE={};
  const um={$:n=>n==='bild'?e.querySelector('#bild'):teile[n],B,HOLO,PFADE,ruhig:matchMedia('(prefers-reduced-motion:reduce)').matches,lies:k=>k==='punkte'?W.weich?0:384:0,leg(){},stimmPegel:()=>W.laut,ohrPegel:()=>W.laut,
   el:(t,p={},...k)=>{const n=document.createElement(t);for(const[a,b]of Object.entries(p))if(a==='class')n.className=b;else if(a==='text')n.textContent=b;else if(b!=null&&b!==false)n.setAttribute(a,b===true?'':b);n.append(...k.filter(x=>x!=null));return n},
   icon:n=>{const N='http://www.w3.org/2000/svg',s=document.createElementNS(N,'svg'),w=document.createElementNS(N,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('class','i');w.setAttribute('d',PFADE[n]||'M12 12v.01');s.append(w);return s},zeichne(){}};
  const s=document.createElement('script');if(einmal)s.nonce=einmal;s.textContent=`self.__wandkern=({${Object.keys(um).join()}})=>{${folge};const GESTALT={folge};${kern}\n${marken}\n${karte}\nreturn{KERN,KARTENBILD,marken,stelleMarken}}`;document.head.append(s);s.remove();if(typeof self.__wandkern!=='function')throw Error('Der Kern lässt sich nicht starten');
  const o=self.__wandkern(um);delete self.__wandkern;if(!o.KERN.gl)throw Error('ohne WebGL 2');X={...o,HOLO,B,PFADE,buehne};const k=o.KERN;k.boot=k.m=1;k.morph=9;k.jetzt=1;rahmen(true);ruheort(1);k.takt(.01);k.ort(.01);k.r*=L.r;k.male();
 }catch(f){kaputt=f.message;console.warn('Hologramm im Hintergrund: '+f.message);e?.remove();X=null}return!!X}
 /* ---- wo es steht: in der freien Mitte, unter sich Platz für Name und Wert */
 let mass='';function rahmen(neu){const f=W.frei;if(!X||!f)return;const b=innerWidth-f.l-f.r,h=innerHeight-f.o-f.u,t=[f.l,f.o,b,h].map(Math.round).join();if(t===mass&&!neu)return;mass=t;Object.assign(e.style,{left:f.l+'px',top:f.o+'px',width:b+'px',height:h+'px'});e.style.setProperty('--u',W.u||1);
  const u=(W.u||1)*78,K=X.KERN;K.platz={r:Math.max(40,Math.min(b/2.5,(h-u)/2.5,430)),y:(h-u)/2+6,sohle:1.1,ring:1};K.masse()}
 /* Ohne Form sitzt der Schwarm genau auf dem Kern des Bildes darunter. K.ort lässt in Ruhe nur eine begrenzte Größe zu, den Rest macht ein Faktor. */
 const ruheort=dt=>{const f=W.frei,K=X.KERN,z=W.zu||W,H=innerHeight,r=z.mr*H/2,g=Math.min(r,innerWidth<1000?210:innerWidth<1800?250:340),x=(innerWidth+z.mx*H)/2-f.l,y=H*(1-z.my)/2-f.o;Object.assign(X.buehne,{offsetWidth:g/.36,offsetHeight:g/.345,offsetLeft:x-g/.72,offsetTop:y-g/.69});const s=K.form?1:r/g;L.r=L.r==null||dt>=1?s:L.r+(s-L.r)*(1-Math.exp(-dt*7))};
 /* ---- was ankommt */
 const pack=(v,m,w=1)=>Float32Array.from(v,x=>x*m*w);
 function gestalt(g){const u=roh(g.d),n=g.n;let o=0;const nimm=(A,k)=>{const l=n*k*A.BYTES_PER_ELEMENT,v=new A(u.buffer,u.byteOffset+o,n*k);o+=l;return v},G={ton:g.ton,tief:g.tief||0,einzeln:g.einzeln||0,orte:pack(nimm(Int16Array,3),g.m[0]/32767)};if(g.has.includes('a'))G.art=pack(nimm(Uint16Array,1),1/3e3);G.farben=pack(nimm(Uint8Array,3),g.m[1]/255);G.normalen=pack(nimm(Int8Array,3),g.m[2]/127);G.hell=pack(nimm(Uint8Array,1),g.m[3]/255);if(g.has.includes('m'))G.mat=pack(nimm(Uint8Array,1),.1);if(g.has.includes('t'))G.teil=pack(nimm(Uint8Array,1),1);return G}
 function formel(f){const u=roh(f.d),n=f.n,O=new Int16Array(u.buffer,u.byteOffset,n*3),A=new Uint16Array(u.buffer,u.byteOffset+n*6,n),H=new Uint8Array(u.buffer,u.byteOffset+n*8,n),F=new Uint8Array(u.buffer,u.byteOffset+n*9,n),m=f.m[0]/32767,w=f.m[1]/255;return i=>{i%=n;const j=i*3;return[O[j]*m,O[j+1]*m,O[j+2]*m,H[i]*w,F[i]/100,A[i]/3e3]}}
 function zeig(d){const alt=Date.now()-(d.um||0)>4e3||W.ruhe||W.s<99;if(!d.name){nr=d.nr||0;if(!X||!da)return;da=false;ab=0;Z=null;basis=null;warteM=warteO=null;const K=X.KERN;X.HOLO.jetzt=null;X.marken();X.KARTENBILD.setze(null);schilder(null);K.bahnen=K.faeden=null;L={r:L.r};Object.assign(K.wirk,{roentgen:0,schnitt:0,licht:0,lupe:0,tonS:0,wahlS:0});K.setze('',null,{stil:d.stil,sofort:alt});K.karte=[1,0,0,0];K.nebel=0;if(alt)steh();return}
  if(!baue())return;const K=X.KERN,o=d.g?gestalt(d.g):d.f?formel(d.f):null;if(!o)return;const gleich=da&&K.form===d.name;nr=d.nr;if(!da){e.style.display='block';/* erst die Ruheform an der Stelle des Kerns, von dort strömt alles aus */if(!K.form&&K.morph>3){K.jetzt=1;rahmen(true)}}da=true;ab=0;basis=d.g?o:null;
  if(gleich&&d.wie!=='setze'&&d.g)d.wie==='faerbe'?K.faerbe(o):K.nach(o);else{X.marken();X.KARTENBILD.setze(null);schilder(null);X.HOLO.jetzt={karte:null};L={r:L.r};K.setze(d.name,o,{dauer:d.dauer||1.6,stil:d.stil,weiter:!!d.weiter,sofort:alt});}
  if(warteM?.nr===nr)daran(warteM);if(warteO?.nr===nr)orte(warteO);if(Z?.nr===nr)lage(1);if(W.ruhe)steh()}
 /* Jeder vierte Punkt bringt seinen neuen Ort mit, die drei neben ihm gehen denselben Weg */
 function orte(d){if(d.nr!==nr||!basis)return void(warteO=d);warteO=null;const u=roh(d.o),n=d.n,V=new Int16Array(u.buffer,u.byteOffset,n*3),H=new Uint8Array(u.buffer,u.byteOffset+n*6,n),B=basis.orte,O=new Float32Array(B.length),h=new Float32Array(B.length/3),m=d.m[0]/32767,w=d.m[1]/255;for(let i=0;i<h.length;i++){const j=i>>2,a=j*12,k=i*3;if(j>=n){O.set(B.subarray(k,k+3),k);h[i]=basis.hell[i];continue}for(let q=0;q<3;q++)O[k+q]=B[k+q]+V[j*3+q]*m-B[a+q];const g=basis.hell[j*4],x=H[j]*w;h[i]=g>.02?Math.min(2,basis.hell[i]*x/g):x}X.KERN.nach({...basis,orte:O,hell:h})}
 const schilder=s=>{rang.style.opacity=s?.rang?1:0;if(s?.rang)rang.replaceChildren(...s.rang.map(([w,n])=>{const x=el('span');x.append(el('b','',w),el('small','',n));return x}));if(s?.wert||s?.zeile){schild.replaceChildren(...[s.wert&&el('b','',s.wert),s.zeile&&el('span','',s.zeile)].filter(Boolean));schild.style.opacity=1}else schild.style.opacity=0};
 function daran(d){if(d.nr!==nr||!X)return void(warteM=d);warteM=null;const H=X.HOLO,k=d.karte,war=H.marken.map(m=>[m.text,m.o]);H.jetzt={karte:d.istKarte?{}:null};for(const m of d.namen||[])if(m.pfad)X.PFADE[m.zeichen]=m.pfad;X.marken(d.namen||[]);for(const m of H.marken)m.o=war.find(w=>w[0]===m.text)?.[1];schilder(d.schild);
  if(!k)return X.KARTENBILD.setze(null);const u=roh(k.d),D=k.fein?new Float32Array(u.buffer,u.byteOffset,u.byteLength/4):Float32Array.from(new Int16Array(u.buffer,u.byteOffset,u.byteLength/2),v=>v*k.m/32767);let o=0;const nimm=l=>l.map(n=>D.subarray(o,o+=n));X.KARTENBILD.setze({linien:k.l.map(([key,farbe,a,b,glanz,n])=>({key,farbe,a,b,glanz,L:nimm(n)})),flaechen:k.f.map(([key,farbe,a,berge,n])=>({key,farbe,a,berge,R:nimm(n)})),punkte:k.p,um:k.um},X.KARTENBILD.B)}
 /* Drehung, Nähe, Wirkungen: Die App nennt sie höchstens vierzehnmal je Sekunde, dazwischen gleitet es */
 function lage(dt){const l=Z?.nr===nr?Z.l:null;if(!l||!X)return;const K=X.KERN,e=dt>=1?1:1-Math.exp(-dt*11),zu=(k,z)=>{L[k]=L[k]==null||!isFinite(L[k])?z:L[k]+(z-L[k])*e;return L[k]},rund=(k,z)=>{if(L[k]!=null)L[k]+=Math.round((z-L[k])/T)*T;return zu(k,z)};K.dreh=rund('d',l.d)-(l.flach?K.px.w*.82:0);K.neig=zu('n',l.n);K.karte=l.k.map((v,i)=>zu('k'+i,v));K.fein=zu('f',l.f||0);X.HOLO.nah=zu('nah',l.nah??1);L.m=zu('m',l.m||1);K.starr=!!l.starr;K.eis=l.eis?1:0;K.suche.auf(l.suche||0,Math.min(dt,.05));K.spielt.auf(l.spielt||0,Math.min(dt,.05));K.strahl-=Math.min(dt,.2)*2.3;if(l.wirk)Object.assign(K.wirk,l.wirk);else if(K.wirk.roentgen||K.wirk.schnitt||K.wirk.licht||K.wirk.lupe||K.wirk.tonS||K.wirk.wahlS)Object.assign(K.wirk,{roentgen:0,schnitt:0,licht:0,lupe:0,tonS:0,wahlS:0});
  K.bahnen=l.bahn?l.bahn.map(([radius,nx,nz,v],i)=>({radius,nx:nx*T/360,nz:nz*T/360,ny:K.dreh,phase:K.t*v+i*2,laenge:Math.sign(v)*1.9,breite:7,hell:1.1*klemm(K.holo.w)*klemm(K.m*2-1),farbe:1})):null;K.faeden=l.faeden||null}
 /* ---- je Bild */
 function bildJe(dt){if(!X||e.style.display==='none')return;if(W.s<99){e.style.opacity=0;return}const K=X.KERN;X.B.z=W.z;if(Z?.nr===nr&&Z.l.nebel&&!da)K.nebel=1;else K.nebel=da&&Z?.l.nebel?1:0;rahmen();ruheort(dt);lage(dt);
  /* langsam gerechnet, aber nie in Zeitlupe */for(let r=Math.min(dt,.2);r>1e-4;r-=.034){const t=Math.min(r,.034);K.ort(t);K.takt(t)}K.r*=L.r*(X.HOLO.jetzt?.karte?1:L.m||1);K.male();/* Namen blenden je Schritt ein */if(X.HOLO.marken.length)for(let i=Math.min(4,Math.max(1,Math.round(dt*30)));i--;)X.stelleMarken();
  if(rang.style.opacity==='1'){const b=Math.round(K.r*2.8);rang.style.width=b+'px';rang.style.transform=`translate(${(K.x-b/2).toFixed(1)}px,${(K.y+K.r*.66+6).toFixed(1)}px)`}
  /* Zurück im Kern: Das Bild darunter übernimmt, und hier ruht alles */
  let o=1;if(!da&&!K.nebel&&!K.form&&K.morph>1.9){ab+=dt;o=1-klemm((ab-.35)/.75);if(o<=0){e.style.display='none';ab=0}}e.style.opacity=o}
 /* Standbild, solange der Hintergrund ruht */
 function steh(){if(!X)return;if(!da){e.style.display='none';W.da=1;return male()}const K=X.KERN;K.m=1;K.morph=9;K.jetzt=1;rahmen();ruheort(1);lage(1);X.HOLO.nah=Z?.l.nah??1;for(let i=0;i<4;i++){K.ort(1/30);K.r*=L.r;K.takt(1/30);K.male()}for(let i=0;i<9;i++)X.stelleMarken();e.style.opacity=1;W.da=0;male()}
 const o={get an(){return!!X&&W.s===99&&e.style.display!=='none'&&(da||!!X.KERN.nebel||ab===0)},get sichtbar(){return!!X&&e.style.display!=='none'},get fliegt(){return this.sichtbar&&!W.weich&&(X.KERN.morph<2.6||X.KERN.gleitet)},get grund(){return kaputt},get X(){return X},get nr(){return nr},
  sag(d){if(d.art==='holo')zeig(d);else if(d.art==='holoo')orte(d);else if(d.art==='holom')daran(d);else if(d.art==='holoz'){Z=d;if(d.l?.nebel&&!da&&baue()){nr=d.nr;e.style.display='block';ab=0}if(W.ruhe&&da)steh()}},
  steh,bild:bildJe,rahmen};
 /* auf Vorrat, wenn nichts anderes zu tun ist: Dann steht schon das erste Hologramm ohne Warten da */
 setTimeout(function vor(){if(X||kaputt||W.ruhe)return;if(W.weich)return;if(W.s<99)return setTimeout(vor,3e3);(self.requestIdleCallback||setTimeout)(baue)},9e3);
 return o})();
