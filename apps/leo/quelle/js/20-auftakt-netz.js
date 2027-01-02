/* Was im Auftakt auf die Weltkugel folgt, bis die Seite dasteht, im Takt des Schlagzeugs:
   9,34 zerspringt die Erde: Aus ihrer Mitte fliegen die Bauteile eines Reaktors hinaus und schweben ringsum im Raum, feine Linien zeigen, wohin jedes gehört –
   ab 10,70 setzt er sich zusammen: mit jedem Schlag fliegt eine Gruppe heran und rastet ein, erst der Kern, dann Spulen, Platten und Gehäuse, und ein Ring aus Skalen legt sich darum –
   12,81 sitzt alles, er zündet, und aus seinem Licht wird eine große Kugel aus drei Geflechten ineinander –
   ab 13,34 zieht sich die Kugel Schlag für Schlag zum Kern der Seite zusammen, und was übrig ist, fliegt hinaus und zeichnet die Felder der Seite genau dorthin, wo sie stehen –
   17,01 läuft vom Kern eine Welle nach außen, und wo sie war, steht die echte Seite.
   auftaktNetz() gibt alles her, passend zu den Anschlägen, die gerade gelten: punkte(n) die Plätze im Geflecht, bauteile(n) die in den Teilen, teile(t) und lage(t), wo was ist, fahrt(t) die Kamera, und die Schattierer dazu. 20-auftakt-bild.js malt damit. */
