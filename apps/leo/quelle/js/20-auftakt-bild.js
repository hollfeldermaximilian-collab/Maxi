/* Das Bild des Auftakts, ganz auf der Grafikkarte: Licht fließt wie Seide durch das Schwarz, daraus werden drei Buchstaben aus Glas,
   und die zerfallen in genau die Punkte, aus denen der Kern besteht. Alles rechnet aus der Zeit allein: Fallen Bilder aus, bleibt der Takt.
   auftaktMaler(leinwand, ort) gibt {mal(t,warte), weg()} zurück oder null, wenn das Gerät es nicht kann. ort() sagt, wo der Name steht: {x,y,h}.
   Die Einsätze der Aufnahme: 0,73 Licht – 2,89 Name – 5,06 Learn – 6,14 Evolve – 7,17 Optimize – 7,69 Zerfall. */
const AUFTAKTSCHLAG=[.73,2.89,5.06,6.14,7.17,7.69];
/* Maße des Namens in Versalhöhen, von der Mitte aus: L, Punkt, E, Punkt, O, Punkt. Sie gelten für das Glas und für die Punkte, in die es zerfällt. */
const LEOFORM={breite:3.86,L:-1.93,p1:-1.075,E:-.70,p2:.175,O:1.04,p3:1.81};
const LEOECKEN=(()=>{const r=.045,s=.215,a=r,b=1-r,c=s-r,L=[[a,a],[.63-r,a],[.63-r,c],[c,c],[c,b],[a,b]],w=.64-r,m=.58-r,u=(1-s)/2+r,o=(1+s)/2-r,k=1-s+r,E=[[a,a],[w,a],[w,c],[c,c],[c,u],[m,u],[m,o],[c,o],[c,k],[w,k],[w,b],[a,b]];return[...L.map(p=>[p[0]+LEOFORM.L,p[1]-.5]),...E.map(p=>[p[0]+LEOFORM.E,p[1]-.5])].map(p=>`vec2(${p.map(v=>v.toFixed(4))})`).join()})();
function leoPunkte(n){const s=.215,F=LEOFORM,T=[[F.L,-.5,s,1],[F.L+s,-.5,.63-s,s],[F.E,-.5,s,1],[F.E+s,-.5,.64-s,s],[F.E+s,-.5+(1-s)/2,.58-s,s],[F.E+s,.5-s,.64-s,s]],K=[F.p1,F.p2,F.p3],A=T.map(t=>t[2]*t[3]),r1=.535,r0=r1-s,rp=.118,AO=Math.PI*(r1*r1-r0*r0),AP=Math.PI*rp*rp,ganz=A.reduce((a,b)=>a+b)+AO+3*AP,aus=new Float32Array(n*2);
 for(let i=0;i<n;i++){let u=((i*.7548776662)%1)*ganz,v=(i*.5698402910)%1,w=(i*.3819660113+.13*Math.sin(i))%1,k=0;w=(w+1)%1;for(;k<T.length&&u>A[k];k++)u-=A[k];
  if(k<T.length){aus[i*2]=T[k][0]+v*T[k][2];aus[i*2+1]=T[k][1]+w*T[k][3];continue}
  if(u<AO){const r=Math.sqrt(r0*r0+w*(r1*r1-r0*r0)),a=v*6.28319;aus[i*2]=F.O+Math.cos(a)*r;aus[i*2+1]=Math.sin(a)*r;continue}
  const r=Math.sqrt(w)*rp,a=v*6.28319;aus[i*2]=K[Math.min(2,Math.floor((u-AO)/AP))]+Math.cos(a)*r;aus[i*2+1]=-.5+rp+Math.sin(a)*r}
 return aus}
