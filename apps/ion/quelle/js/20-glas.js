/* Liquid Glass: klares Glas mit gewölbter Kante. Der Hintergrund scheint durch und biegt sich am Rand wie in einer Linse,
   dazu eine haarfeine Lichtkante. Gezeichnet auf einer eigenen Leinwand hinter Schrift und Zeichen, damit es auf iPhone und Mac
   genauso aussieht wie in Chrome. Ohne WebGL bleibt durchsichtiges Glas aus dem Stilblatt (body ohne data-glas).
   Dieselbe Leinwand trägt feinen Staub, wie ihn das Hologramm um sich hat: Er treibt hinter dem Glas vorbei. */
const GLAS=(()=>{const cv=$('glasbild'),G={an:false,L:[],mess:0};let g=null,lin,sta,puf,tex={},n=0,W=0,H=0,D=1,lutAlt='',blau=0;
 /* Fläche: [Auswahl, Trübung, Tönung]. Klar für Knöpfe, leicht mattiert, wo Schrift darauf steht. */
 const ART=[['.knopf span',1.1,.13],['#app .kl,#app .gk',5,.12],['#menueauf',1.6,.13],['#insel,#app .feld',7,.16],['#menue',3,.1]];
 const NETZ=`precision highp float;attribute vec2 e;uniform vec4 R,S;varying vec2 p;void main(){p=e*(R.zw+S.z);vec2 q=(R.xy+p)/S.xy*2.-1.;gl_Position=vec4(q.x,-q.y,0.,1.);}`;
 const LINSE=`precision highp float;varying vec2 p;uniform vec4 R,S,L,T,K,F,B,U;uniform sampler2D st,lut,ke;
float box(vec2 q){q=abs(q)-R.zw+L.x;return length(max(q,0.))+min(max(q.x,q.y),0.)-L.x;}
vec3 grund(vec2 s){vec2 u=s/S.xy;float a=length((u-vec2(.5,.34))/vec2(.9,.7));vec3 A=U.x>.5?vec3(.969,.984,1.):vec3(.031,.078,.188),M=U.x>.5?vec3(.914,.945,.984):vec3(.02,.043,.102),E=U.x>.5?vec3(.886,.922,.965):vec3(.012,.024,.051);float w=U.x>.5?.6:.55;
vec3 c=a<w?mix(A,M,a/w):mix(M,E,clamp((a-w)/(1.-w),0.,1.));vec4 l=texture2D(lut,vec2(clamp(length(s-K.xy)/K.z,.002,.998),.5));c=c*(1.-l.a*K.w)+l.rgb*K.w;
float b=1.-clamp(length((u-vec2(.5,1.04))/vec2(U.z,U.w)),0.,1.);return mix(c,U.x>.5?vec3(.62,.79,1.):vec3(.12,.40,1.),b*b*U.y);}
void main(){float d=box(p),t=-d,px=S.w;vec3 f=vec3(0.);float a=0.;
if(d<1.){vec2 n=normalize(vec2(box(p+vec2(1.,0.))-box(p-vec2(1.,0.)),box(p+vec2(0.,1.))-box(p-vec2(0.,1.)))+1e-5);
/* Kante: gewölbt wie bei einer Kontaktlinse, innen flach. Snellius mit Brechzahl 1,5. */
float x=clamp(t/L.y,0.,1.),i=1.-x,h=pow(max(1.-i*i*i*i,1e-4),.25),k=min(i*i*i/(h*h*h),6.);vec3 r=refract(vec3(0.,0.,-1.),normalize(vec3(n*k,1.)),.6667);vec2 o=r.xy/max(-r.z,.2)*(h+L.w)*L.y;
vec3 c=vec3(0.),w=vec3(0.);float q=0.;
/* acht Blicke hindurch: zusammen die Trübung, jeder in einer anderen Farbe ein wenig weiter gebrochen */
for(int j=0;j<8;j++){float v=float(j),y=v/7.;vec3 m=vec3(1.-smoothstep(.2,.8,y),1.-abs(y-.5)*1.6,smoothstep(.2,.8,y));float z=v*2.3999;vec2 s=R.xy+p+o*mix(.93,1.07,y)+vec2(cos(z),sin(z))*sqrt((v+.5)/8.)*L.z;
vec3 l=grund(s);if(F.z>.5){vec2 e=(s-B.xy)/B.zw;if(e.x>0.&&e.y>0.&&e.x<1.&&e.y<1.){vec4 y=texture2D(ke,e);l=l*(1.-y.a)+y.rgb;}}
vec2 e=(s-R.xy+R.zw)/1024.;vec4 g=texture2D(st,vec2(e.x,(2.*R.w)/1024.-e.y));l=l*(1.-g.a)+g.rgb;c+=l*m;w+=m;}
c/=w;c=min(c*F.w,1.);c=mix(c,T.rgb,T.a);
/* Licht von oben links, Gegenlicht unten rechts, und ein Hauch vom Hologramm */
float li=dot(n,vec2(-.55,-.835)),s1=pow(max(li,0.),2.6),s2=pow(max(-li,0.),2.6),saum=exp(-pow((t-.75*px)/(.62*px),2.)),innen=exp(-t/(3.2*px));vec2 v=normalize(K.xy-R.xy-p);
float e=saum*(.2+.75*s1+.55*s2)+innen*(.03+.2*s1+.16*s2);c=1.-(1.-c)*(1.-min(vec3(.95,.98,1.)*e,1.));c+=vec3(.16,.42,1.)*innen*pow(max(dot(n,v),0.),2.)*(.22+F.x*.9)*(1.-U.x);
if(U.x>.5)c=mix(c,vec3(.13,.3,.56),saum*(.24-.2*s1));f=c;a=clamp(.5-d,0.,1.);}
vec2 g=p-vec2(0.,5.*px);float s=exp(-max(box(g),0.)/(7.*px))*(U.x>.5?.13:.34)*(1.-a)*clamp((S.z-d)/(6.*px),0.,1.);gl_FragColor=vec4(f*a,a+s)*F.y;}`;
 const STAUB=`precision highp float;attribute vec4 a;attribute float b;uniform vec4 S;uniform mediump vec4 Z;varying float h,k;void main(){float t=S.z,v=.35+a.w;vec2 q=mod(a.xy*(S.xy+80.*S.w)+vec2(sin(t*.11+a.w*40.)*14.+t*2.2*v,cos(t*.09+a.w*31.)*12.-t*1.5*v)*S.w,S.xy+80.*S.w)-40.*S.w;gl_Position=vec4(q.x/S.x*2.-1.,1.-q.y/S.y*2.,0.,1.);
gl_PointSize=a.z*S.w;k=b;h=(.55+.45*sin(t*.7+a.w*60.))*(b<0.?.16:.3+.6*b)*Z.y;}`,KORN=`precision mediump float;varying float h,k;uniform mediump vec4 Z;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p),a=(k<0.?smoothstep(1.,.2,r):exp(-r*4.6))*h;if(r>1.)discard;vec3 c=Z.z>.5?vec3(.08,.36,.86):mix(vec3(.3,.62,1.),vec3(.82,.94,1.),step(.72,k));gl_FragColor=vec4(c*a,a);}`;
 const bau=(v,f)=>{const p=g.createProgram();for(const[t,q]of[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,f]]){const e=g.createShader(t);g.shaderSource(e,q);g.compileShader(e);if(!g.getShaderParameter(e,g.COMPILE_STATUS)&&!g.isContextLost())throw Error(g.getShaderInfoLog(e));g.attachShader(p,e)}g.linkProgram(p);if(!g.getProgramParameter(p,g.LINK_STATUS)&&!g.isContextLost())throw Error(g.getProgramInfoLog(p));const u={};for(const n of'RSLTKFBUZ')u[n]=g.getUniformLocation(p,n);for(const n of['st','lut','ke'])u[n]=g.getUniformLocation(p,n);return{p,u}};
 const textur=(i,w,h)=>{const t=g.createTexture();g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,t);for(const[k,v]of[[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v);if(w)g.texImage2D(g.TEXTURE_2D,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null);return t};
 function los(){lin=bau(NETZ,LINSE);sta=bau(STAUB,KORN);const q=(d,b=g.createBuffer())=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,new Float32Array(d),g.STATIC_DRAW);return b};
  let z=23;const zuf=()=>(z=z*16807%2147483647)/2147483647,P=[];for(let i=0;i<420;i++){const v=zuf(),gross=v>.955,x=zuf(),y=zuf();P.push(x,y,gross?26+zuf()*22:4.4+8*zuf()**2,zuf(),gross?-1:zuf())}puf={netz:q([-1,-1,1,-1,-1,1,1,1]),staub:q(P)};
  tex={st:textur(0,1024,1024),lut:textur(1),ke:textur(2,2,2)};lutAlt='';g.useProgram(lin.p);g.uniform1i(lin.u.st,0);g.uniform1i(lin.u.lut,1);g.uniform1i(lin.u.ke,2);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);G.an=true;B.glas='';mess()}
 const mess=()=>{const w=innerWidth,h=innerHeight;D=Math.min(devicePixelRatio||1,w<700?3:2);W=w;H=h;cv.width=Math.round(w*D);cv.height=Math.round(h*D);n=Math.min(420,Math.round(w*h/4600))};
 /* der Schein des Hologramms, genau wie im Stilblatt: einmal als Farbband abgelegt */
 function schein(){const s=getComputedStyle($('schein')).backgroundImage;if(s===lutAlt)return;lutAlt=s;const c=el('canvas',{width:256,height:1}),x=c.getContext('2d'),v=x.createLinearGradient(0,0,256,0),M=[...s.matchAll(/(rgba?\([^)]+\))\s*([\d.]+%)?/g)];M.forEach((m,i)=>v.addColorStop(m[2]?parseFloat(m[2])/100:i===M.length-1?1:0,m[1]));x.fillStyle=v;x.fillRect(0,0,256,1);g.activeTexture(g.TEXTURE1);g.bindTexture(g.TEXTURE_2D,tex.lut);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,c)}
 /* Die Punkte des Hologramms mitzubrechen kostet eine Kopie seines Bildes. Chrome kopiert auf der Grafikkarte, Safari nicht unbedingt: Dort scheint es nur durch. */
 const kopie=/Chrom(?:e|ium)\//.test(navigator.userAgent);
 G.such=()=>{G.L=ART.flatMap(([s,m,t])=>[...document.querySelectorAll(s)].map(e=>({e,m,t,da:G.L.find(v=>v.e===e)?.da||0})))};
 let alt=0;G.male=()=>{if(!G.an||g.isContextLost()||B.form==='klein')return;const t=performance.now()/1e3,dt=Math.min(.1,t-alt);alt=t;const K=KERN,w=cv.width,h=cv.height,hell=K.hell?1:0,breit=innerWidth>=1000;if(innerWidth!==W||innerHeight!==H)mess();schein();
  g.bindFramebuffer(g.FRAMEBUFFER,null);g.viewport(0,0,w,h);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
  g.useProgram(sta.p);g.uniform4f(sta.u.S,w,h,ruhig?40:t%1e4,D);g.uniform4f(sta.u.Z,0,K.boot*(1-K.stumm.w*.5),hell,0);g.bindBuffer(g.ARRAY_BUFFER,puf.staub);const A=g.getAttribLocation(sta.p,'a'),b=g.getAttribLocation(sta.p,'b');g.enableVertexAttribArray(A);g.enableVertexAttribArray(b);g.vertexAttribPointer(A,4,g.FLOAT,false,20,0);g.vertexAttribPointer(b,1,g.FLOAT,false,20,16);g.drawArrays(g.POINTS,0,n);g.disableVertexAttribArray(b);
  g.useProgram(lin.p);g.bindBuffer(g.ARRAY_BUFFER,puf.netz);const e=g.getAttribLocation(lin.p,'e');g.enableVertexAttribArray(e);g.vertexAttribPointer(e,2,g.FLOAT,false,0,0);
  const u=lin.u,rand=22*D,p=K.pegel*(K.spricht.w+.6*K.hoert.w),a=K.luft||0,kx=K.x-K.W/2,ky=K.y-K.H/2,redet=frei||B.z==='hoert'?1:0;blau+=(redet-blau)*(ruhig?1:Math.min(1,dt*9));let geladen=0;
  g.uniform4f(u.K,K.x*D,K.y*D,K.r*3.4*(1+p*.22+a*.3)*D,+$('schein').style.opacity||0);g.uniform4f(u.B,kx*D,ky*D,K.W*D,K.H*D);g.uniform4f(u.U,hell,hell?.5:.3,breit?.46:.95,breit?.36:.3);
  for(const v of G.L){const E=v.e;if(E.id==='menue'&&!breit)continue;const q=E.getBoundingClientRect();if(q.width<20||q.height<20||q.right<0||q.bottom<0||q.top>H||q.left>W){v.da=0;continue}v.da=ruhig?1:Math.min(1,v.da+dt*3.2);
   const bw=q.width*D,bh=q.height*D,x=(q.left+q.width/2)*D,y=(q.top+q.height/2)*D,r=Math.min(E.offsetHeight>70&&E.offsetWidth>90?22:99,q.width/2,q.height/2)*D,nah=K.gl&&Math.hypot(Math.max(0,Math.abs(q.left+q.width/2-K.x)-q.width/2),Math.max(0,Math.abs(q.top+q.height/2-K.y)-q.height/2))<K.r*1.72,haupt=E.parentNode.id==='sprich'?blau:0;
   if(nah&&kopie&&!geladen){g.activeTexture(g.TEXTURE2);g.bindTexture(g.TEXTURE_2D,tex.ke);g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,$('bild'));geladen=1}
   g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,tex.st);const X=Math.max(0,Math.round(x-bw/2)),Y=Math.max(0,Math.round(h-y-bh/2)),BW=Math.min(1024,w-X,Math.ceil(bw)),BH=Math.min(1024,h-Y,Math.ceil(bh));if(BW>0&&BH>0)g.copyTexSubImage2D(g.TEXTURE_2D,0,0,0,X,Y,BW,BH);
   const klar=nah&&!kopie?.0:1,T=hell?[1,1,1,v.t*2.4]:[.66,.79,1,v.t];const m=haupt;g.uniform4f(u.R,x,y,bw/2,bh/2);g.uniform4f(u.S,w,h,rand,D);g.uniform4f(u.L,r,Math.min(r,17*D,bh/2),v.m*D,.7);g.uniform4f(u.T,T[0]+(.09-T[0])*m,T[1]+(.42-T[1])*m,T[2]+(1-T[2])*m,T[3]+(.8-T[3])*m);
   g.uniform4f(u.F,p,v.da*(E.matches('.kl,.gk')?+E.parentNode.style.opacity||1:1),nah&&kopie?1:0,hell?1:1.25);if(klar)g.drawArrays(g.TRIANGLE_STRIP,0,4);else E.dataset.css=''}};
 try{if(KERN.gl&&(g=cv.getContext('webgl',{alpha:true,antialias:false,depth:false,premultipliedAlpha:true})))los()}catch(e){console.warn('Glas ohne WebGL: '+e.message);G.an=false;delete B.glas}
 cv.addEventListener('webglcontextlost',e=>{e.preventDefault();G.an=false;delete B.glas});cv.addEventListener('webglcontextrestored',()=>{try{los()}catch{}});
 /* gleich nach dem Hologramm, im selben Augenblick: Nur dann ist dessen Bild noch da */
 const m=KERN.male;KERN.male=()=>{m();G.male()};return G})();
beimStart(()=>{GLAS.such();for(const i of['karten','log'])new MutationObserver(GLAS.such).observe($(i),{childList:true,subtree:true});
 let kr=0;setInterval(()=>{const r=Math.round(KERN.r);if(B.s==='zentrale'&&!KERN.gleitet&&Math.abs(r-kr)>1){kr=r;$('karten').style.setProperty('--kr',r+'px')}},300)});