function auftaktNetz(){const S=AUFTAKTSCHLAG,U=Math.PI*2,ACHTEL=.27,E=2.18,/* von hier an die Bauteile statt der Weltkugel; der Wechsel liegt kurz vor dem Anschlag, mitten im Flug der Punkte */WECHSEL=S[6]-.03,/* so lange vorher und nachher fliegen die Punkte der Erde in die Teile */VOR=.30,NACH=.30,AB=WECHSEL-VOR,/* der Reaktor zündet mit S[12], und bis hierhin ist aus ihm die Kugel geworden */INNEN=S[12]+.36,
 /* Halbmesser der drei Geflechte von außen nach innen, und des Kerns darin */RADIEN=[2.30,1.58,.98,.44],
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
 /* Die Bauteile des Reaktors, gruppenweise von innen nach außen: wie viele, Halbmesser und halbe Breite des Bogens, halbe Dicke, Länge in Umläufen, der Schlag, mit dem sie einrasten, so viele Achtel danach, und wie weit draußen sie vorher schweben */
 TEIL=[[1,.085,.085,.030,1,8,0,0],[10,.240,.050,.052,.076,9,0,1.55],[3,.340,.019,.034,.300,9,1,1.95],[6,.430,.042,.030,.142,10,0,1.75],[2,.522,.022,.016,.470,10,1,2.25],[8,.628,.050,.062,.106,11,0,2.15],[4,.744,.030,.088,.075,11,1,2.65]].flatMap(([n,r,b,d,l,s,a,weit],g)=>Array.from({length:n},(_,j)=>({g,j,n,r,b,d,l,weit,m:j/n+[.25,.05,.10,.083,.25,.0625,.125][g],/* gegenüberliegende zugleich, die nächsten einen Hauch später */T:S[s]+a*ACHTEL+(n>3?(j%(n/2))*.030:j*.03)}))),
 /* wie eine Sache heranfliegt: erst langsam, dann mit Wucht, und ein kurzes Nachfedern */
 heran=x=>x<1?1-klein(x)**3.4:0,
 /* Lage aller Bauteile, je Teil zwei mal vier Werte. A: Mitte im Raum und Maß. B: um welche Achse es gekippt ist, wie weit, wie weit der Reaktor gedreht ist, Licht; über 1,3 glüht es. hoch: Auf dem Handy schweben sie eher darüber und darunter. */
 teile=(t,laut=.6,hoch=false)=>{const A=new Float32Array(TEIL.length*4),B=new Float32Array(TEIL.length*4),auf=aus((t-S[6]+.02)/.95),rast=[8,9,10,11,12].reduce((a,i)=>a+aus((t-S[i]+.01)/.34),0),fest=Math.max(0,t-S[12]);
  TEIL.forEach((p,i)=>{const h=(i*.6180339887+.31)%1,h2=(i*.7548776662+.17)%1,h3=(i*.5698402910+.53)%1,v=h2<.5?-1:1,e=p.weit?heran((t-p.T+.50)/.50):0,nach=t-p.T,sitz=nach>0?Math.exp(-nach*7):0,/* Gruppe gegen Gruppe, mit jedem Schlag eine Raste */dreh=(p.g%2?-1:1)*(rast*.085+.10*Math.max(0,t-S[8])+1.5*fest*fest),
   w=p.m*U+dreh,/* gleichmäßig ringsum verteilt, damit sie sich nicht verdecken */w2=(i*.3819660113+.04)%1*U+.10*(t-S[6])*v,weit=p.weit*(.78+.50*h3),c=[Math.cos(w)*p.r*E,Math.sin(w)*p.r*E,0],d=[Math.cos(w2)*weit*(hoch?.70:1.22),Math.sin(w2)*weit*(hoch?1.10:.66)+.05*Math.sin(t*1.9+i),(((i*.2360679775+.11)%1)-.45)*4.2*Math.min(1,p.weit)],bo=Math.sin(Math.PI*(1-e))*(p.weit?.30:0),feder=nach>0?.05*Math.exp(-nach*10)*Math.sin(nach*40):0;
   A.set([((c[0]*(1-e)+d[0]*e)-d[1]*bo*.5*v)*auf,((c[1]*(1-e)+d[1]*e)+d[0]*bo*.5*v)*auf,(c[2]*(1-e)+d[2]*e+feder*(1+p.g*.3))*auf,auf*(1+.12*e)+.06*sitz],i*4);
   B.set([h*U,v*(.45+.95*h3+.30*(t-S[6]))*e,dreh,(.62+.40*laut)*(1-.25*e)+1.25*sitz+.9*Math.exp(-Math.max(0,t-S[6])*3.2)+(fest?1.1*Math.exp(-fest*5):0)],i*4)});return{A,B}},
 /* Punkte in den Teilen: Ort im fertigen Reaktor und, in einer Zahl, zu welchem Teil er gehört. Ab 100 liegen sie auf der Linie von dort, wo ein Teil hingehört, zu dort, wo es ist; ab 300 schweben sie frei. */
 bauteile=n=>{const D=new Float32Array(n*4),zuf=Math.random,last=[];let su=0;for(const p of TEIL)last.push(su+=(p.g?.35:1.3)+p.r*p.l*U*(p.b+p.d)*16);
  for(let i=0;i<n;i++){const u=(i*.7548776662+.41)%1,z=()=>zuf()*2-1;if(u<.84){const x=zuf()*su,j=last.findIndex(v=>x<=v),p=TEIL[j];let r,w,d;const k=zuf();
     if(!p.g){/* der Kern: Scheiben und drei Flügel */w=zuf()*U;r=.168*Math.sqrt(zuf());d=p.d*z();if(k<.45){r=[.058,.110,.160][Math.floor(zuf()*3)]+z()*.002}else if(k<.75){w=(Math.floor(zuf()*3)+.5*zuf()*(1-r/.2))/3*U}}
     else{const B1=z(),W=zuf(),D1=z(),s=()=>zuf()<.5?-1:1;let b=B1,a=W,c=D1;
      if(k<.50){/* Kanten */const q=zuf();if(q<.62){b=s();c=s()}else if(q<.82){a=zuf()<.5?0:1;c=s()}else{a=zuf()<.5?0:1;b=s()}}
      else if(p.g===1){/* Wicklung: Schlaufen um die Spule */a=(Math.floor(zuf()*9)+.5)/9;if(zuf()<.5)b=s();else c=s()}
      else if(p.g===5||p.g===3){/* Raster auf der Vorderseite */c=s();if(zuf()<.6){b=Math.round(b*2.5)/2.5;a=Math.round(a*14)/14}}else if(zuf()<.5)b=s();else c=s();
      r=p.r+b*p.b;w=(p.m+(a-.5)*p.l)*U;d=c*p.d}
     D.set([Math.cos(w)*r*E,Math.sin(w)*r*E,d*E,j],i*4)}
   else if(u<.91){const j=1+Math.floor(zuf()*(TEIL.length-1));D.set([z()*.006,z()*.006,z()*.006,100+j+.98*(Math.floor(zuf()*34)+.5)/34],i*4)}
   else{const y=z(),l=zuf()*U,q=Math.sqrt(1-y*y),r=1.4+3.4*zuf();D.set([q*Math.cos(l)*r,y*r,q*Math.sin(l)*r,300],i*4)}}return D},
 /* die Umrisse der Teile für das kleine Bild: je Teil vierundzwanzig Stellen, in derselben Form wie bauteile() */
 umrisse=()=>Float32Array.from(TEIL.flatMap((p,j)=>Array.from({length:24},(_,i)=>{const a=(p.m+((i<12?i:23-i)/11-.5)*p.l)*U,r=(p.r+(i<12?p.b:p.g?-p.b:p.b*.3))*E;return[Math.cos(a)*r,Math.sin(a)*r,0,j]}).flat())),
 /* derselbe Ort in Zahlen, für das kleine Bild: wie teilOrt() unten */
 ort=(D,i,T)=>{let x=D[i*4],y=D[i*4+1],z=D[i*4+2];const k=D[i*4+3];if(k>=300)return[x,y,z];const j=Math.floor(k>=100?k-100:k),p=TEIL[j],w=p.m*U,a=j*4,A=T.A,B=T.B,cs=Math.cos(B[a+2]),sn=Math.sin(B[a+2]),mx=Math.cos(w)*p.r*E,my=Math.sin(w)*p.r*E;
  if(k>=100){const u=k-100-j;return[(mx*cs-my*sn)*(1-u)+A[a]*u,(mx*sn+my*cs)*(1-u)+A[a+1]*u,A[a+2]*u]}x-=mx;y-=my;[x,y]=[x*cs-y*sn,x*sn+y*cs];const nx=Math.cos(B[a]),ny=Math.sin(B[a]),c=Math.cos(B[a+1]),s=Math.sin(B[a+1]),m=(nx*x+ny*y)*(1-c),g=A[a+3];return[(x*c+ny*z*s+nx*m)*g+A[a],(y*c-nx*z*s+ny*m)*g+A[a+1],(z*c+(nx*y-ny*x)*s)*g+A[a+2]]},
 /* Die Kamera: Abstand, Schwenk, Neigung, Rollen. Sie kreist um die schwebenden Teile, steht zur Zündung genau davor, wird zurückgestoßen und endet vor dem Kern der Seite. Hochkant ist weniger Platz zur Seite, aber mehr darüber. */
 BAHN=bogen([[WECHSEL,4.6,1.10,.42,.16],[S[7],6.7,.74,.30,.08],[S[8],6.5,.40,.24,.03],[S[9],6.3,.06,.20,-.02],[S[10],6.1,-.30,.15,-.04],[S[11],6.2,-.34,.10,-.02],[S[12],6.1,-.06,.02,0],[S[12]+.42,8.3,.22,.10,0],[S[14],8.0,.46,.10,-.02],[S[17],6.5,.20,.02,0],[S[19],6,0,0,0]]),fahrt=(t,eng)=>{const k=BAHN(t),f=eng?1+.12*(1-teil(t,S[11],S[12]))-.22*teil(t,S[12],INNEN)*(1-teil(t,S[13],S[18])):1;return[0,0,k[0]*f,k[1],k[2],k[3]]},
 /* wie weit sie schon zum Kern zusammengezogen ist, Schlag für Schlag */
 eng=t=>[13,14,15,16,17].reduce((a,i)=>a+aus((t-S[i]+.02)/.42),0)/5,
 /* Lage der fünf Schichten: Drehung, Kippung, Maß, Licht */
 lage=(t,laut)=>{const z=eng(t),V=[];for(let k=0;k<5;k++){let w=[.16,-.26,.40,.8,.05][k]*(t-INNEN)+k*1.3,l=.60+.45*laut;for(let i=12;i<20;i++){const x=t-S[i];if(x<-.02||k>2)continue;w+=[1,-1,1][k]*(i<13?.30:.20)*aus((x+.02)/.34);l+=(i<13?1.0:.55)*Math.exp(-Math.max(0,x)*6)}V.push(w,[.38,-.55,.9,0,.1][k]*(1-.75*z),1+([.418,.58,.60,.72,.5][k]-1)*z+.016*laut,l)}return Float32Array.from(V)},
 /* Zeit seit den letzten drei Schlägen */
 alter=t=>{const L=S.slice(6,20).filter(s=>s<=t).slice(-3).reverse().map(s=>t-s);return[L[0]??9,L[1]??9,L[2]??9,0]},
 /* das ganze Bild leuchtet kurz auf: wenn die Erde zerspringt und wenn der Reaktor zündet */
 blitz=t=>[[6,.42,10],[12,.60,6]].reduce((a,[i,v,ab])=>a+v*(t<S[i]?teil(t,S[i]-.07,S[i])**2:Math.exp(-(t-S[i])*ab)),0),
 /* der Rand eines Felds, wie im Schattierer unten */
  rand=([x,y,b,h],r,u)=>{const X=b/2-r,Y=h/2-r,k=Math.PI/2*r,o=(c,s,w)=>[x+c*X+r*Math.cos(w),y+s*Y+r*Math.sin(w)];let s=u*(4*(X+Y)+4*k);for(const[c,v,w,l]of[[1,-1,-Math.PI/2,2*X],[1,1,0,2*Y],[-1,1,Math.PI/2,2*X],[-1,-1,Math.PI,2*Y]]){if(s<l){const[a,e]=o(c,v,w),n=[Math.sin(w),-Math.cos(w)];return[a+n[0]*(l-s),e+n[1]*(l-s)]}s-=l;if(s<k)return o(c,v,w+s/r);s-=k}return o(-1,-1,-Math.PI/2)};
 /* ein Punkt des fertigen Reaktors dort, wo sein Teil gerade ist */
 const TEILV=`uniform vec4 TA[${TEIL.length}],TB[${TEIL.length}];const vec2 MITTE[${TEIL.length}]=vec2[${TEIL.length}](${TEIL.map(p=>`vec2(${(Math.cos(p.m*U)*p.r*E).toFixed(4)},${(Math.sin(p.m*U)*p.r*E).toFixed(4)})`).join()});
vec3 teilOrt(vec3 p,int j){vec4 A=TA[j],B=TB[j];p.xy=dr(p.xy-MITTE[j],B.z);vec3 n=vec3(cos(B.x),sin(B.x),0.);float c=cos(B.y),s=sin(B.y);return(p*c+cross(n,p)*s+n*dot(n,p)*(1.-c))*A.w+A.xyz;}
`,
 NETZV=`uniform vec4 V[5];uniform vec4 X,FR[9],FT[9],FZ,KN,BN;
/* die Kamera dieses Teils; die der Erde steht daneben, solange beide zu sehen sind */
vec3 blickN(vec3 p){vec3 v=p;v.xz=dr(v.xz,BN.x);v.yz=dr(v.yz,BN.y);v.xy=dr(v.xy,BN.z);return v-KN.xyz;}
/* Platz in den Bauteilen, und das Licht: Mit jedem Schlag läuft eine Welle vom Kern hinaus über alles, was schon sitzt */
vec4 werk(float z1){int j=int(e.w);float t=T.x;if(j<100){vec3 q=teilOrt(e.xyz,j);float r=length(e.xy),an=TB[j].w,l=(.07+.55*z1*z1*z1)*an,w=0.;for(int i=0;i<3;i++){float x=X[i];w+=exp(-pow((r-x*3.4)*3.4,2.))*exp(-x*2.2);}return vec4(q,l+w*(.15+.8*z1)*step(abs(TB[j].y),.01));}
 if(j<300){float u=fract(e.w)*1.02;j-=100;vec3 a=vec3(dr(MITTE[j],TB[j].z),0.),q=mix(a,TA[j].xyz,u)+e.xyz;float w=distance(a,TA[j].xyz);return vec4(q,(.20+.9*pow(fract(u+t*.9+float(j)*.37),9.))*smoothstep(.25,.9,w)*min(1.,TA[j].w*TA[j].w)*(.5+.5*z1));}
 vec3 q=e.xyz;q.xz=dr(q.xz,t*.07);return vec4(q*mix(.25,1.,TA[0].w),.05+.5*pow(z1,7.));}
/* Platz im Geflecht, und das Licht: Funken laufen auf den Kanten, mit jedem Schlag geht eine Welle darüber */
vec4 netz(float z1){int k=int(c.w/128.);float s=c.w-float(k)*128.,ph=floor(s)/127.,u=fract(s),t=T.x;vec3 p=c.xyz;float q=length(p),hoch=p.y/max(q,.001);p*=V[k].z;p.xz=dr(p.xz,V[k].x);p.yz=dr(p.yz,V[k].y);q*=V[k].z;
 float l=k<3?(u>.97?.85+.9*z1:.15+.42*z1*z1*z1):k==3?.20+.95*z1*z1:.06+.6*pow(z1,6.);
 if(k<3){if(u<.97)l+=1.3*pow(fract(u*.55+ph*7.31-t*(.30+.45*ph)),16.);float a=acos(clamp(hoch,-1.,1.))*.3183,w=0.;for(int i=0;i<3;i++){float x=X[i];w+=exp(-pow((a-x*(1.5+.35*float(k))+.06)*6.5,2.))*exp(-x*1.3);}l+=.95*w*(.25+z1);}
 l*=V[k].w*(k<4?mix(.34,1.15,smoothstep(-q,q,blickN(p).z+KN.z)):1.);return vec4(p,l);}
/* Rand eines Felds: f = Mitte und Maß, r = Eckradius, u = wie weit herum, oben links beginnend */
vec2 rand(vec4 f,float r,float u){vec2 h=f.zw*.5-r,g=2.*h;float k=1.5707963*r,s=u*(2.*(g.x+g.y)+4.*k),a;vec2 p;
 if(s<g.x)p=vec2(s-h.x,-h.y-r);else if((s-=g.x)<k){a=s/r;p=vec2(h.x,-h.y)+r*vec2(sin(a),-cos(a));}
 else if((s-=k)<g.y)p=vec2(h.x+r,s-h.y);else if((s-=g.y)<k){a=s/r;p=h+r*vec2(cos(a),sin(a));}
 else if((s-=k)<g.x)p=vec2(h.x-s,h.y+r);else if((s-=g.x)<k){a=s/r;p=vec2(-h.x,h.y)+r*vec2(-sin(a),cos(a));}
 else if((s-=k)<g.y)p=vec2(-h.x-r,h.y-s);else{a=(s-g.y)/r;p=-h+r*vec2(-cos(a),-sin(a));}return f.xy+p;}
`,
 /* Das Aufleuchten, das Licht im Kern und die Wellen, die von ihm ausgehen. O: wie stark es aufleuchtet. E: Mitte des Kerns, Größe, Stärke. M: Halbmesser und Stärke der beiden Wellen in Bildpunkten. */
 LICHTF=`uniform vec4 O,E,M;out vec4 f;
void main(){vec2 p=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y)*2.;float l=length(p);vec3 k=vec3(0.);
 if(O.x>0.)k+=(vec3(.06,.24,.95)*exp(-l*1.7)*1.0+vec3(.34,.70,1.)*exp(-l*l*5.)*.7+vec3(.9,.97,1.)*exp(-l*l*22.)*1.3)*O.x*.85;
 vec2 e=gl_FragCoord.xy-vec2(E.x,R.y-E.y);float d=length(e),m=d/E.z;if(E.w>0.)k+=E.w*(vec3(.93,.98,1.)*exp(-m*m*30.)*1.1+vec3(.44,.80,1.)*exp(-m*5.)*.5+vec3(.10,.31,.84)*exp(-m*1.7)*.24);
 for(int i=0;i<2;i++){vec2 o=i==0?M.xy:M.zw;if(o.y<=0.)continue;float x=(d-o.x)/R.z,zu=atan(e.y,e.x);
  /* vorn eine feine helle Linie, dahinter ein Schleier, der ausläuft */
  k+=o.y*(vec3(.93,.98,1.)*exp(-x*x*.10)*.85+vec3(.44,.80,1.)*(exp(-x*x*.0022)*.42+(x<0.?exp(x*.020)*.20:0.))+vec3(.10,.31,.84)*(x<0.?exp(x*.007)*.20:exp(-x*.018)*.26));}
 k=1.-exp(-k*1.05);f=vec4(k,0.);}`,
 /* was von diesem Bild noch steht, während die Welle die Seite freigibt: 1 davor, 0 dahinter */
 MASKEF=`uniform vec4 E,M;out vec4 f;void main(){float d=length(gl_FragCoord.xy-vec2(E.x,R.y-E.y));f=vec4(0.,0.,0.,smoothstep(M.x,M.x+M.z,d));}`;
 return{WECHSEL,NACH,AB,INNEN,TEIL,RADIEN,punkte,bauteile,umrisse,teile,ort,fahrt,eng,lage,alter,blitz,rand,TEILV,NETZV,LICHTF,MASKEF}}