function auftaktMaler(leinwand,ort){let g=null;try{g=leinwand.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'high-performance'})}catch{}if(!g)return null;
 const KOPF=`#version 300 es
precision highp float;uniform vec4 R,E,N,B;uniform float T,Z;`,
 VOLL=`#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`,
 /* Seide: ein weich gefaltetes Lichttuch. Jede Falte hat eine helle Kante und läuft nach einer Seite ins Schwarz aus. */
 SEIDE=KOPF+`out vec4 f;
float falte(float w,float b){float s=smoothstep(-.09*b,.13*b,w),u=max(w,0.)/b;return s*exp(-u*1.75)*(1.+.30*sin(u*15.+.6)*exp(-u*1.2)*smoothstep(.12,.5,u));}
void main(){vec2 p=(gl_FragCoord.xy/R.zw*2.-1.)*vec2(R.x/R.y,1.);float m=max(R.x/R.y,1.),t=B.x;vec2 q=p*mix(1.6,1.,smoothstep(.5,1.1,R.x/R.y))/vec2(mix(1.,m*.62,.9),1.);
float a=.62*sin(q.x*1.15+t*.31)+.26*sin(q.x*2.3-t*.43+1.7)+.10*sin(q.x*4.1+t*.52+.6),c=.5*sin(q.x*1.5-t*.27+2.4)+.3*sin(q.x*2.05+t*.36),d=.55*sin(q.x*.9+t*.22+4.1)-.24*sin(q.x*2.9-t*.4);
float dicke=.34+.2*sin(q.x*1.3-t*.33+.8),l=0.;
l+=1.00*falte(q.y-a*.62+.06,dicke)*(.55+.45*sin(q.x*1.9+t*.5+1.));
l+=.72*falte(-(q.y-c*.7-.10),dicke*1.25)*(.5+.5*sin(q.x*1.4-t*.42+2.6));
l+=.58*falte(q.y-d*.8-.22,dicke*.8)*(.5+.5*sin(q.x*2.4+t*.37+5.));
l+=.42*falte(-(q.y+a*.5+.34),dicke*1.5)*(.5+.5*sin(q.x*1.1+t*.3+3.));
/* das Licht breitet sich vom Punkt in der Mitte aus */
float r=length(p*vec2(1./m*1.05,.92)),raus=1.-smoothstep(E.y*.55,E.y+.02,r),kern=exp(-r*r*mix(26.,3.2,clamp(E.y*.8,0.,1.)));
float rand=1.-smoothstep(.35,1.18,r);
vec3 kalt=vec3(.50,.66,.92),weiss=vec3(1.,.99,.97);float hell=l*raus*rand*E.x;hell=hell/(1.+.62*hell*hell);
vec3 k=mix(kalt*.62,weiss,smoothstep(.10,.85,hell))*hell*1.25;
k+=mix(kalt,weiss,.45)*kern*E.z;f=vec4(k,1.);}`,
 /* Glas: Abstand zu den Buchstaben, daraus Wölbung, Brechung, Lichtkante */
 GLAS=KOPF+`uniform sampler2D S;uniform float M;out vec4 f;
const float s=.215,re=.045;
/* L und E als Vielecke, um die Rundung der Ecken verkleinert */
const vec2 V[18]=vec2[18](${LEOECKEN});
/* Abstand und Richtung zum nächsten Rand; innen negativ */
vec3 eck(vec2 p,int von,int n){float v=1.;vec3 m=vec3(1e3);for(int i=0;i<n;i++){vec2 a=V[von+i],e=V[von+(i+1)%n]-a,w=p-a,q=w-e*clamp(dot(w,e)/dot(e,e),0.,1.);float d=dot(q,q);if(d<m.x)m=vec3(d,q);bvec3 c=bvec3(w.y>=0.,w.y<e.y,e.x*w.y>e.y*w.x);if(all(c)||all(not(c)))v=-v;}float l=sqrt(m.x);return vec3(v*l-re,v*m.yz/max(l,1e-5));}
vec3 rund(vec2 p,float r){float l=length(p);return vec3(l-r,p/max(l,1e-5));}
vec3 nah(vec3 a,vec3 b){return a.x<b.x?a:b;}
/* je Buchstabe mit seinem Punkt */
void form(vec2 p,out vec3 q,out vec3 m){float y=-.5+.118;vec3 L=nah(eck(p,0,6),rund(p-vec2(${LEOFORM.p1},y),.118)),E=nah(eck(p,6,12),rund(p-vec2(${LEOFORM.p2},y),.118)),O=rund(p-vec2(${LEOFORM.O},0.),.535-s*.5);O.yz*=sign(O.x);O.x=abs(O.x)-s*.5;O=nah(O,rund(p-vec2(${LEOFORM.p3},y),.118));q=vec3(L.x,E.x,O.x);m=nah(L,nah(E,O));}
float rausch(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
#define H(a) fract(sin(dot(i+a,vec2(127.1,311.7)))*43758.5453)
return mix(mix(H(vec2(0,0)),H(vec2(1,0)),u.x),mix(H(vec2(0,1)),H(vec2(1,1)),u.x),u.y);}
vec3 licht(vec2 u,float l){return textureLod(S,clamp(u,.002,.998),l).rgb;}
/* der Raum, der sich im Glas spiegelt: zwei weiche Leuchtflächen, die langsam wandern */
vec3 raum(vec3 n){float w=.35*sin(T*.55),a=smoothstep(.55,.98,dot(n,normalize(vec3(-.45+w,.78,.42)))),b=smoothstep(.72,1.,dot(n,normalize(vec3(.6+w,-.68,.40)))),c=smoothstep(.88,1.,dot(n,normalize(vec3(.75-w,.45,.45))));return vec3(1.)*a*1.15+vec3(.72,.84,1.)*b*.62+vec3(1.)*c*.5;}
void main(){vec2 x=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y),u=gl_FragCoord.xy/R.xy;vec3 grund=licht(u,0.);float deck=1.-E.w;
vec2 p=(x-N.xy)*vec2(1.,-1.)/N.z;vec3 k=grund;float px=1.2/N.z;
if(N.w>-9.&&abs(p.x)<4.2&&abs(p.y)<2.4){vec3 q,m;form(p,q,m);float d=-m.x;
 /* unter dem Namen wird es ruhig, dort stehen gleich die drei Worte */
 k*=1.-M*exp(-pow((p.y+.90)/.36,2.)-pow(p.x/1.9,4.));
 /* Auftritt: das Licht zieht von links nach rechts hindurch und lässt Glas zurück */
 float front=N.w-p.x-.18*p.y,da=smoothstep(-.02,.5,front),heiss=exp(-abs(front-.30)*5.5)*step(-.4,front);
 /* Zerfall: das Licht zieht noch einmal hindurch, dahinter wird das Glas zu Staub */
 float fra=1.,glut=0.;if(Z>0.){float r=rausch(p*46.)*.16+rausch(p*92.)*.10+.74*(p.x+1.93)/3.86,z=Z*1.22-.12;fra=smoothstep(z,z+.05,r);glut=(1.-smoothstep(z+.03,z+.22,r))*fra*smoothstep(0.,.08,Z);}
 float an=da*fra;vec3 B3=B.yzw;float blitz=q.x<=q.y&&q.x<=q.z?B3.x:q.y<=q.z?B3.y:B3.z;
 /* weicher Schatten hinter dem Glas löst es vom Licht */
 k*=1.-.6*da*(1.-smoothstep(0.,.5,Z))*exp(-max(-d,0.)*7.);
 float drin=smoothstep(-px,px,d);
 if(drin>0.){vec2 n2=m.yz;float w=clamp(d/.075,0.,1.),y=1.-w;vec3 n=normalize(vec3(n2*y*1.2,sqrt(max(w*(2.-w),.0))+.05));
  vec2 br=n2*y*y*N.z/R.xy*.95;vec2 lupe=p*N.z/R.xy*-.16;
  vec3 c=vec3(licht(u-br*1.00+lupe,1.).r,licht(u-br*1.16+lupe,1.).g,licht(u-br*1.32+lupe,1.).b);
  float fr=pow(1.-n.z,2.2);c=c*1.45+vec3(.052,.058,.070)*(1.05+1.5*p.y);c+=raum(n)*(.05+1.7*fr);c+=vec3(.86,.93,1.)*fr*.22;
  c+=mix(vec3(.62,.80,1.),vec3(1.),clamp(.62+p.y*.9,0.,1.))*blitz*(.95+1.1*fr);c+=vec3(1.)*heiss*1.3;c=mix(c,vec3(1.,.99,.97)*1.7,glut);
  k=mix(k,c,drin*an);deck=max(deck,drin*an*.96);}
 /* Schimmer um jeden Buchstaben, wo er gerade leuchtet */
 vec3 um=exp(-max(q,0.)*3.6)*(1.-drin);k+=vec3(.58,.76,1.)*(dot(um,B3)*.34+exp(-max(-d,0.)*4.2)*(1.-drin)*heiss*.42*da);
}
k=1.-exp(-k*1.28);k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+T)*43758.5453)-.5)/255.;
float al=max(deck,max(k.r,max(k.g,k.b)));f=vec4(max(k,0.),clamp(al,0.,1.));}`,
 /* Punkte: aus dem Glas auf den Platz, den jeder im Kern hat */
 PUNKT=KOPF+`in vec2 a;in vec4 z;in vec4 w;out vec4 c;uniform vec4 P;void main(){float v=clamp((P.x-w.x*.15-(a.x+1.93)*.085)/.74,0.,1.),e=v*v*v*(v*(v*6.-15.)+10.),b=sin(3.14159*e);
vec2 s=N.xy+a*vec2(1.,-1.)*N.z,d=z.xy*P.w-s;vec2 q=s+d*e+vec2(-d.y,d.x)*b*(w.y-.5)*.55+(w.zy-.5)*b*N.z*1.5;float fa=floor(z.z),he=fract(z.z)/.98;
gl_Position=vec4(q/R.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);float da=smoothstep(0.,.10,P.x-w.x*.15-(a.x+1.93)*.085);
gl_PointSize=max(1.6,mix(N.z*.021,z.w*P.w,e)*(1.+.8*b*w.x));vec3 k=mix(vec3(1.),fa>.5?vec3(.82,.95,1.):mix(vec3(.16,.44,1.),vec3(.34,.77,1.),w.w),e*e);c=vec4(k,da*P.y*mix(1.,he,e));}`,
 PUNKTF=`#version 300 es
precision highp float;in vec4 c;out vec4 f;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p),a=min(exp(-r*4.6)*c.a,1.);if(r>1.||a<.004)discard;f=vec4(c.rgb*a,a);}`;
 const bau=(v,q)=>{const p=g.createProgram();for(const[a,t]of[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,q]]){const s=g.createShader(a);g.shaderSource(s,t);g.compileShader(s);if(!g.getShaderParameter(s,g.COMPILE_STATUS)&&!g.isContextLost())throw Error('Auftakt: '+g.getShaderInfoLog(s));g.attachShader(p,s)}g.linkProgram(p);const u={};for(const n of['R','E','N','B','T','Z','S','M','P'])u[n]=g.getUniformLocation(p,n);return{p,u}};
 let seide,glas,punkt;try{seide=bau(VOLL,SEIDE);glas=bau(VOLL,GLAS);punkt=bau(PUNKT,PUNKTF)}catch(e){console.error(e);return null}
 const ecke=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,ecke);g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);
 const tiefe=g.getExtension('EXT_color_buffer_float')||g.getExtension('EXT_color_buffer_half_float'),bild=g.createTexture(),ziel=g.createFramebuffer();let sw=0,sh=0;
 const stoff=(w,h)=>{sw=w;sh=h;g.bindTexture(g.TEXTURE_2D,bild);if(tiefe)g.texImage2D(g.TEXTURE_2D,0,g.RGBA16F,w,h,0,g.RGBA,g.HALF_FLOAT,null);else g.texImage2D(g.TEXTURE_2D,0,g.RGBA8,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.bindFramebuffer(g.FRAMEBUFFER,ziel);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,bild,0)};
 const teil=(t,a,b)=>klemm((t-a)/(b-a)),weich=x=>x*x*(3-2*x),aus=x=>1-(1-x)**3,schlag=(t,s,ab)=>t<s?0:Math.min(1,(t-s)/.05)*Math.exp(-(t-s)*ab);
 const M=AUF.mass={bilder:0,zeiten:[],D:0};let W=0,H=0,D=0,grob=1,zuvor=0,seit=0,geprueft=0,punkte=null,fort=false,flug=0,tAlt=0;
 const messe=()=>{const w=innerWidth,h=innerHeight;if(w===W&&h===H)return;W=w;H=h;let d=Math.min(devicePixelRatio||1,2);while(W*H*d*d>5.2e6)d*=.95;setzeD(d*grob)},setzeD=d=>{D=M.D=d;leinwand.width=Math.round(W*d);leinwand.height=Math.round(H*d);const l=Math.sqrt(1.5e5/(W*H));stoff(Math.max(64,Math.round(W*l)),Math.max(64,Math.round(H*l)))};
 const gem=(p,v)=>{g.useProgram(p.p);const u=p.u;for(const n in v)if(u[n])typeof v[n]==='number'?g.uniform1f(u[n],v[n]):g.uniform4f(u[n],...v[n])},
  flaeche=p=>{const l=g.getAttribLocation(p.p,'p');g.bindBuffer(g.ARRAY_BUFFER,ecke);g.enableVertexAttribArray(l);g.vertexAttribPointer(l,2,g.FLOAT,false,0,0);g.drawArrays(g.TRIANGLES,0,3);g.disableVertexAttribArray(l)};
 /* die Punkte des Kerns: woher (im Namen), wohin (sein Platz jetzt gerade), dazu vier Zufallszahlen */
 const punkteDa=()=>{const n=Math.min(KERN.n,KERN.RUHE),z=new Float32Array(n*4),w=new Float32Array(n*4);for(let i=0;i<n*4;i++)w[i]=i%4===3?KERN.saat(i>>2):Math.random();const b=[leoPunkte(n),z,w].map((d,i)=>{const v=g.createBuffer();g.bindBuffer(g.ARRAY_BUFFER,v);g.bufferData(g.ARRAY_BUFFER,d,i===1?g.DYNAMIC_DRAW:g.STATIC_DRAW);return v});return{n,z,b}};
 leinwand.addEventListener('webglcontextlost',e=>{e.preventDefault();fort=true});
 const mal=(t,warte)=>{if(fort)return;messe();const jetzt=performance.now();if(zuvor){const d=jetzt-zuvor;M.bilder++;M.zeiten.push(d);
   /* zu langsam: gröber rechnen, das Bild bleibt dasselbe */
   if(++seit>17&&jetzt-geprueft>600){seit=0;geprueft=jetzt;const l=M.zeiten.slice(-15).sort((a,b)=>a-b)[7];if(l>21&&grob>.4){grob*=.66;setzeD(D*.66)}}}zuvor=jetzt;
  const S=AUFTAKTSCHLAG,o=ort(),h=o.h*D,N=[o.x*D,o.y*D,h*(1+.035*Math.exp(-Math.max(0,t-S[1])*2.4)+.012*Math.max(0,t-S[1])/4.8),-99];
  /* das Licht: Glimmen, Aufgehen, Atem in der Pause, wieder heller mit jedem Einsatz, am Ende hinaus */
  const kick=1.35*schlag(t,S[0],1.25)+.85*schlag(t,S[1],1.5)+.5*schlag(t,S[2],2)+.5*schlag(t,S[3],2)+.62*schlag(t,S[4],2.2)+.7*schlag(t,S[5],3),ende=1-weich(teil(t,S[5]+.05,8.45)),grund=warte?.30+.05*Math.sin(t*1.1):.62*aus(teil(t,S[0],S[0]+.45))-.26*weich(teil(t,1.5,2.5))+.34*weich(teil(t,2.75,3.2));
  const staerke=(grund+.78*kick)*ende,weit=warte?1.15:t<S[0]?0:.12+2.1*aus(teil(t,S[0],S[0]+1.15)),mitte=(warte?.05:t<S[0]?.20*weich(teil(t,.05,S[0]))*(1+.6*teil(t,.55,S[0])):.20*Math.exp(-(t-S[0])*2.2)+.02)*ende;
  const dt=klemm(t-tAlt,0,.1);tAlt=t;flug+=dt*(.8+2.4*kick);
  if(t>S[1]-.12&&!warte)N[3]=-2.35+5.4*weich(teil(t,S[1]-.12,S[1]+1.05));
  const zer=teil(t,S[5],S[5]+.72),offen=weich(teil(t,S[5]+.05,8.5)),E=[staerke,weit,mitte,offen],R=[W*D,H*D,sw,sh],B=[7+flug,schlag(t,S[2],2.1),schlag(t,S[3],2.1),schlag(t,S[4],2.1)],v={R,E,N,B,T:t,Z:zer,M:warte?0:.86*weich(teil(t,S[2]-.7,S[2]-.05))*(1-weich(teil(t,S[5],S[5]+.4)))};
  g.disable(g.BLEND);g.bindFramebuffer(g.FRAMEBUFFER,ziel);g.viewport(0,0,sw,sh);gem(seide,v);flaeche(seide);g.bindTexture(g.TEXTURE_2D,bild);g.generateMipmap(g.TEXTURE_2D);
  g.bindFramebuffer(g.FRAMEBUFFER,null);g.viewport(0,0,W*D,H*D);gem(glas,v);g.uniform1i(glas.u.S,0);flaeche(glas);
  if(t>=S[5]&&!warte){punkte??=punkteDa();const p=punkte;KERN.orte(p.z,p.n);g.enable(g.BLEND);g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);gem(punkt,{...v,P:[t-S[5],1-weich(teil(t,8.72,8.92)),0,D]});[['a',2],['z',4],['w',4]].forEach(([k,w],i)=>{const l=g.getAttribLocation(punkt.p,k);g.bindBuffer(g.ARRAY_BUFFER,p.b[i]);if(i===1)g.bufferSubData(g.ARRAY_BUFFER,0,p.z);g.enableVertexAttribArray(l);g.vertexAttribPointer(l,w,g.FLOAT,false,0,0)});g.drawArrays(g.POINTS,0,p.n);for(const k of['a','z','w'])g.disableVertexAttribArray(g.getAttribLocation(punkt.p,k))}};
 /* Erst klein messen, was der Rechner schafft. Ohne Grafikchip hielte das große Bild alles an: Dann bleibt es gröber oder ganz weg, und der Name erscheint schlicht. */
 const probe=anteil=>{if(anteil)setzeD(Math.min(devicePixelRatio||1,2)*anteil);const a=performance.now();mal(8);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4));return performance.now()-a};
 messe();const voll=D;probe(.12);M.probe=[probe(),probe(.36)];if(fort||M.probe[0]>70||M.probe[1]>220){g.getExtension('WEBGL_lose_context')?.loseContext();AUF.mass=null;return null}
 if(M.probe[1]>45)setzeD(voll*(grob=.44));else{setzeD(voll);probe()}
 zuvor=flug=tAlt=M.bilder=0;M.zeiten=[];mal(0);zuvor=M.bilder=0;M.zeiten=[];
 return{mal,weg(){g.getExtension('WEBGL_lose_context')?.loseContext()}}}
