/* Was im Auftakt auf die Weltkugel folgt, bis die Seite dasteht, im Takt des Schlagzeugs:
   9,34 taucht die Kamera durch die Erde hindurch in einen Tunnel aus Licht: Reifen, Bahnen und Skalen ziehen vorbei, mit jedem Schlag schneller –
   10,70 schießt sie hinaus und steht mitten in einer großen Kugel aus drei Geflechten ineinander; sie fährt heraus, und mit jedem Schlag rastet ein Geflecht weiter, und ein Ring aus Skalen legt sich darum –
   ab 13,34 zieht sich die Kugel Schlag für Schlag zum Kern der Seite zusammen, und was übrig ist, fliegt hinaus und zeichnet die Felder der Seite genau dorthin, wo sie stehen –
   17,01 läuft vom Kern eine Welle nach außen, und wo sie war, steht die echte Seite.
   auftaktNetz() gibt alles her, passend zu den Anschlägen, die gerade gelten: punkte(n) die Plätze im Geflecht, weg(t), fahrt(t), lage(t) und strom(t), wo was ist, und die Schattierer dazu. 20-auftakt-bild.js malt damit. */
function auftaktNetz(){const S=AUFTAKTSCHLAG,U=Math.PI*2,/* von hier an der Tunnel statt der Weltkugel; der Wechsel liegt kurz vor dem Anschlag, mitten im Flug der Punkte */WECHSEL=S[6]-.03,/* so lange vorher und nachher fliegen die Punkte der Erde an die Wand des Tunnels */VOR=.42,NACH=.26,AB=WECHSEL-VOR,/* mit diesem Schlag geht es hinaus in die Kugel */INNEN=S[8],
 /* Halbmesser: Tunnel, die drei Geflechte von außen nach innen, der Kern darin */TUNNEL=1.75,RADIEN=[2.30,1.58,.98,.44],
 klein=x=>x<0?0:x>1?1:x,aus=x=>1-(1-klein(x))**4,weich=x=>x*x*(3-2*x),teil=(t,a,b)=>klein((t-a)/(b-a)),
 /* Fahrt durch gegebene Stellen in einem weichen Bogen: je Zeile Zeit und Werte */
 bogen=F=>{const M=F.map((k,i)=>{const a=F[Math.max(0,i-1)],b=F[Math.min(F.length-1,i+1)];return k.map((_,j)=>i&&i<F.length-1?(b[j]-a[j])/(b[0]-a[0]):0)});return t=>{let i=0;while(i<F.length-2&&t>F[i+1][0])i++;const A=F[i],B=F[i+1],d=B[0]-A[0],u=klein((t-A[0])/d),u2=u*u,u3=u2*u;return A.slice(1).map((a,j)=>a*(2*u3-3*u2+1)+M[i][j+1]*d*(u3-2*u2+u)+B[j+1]*(3*u2-2*u3)+M[i+1][j+1]*d*(u3-u2))}},
 /* ein Kugelnetz aus Dreiecken: die Flächen eines Zwanzigflächners, jede Kante in f Stücke geteilt */
 geflecht=f=>{const p=(1+Math.sqrt(5))/2,V=[[-1,p,0],[1,p,0],[-1,-p,0],[1,-p,0],[0,-1,p],[0,1,p],[0,-1,-p],[0,1,-p],[p,0,-1],[p,0,1],[-p,0,-1],[-p,0,1]],F=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]],K=[],nr=new Map,E=new Map,D=[];
  for(const[a,b,c]of F){const q=(i,j)=>{const k=f-i-j,v=[0,1,2].map(x=>(V[a][x]*i+V[b][x]*j+V[c][x]*k)/f),l=Math.hypot(...v),n=v.map(x=>x/l),s=n.map(x=>Math.round(x*1e3)).join();if(!nr.has(s)){nr.set(s,K.length);K.push(n)}return nr.get(s)},zu=(x,y)=>E.set(Math.min(x,y)*1e4+Math.max(x,y),[x,y]);
   for(let i=0;i<f;i++)for(let j=0;i+j<f;j++){const x=q(i,j),y=q(i+1,j),z=q(i,j+1);zu(x,y);zu(y,z);zu(x,z);D.push([x,y,z])}}return{K,E:[...E.values()],D}},
 /* Je Punkt sein Platz und, in einer Zahl, in welchem Geflecht er sitzt (mal 128), die Saat seiner Kante (0 bis 127) und wie weit er auf ihr ist; ab 0,97 ist es ein Knoten */
 punkte=(n,C)=>{const N=(n<3e4?[2,1,1]:[4,3,2]).map(geflecht),zuf=Math.random,auf=(a,b,u)=>{const v=a.map((x,i)=>x+(b[i]-x)*u),l=Math.hypot(...v);return v.map(x=>x/l)};
  for(let i=0;i<n;i++){const u=(i*.6180339887)%1,k=u<.50?0:u<.71?1:u<.83?2:u<.93?3:4,g=N[k],v=zuf();let p,s=Math.floor(zuf()*127),w=zuf()*.96,r=RADIEN[k];
   if(k<3){if(v<.10){p=g.K[Math.floor(zuf()*g.K.length)].map(x=>x+(zuf()+zuf()-1)*.022/r);w=.985}
     /* ein paar Dreiecke des äußeren sind Platten */else if(!k&&v<.24){const j=Math.floor(zuf()*g.D.length/5)*5,[a,b,c]=g.D[j].map(x=>g.K[x]);let q=zuf(),z=zuf();if(q+z>1){q=1-q;z=1-z}q=.06+q*.84;z=.06+z*.84;p=auf(auf(a,b,Math.min(1,q)),c,z*(1-q*.5));s=j%127;r*=.995}
     else{const j=Math.floor(zuf()*g.E.length),[a,b]=g.E[j];w=zuf()*.96;p=auf(g.K[a],g.K[b],w);s=j*37%127;r+=(zuf()-.5)*.006}}
   else{const y=zuf()*2-1,l=zuf()*U,q=Math.sqrt(1-y*y);p=[q*Math.cos(l),y,q*Math.sin(l)];r=k<4?r*Math.cbrt(zuf()):2.5+2.2*zuf()**2}
   C.set([p[0]*r,p[1]*r,p[2]*r,k*128+s+w],i*4)}return C},
 /* wie weit sie im Tunnel ist; jeder Schlag gibt ihr einen Stoß */
 weg=t=>{const x=Math.max(0,t-AB);return 9*x+1.1*x*x+2.6*(aus((t-S[6])/.5)+aus((t-S[7])/.5))},
 /* Die Kamera in der Kugel: Abstand, Schwenk, Neigung, Rollen. Sie beginnt zwischen den Geflechten und endet genau vor dem Kern. Hochkant ist weniger Platz zur Seite, aber mehr darüber. */
 BAHN=bogen([[S[6]+NACH,1.28,-.5,.1,.5],[INNEN,1.30,-.46,.10,.34],[S[9],3.1,-.20,.16,.14],[S[10]+.06,5.7,.12,.20,.03],[S[12],8.5,.42,.17,-.04],[S[14],8.0,.52,.10,-.02],[S[17],6.5,.20,.02,0],[S[19],6,0,0,0]]),fahrt=(t,eng)=>{const k=BAHN(t),f=eng?1-.22*teil(t,S[9],S[11])*(1-teil(t,S[13],S[18])):1;return[0,0,k[0]*f,k[1],k[2],k[3]]},
 /* wie weit sie schon zum Kern zusammengezogen ist, Schlag für Schlag */
 eng=t=>[13,14,15,16,17].reduce((a,i)=>a+aus((t-S[i]+.02)/.42),0)/5,
 /* Lage der fünf Schichten: Drehung, Kippung, Maß, Licht */
 lage=(t,laut)=>{const z=eng(t),V=[];for(let k=0;k<5;k++){let w=[.16,-.26,.40,.8,.05][k]*(t-INNEN)+k*1.3,l=.60+.45*laut;for(let i=8;i<20;i++){const x=t-S[i];if(x<-.02)continue;/* mit jedem Schlag ist ein Geflecht an der Reihe */const dran=i<13?(i-8)%3===k||i===12||i===8:k<3;if(dran){w+=[1,-1,1,1,0][k]*(i<13?.42:.20)*aus((x+.02)/.34);l+=(i<13?1.25:.55)*Math.exp(-Math.max(0,x)*6)}}V.push(w,[.38,-.55,.9,0,.1][k]*(1-.75*z),1+([.418,.58,.60,.72,.5][k]-1)*z+.016*laut,l)}return Float32Array.from(V)},
 /* Zeit seit den letzten drei Schlägen in der Kugel */
 alter=t=>{const L=S.slice(8,20).filter(s=>s<=t).slice(-3).reverse().map(s=>t-s);return[L[0]??9,L[1]??9,L[2]??9,0]},
 /* Lichtstriche der schnellen Fahrt: Stärke, Weg, Blitz */
 strom=t=>{const a=AUFTAKTSOG+.16,L=S[6]-a,u=klein((t-a)/L);if(t<a||t>INNEN+1)return[0,0,0,0];const vor=t<S[6];return[vor?u**1.5*1.5*(1-.5*weich(teil(u,.72,1))):(.62+.5*Math.exp(-(t-S[6])*5)+(t<S[7]?0:.5*Math.exp(-(t-S[7])*5))+.5*teil(t,INNEN-.35,INNEN))*(1-weich(teil(t,INNEN-.04,INNEN+.34))),vor?(t-a)*(1.1+2.1*u):3.2*L+3.9*(t-S[6]),vor?u**5*.26:.26*Math.exp(-(t-S[6])*6)+.34*teil(t,INNEN-.22,INNEN)**2*Math.exp(-Math.max(0,t-INNEN)*6),0]};
 /* wie weit die Mitte des Tunnels in der Tiefe z neben der Blickrichtung liegt, und der Rand eines Felds; beides wie in den Schattierern unten */
 const biege=(s,z,wie)=>{const p=s=>[Math.sin(s*.085)*3.4,Math.cos(s*.067+.6)*2.1],a=p(s),b=p(s+.5),c=p(s+z);return[0,1].map(i=>(c[i]-a[i]-(b[i]-a[i])*2*z)*wie)},
  rand=([x,y,b,h],r,u)=>{const X=b/2-r,Y=h/2-r,k=Math.PI/2*r,o=(c,s,w)=>[x+c*X+r*Math.cos(w),y+s*Y+r*Math.sin(w)];let s=u*(4*(X+Y)+4*k);for(const[c,v,w,l]of[[1,-1,-Math.PI/2,2*X],[1,1,0,2*Y],[-1,1,Math.PI/2,2*X],[-1,-1,Math.PI,2*Y]]){if(s<l){const[a,e]=o(c,v,w),n=[Math.sin(w),-Math.cos(w)];return[a+n[0]*(l-s),e+n[1]*(l-s)]}s-=l;if(s<k)return o(c,v,w+s/r);s-=k}return o(-1,-1,-Math.PI/2)};
 const Z=i=>S[i].toFixed(3),F3=x=>x.toFixed(3),
 /* der Tunnel krümmt sich: um so viel liegt seine Mitte in der Tiefe z neben der Blickrichtung. Y: Weg, wie krumm */
 BIEGE=`uniform vec4 Y;vec2 pfad(float s){return vec2(sin(s*.085)*3.4,cos(s*.067+.6)*2.1);}
vec2 biege(float z){vec2 a=pfad(Y.x),b=(pfad(Y.x+.5)-a)*2.;return (pfad(Y.x+z)-a-b*z)*Y.y;}
`,
 NETZV=`uniform vec4 V[5];uniform vec4 X,FR[9],FT[9],FZ;
/* Platz an der Wand des Tunnels, von der Kamera aus: Reifen, Längsbahnen, Platten und Staub. Liefert dazu das Licht. */
vec4 tunnel(vec3 h,float z1){const float L=30.,A=1.5;float w=h.z*6.2831853,z=h.y*L,r=${F3(TUNNEL)},l=.16+.75*z1*z1*z1;
 if(h.x<.34)z=floor(h.y*20.)*A;
 else if(h.x<.52)w=(floor(h.z*16.)+.5)/16.*6.2831853;
 else if(h.x<.84){float i=floor(h.z*16.),j=floor(h.y*20.);if(fract(sin(i*12.9898+j*78.233)*43758.5453)>.34){z=j*A;l*=.7;}else{w=(i+.14+.72*fract(h.z*16.))/16.*6.2831853;z=(j+.16+.68*fract(h.y*20.))*A;l=.10+.30*z1*z1;}}
 else{r*=.35+.58*fract(h.x*41.);l=.7*z1*z1;}
 z=mod(z-Y.x,L)+.05;w+=Y.z;float stoss=0.;for(int i=6;i<8;i++){float x=T.x-(i==6?${Z(6)}:${Z(7)});if(x>0.)stoss+=exp(-pow((z-x*30.)*.45,2.))*exp(-x*1.5);}
 l=(l*(.62+.7*T.y)+1.5*stoss*(.2+z1))*smoothstep(L,L-9.,z)*exp(-z*.045)*smoothstep(.15,1.1,z);return vec4(cos(w)*r,sin(w)*r,-z,l);}
/* Platz im Geflecht, und das Licht: Funken laufen auf den Kanten, mit jedem Schlag geht eine Welle darüber */
vec4 netz(float z1){int k=int(c.w/128.);float s=c.w-float(k)*128.,ph=floor(s)/127.,u=fract(s),t=T.x;vec3 p=c.xyz;float q=length(p),hoch=p.y/max(q,.001);p*=V[k].z;p.xz=dr(p.xz,V[k].x);p.yz=dr(p.yz,V[k].y);q*=V[k].z;
 float l=k<3?(u>.97?.85+.9*z1:.15+.42*z1*z1*z1):k==3?.20+.95*z1*z1:.06+.6*pow(z1,6.);
 if(k<3){if(u<.97)l+=1.3*pow(fract(u*.55+ph*7.31-t*(.30+.45*ph)),16.);float a=acos(clamp(hoch,-1.,1.))*.3183,w=0.;for(int i=0;i<3;i++){float x=X[i];w+=exp(-pow((a-x*(1.5+.35*float(k))+.06)*6.5,2.))*exp(-x*1.3);}l+=.95*w*(.25+z1);}
 l*=mix(.55,1.,smoothstep(1.5,6.,K.z));return vec4(p,l*V[k].w*(k<4?mix(.34,1.15,smoothstep(-q,q,blick(p).z+K.z)):1.));}
/* Rand eines Felds: f = Mitte und Maß, r = Eckradius, u = wie weit herum, oben links beginnend */
vec2 rand(vec4 f,float r,float u){vec2 h=f.zw*.5-r,g=2.*h;float k=1.5707963*r,s=u*(2.*(g.x+g.y)+4.*k),a;vec2 p;
 if(s<g.x)p=vec2(s-h.x,-h.y-r);else if((s-=g.x)<k){a=s/r;p=vec2(h.x,-h.y)+r*vec2(sin(a),-cos(a));}
 else if((s-=k)<g.y)p=vec2(h.x+r,s-h.y);else if((s-=g.y)<k){a=s/r;p=h+r*vec2(cos(a),sin(a));}
 else if((s-=k)<g.x)p=vec2(h.x-s,h.y+r);else if((s-=g.x)<k){a=s/r;p=vec2(-h.x,h.y)+r*vec2(-sin(a),cos(a));}
 else if((s-=k)<g.y)p=vec2(-h.x-r,h.y-s);else{a=(s-g.y)/r;p=-h+r*vec2(-cos(a),-sin(a));}return f.xy+p;}
`,
 /* Der Lichtstrom der Fahrt, das Licht im Kern und die Wellen, die von ihm ausgehen. O: wie strom(). E: Mitte des Kerns, Größe, Stärke. M: Halbmesser und Stärke der beiden Wellen in Bildpunkten. */
 LICHTF=`uniform vec4 O,E,M;out vec4 f;
float w2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){vec2 p=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y)*2.;float l=length(p);vec3 k=vec3(0.);
 if(O.x>0.){float w=atan(p.y,p.x)/6.2831853+.5,z=log(l+.02)*.46;for(int i=0;i<3;i++){float fi=float(i),n=64.+46.*fi,g=floor(w*n),h=w2(vec2(g,fi*7.+1.)),h2=w2(vec2(g+31.,fi)),x=fract(w*n)-.5,r=fract(O.y*(.6+.8*h)-z+h*13.);k+=mix(vec3(.10,.34,.95),vec3(.80,.93,1.),h2*h2)*exp(-x*x*(26.+40.*h))*exp(-r*4.2)*smoothstep(0.,.03,r)*step(.35,h2)*smoothstep(.05,.45,l)*O.x;}}
 if(O.z>0.)k+=(vec3(.10,.34,.95)*exp(-l*1.5)*1.1+vec3(.50,.80,1.)*exp(-l*l*2.2)*.8+vec3(.9,.97,1.)*exp(-l*l*9.)*.9)*O.z*.85;
 vec2 e=gl_FragCoord.xy-vec2(E.x,R.y-E.y);float d=length(e),m=d/E.z;if(E.w>0.)k+=E.w*(vec3(.93,.98,1.)*exp(-m*m*30.)*1.1+vec3(.44,.80,1.)*exp(-m*5.)*.5+vec3(.10,.31,.84)*exp(-m*1.7)*.24);
 for(int i=0;i<2;i++){vec2 o=i==0?M.xy:M.zw;if(o.y<=0.)continue;float x=(d-o.x)/R.z,zu=atan(e.y,e.x);
  /* vorn eine feine helle Linie, dahinter ein Schleier, der ausläuft */
  k+=o.y*(vec3(.93,.98,1.)*exp(-x*x*.10)*.85+vec3(.44,.80,1.)*(exp(-x*x*.0022)*.42+(x<0.?exp(x*.020)*.20:0.))+vec3(.10,.31,.84)*(x<0.?exp(x*.007)*.20:exp(-x*.018)*.26));}
 k=1.-exp(-k*1.05);f=vec4(k,0.);}`,
 /* was von diesem Bild noch steht, während die Welle die Seite freigibt: 1 davor, 0 dahinter */
 MASKEF=`uniform vec4 E,M;out vec4 f;void main(){float d=length(gl_FragCoord.xy-vec2(E.x,R.y-E.y));f=vec4(0.,0.,0.,smoothstep(M.x,M.x+M.z,d));}`;
 return{WECHSEL,VOR,NACH,AB,INNEN,TUNNEL,RADIEN,punkte,weg,fahrt,eng,lage,alter,strom,biege,rand,BIEGE,NETZV,LICHTF,MASKEF}}
