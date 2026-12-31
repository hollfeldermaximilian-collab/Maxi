/* Die Gestalt aus einem Bild, ohne Browser: node test/gestalt.js [Pfad zu 02-gestalt.js]
   Gezeichnet wird ein helles Blech mit dunkler Scheibe, feiner Fuge, kleinem Fleck und großer Öffnung. Geprüft wird, was man später sieht: ruhige Flächen, scharfe Kanten ohne Ausbrennen, Glas statt Loch. */
const fs=require('fs'),path=require('path'),GESTALT=new Function(fs.readFileSync(process.argv[2]||path.join(__dirname,'../js/02-gestalt.js'),'utf8')+';return GESTALT')();
let gut=0,schlecht=0;const pruef=(n,ok,t='')=>{ok?gut++:schlecht++;console.log((ok?'ok ':'NEIN ')+n+(ok?'':' → '+t))};
const w=320,h=200,D=new Uint8ClampedArray(w*h*4),T=new Float32Array(w*h),in_=(x,y,l,o,r,u)=>x>=l&&x<r&&y>=o&&y<u;
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,da=in_(x,y,10,10,310,190),scheibe=in_(x,y,40,30,120,90),fuge=in_(x,y,200,20,202,180),fleck=in_(x,y,60,140,64,144),loch=in_(x,y,240,60,290,120),c=scheibe?[9,9,10]:fuge?[70,55,20]:[190,150,60];D.set([...c,da&&!fleck&&!loch?255:0],i*4);T[i]=da?.6+.2*x/w:0}
const N=128*128*2,bild=GESTALT.ausBild({data:D,width:w,height:h},T,N,{tief:.4}),O=bild.orte,C=bild.farben,H=bild.hell||new Float32Array(N).fill(1);
/* zurück in Bildpunkte: Die Gestalt ist mittig, ihre längste Seite ist 2 */
const P=[];for(let k=0;k<N;k++)P.push([10+(O[k*3]+1)*150,100-O[k*3+1]*150,k]);
const im=(l,o,r,u)=>P.filter(p=>p[0]>=l&&p[0]<r&&p[1]>=o&&p[1]<u),licht=(l,o,r,u)=>im(l,o,r,u).reduce((s,p)=>s+H[p[2]],0)/((r-l)*(u-o)),dicht=(l,o,r,u)=>im(l,o,r,u).length/((r-l)*(u-o));
pruef('genau so viele Punkte wie verlangt, alle mit Zahl',O.length===N*3&&[O,C,H,bild.normalen].every(a=>a.every(isFinite)));
{const z=[];for(let y=100;y<180;y+=3)for(let x=130;x<190;x+=3)z.push(im(x,y,x+3,y+3).length);const m=z.reduce((a,b)=>a+b)/z.length,s=Math.sqrt(z.reduce((a,b)=>a+(b-m)**2,0)/z.length)/m;pruef('eine glatte Fläche ist gleichmäßig bedeckt, nicht körnig',s<.185,`Streuung ${s.toFixed(3)}`)}
{const f=licht(130,100,190,180),k=licht(198,40,204,160),d=dicht(198,40,204,160)/dicht(130,100,190,180);pruef('eine Fuge bekommt mehr Punkte als die Fläche',d>1.5,d.toFixed(2));pruef('und brennt trotzdem nicht aus',k/f<1.8&&k/f>1,(k/f).toFixed(2))}
{const s=im(50,40,110,80),f=[0,1,2].map(c=>s.reduce((a,p)=>a+C[p[2]*3+c],0)/(s.length||1));pruef('eine dunkle glatte Fläche ist da und schimmert kühl',s.length>400&&f[2]>.09&&f[2]>f[0]*1.4&&f[2]<.3,f.map(v=>v.toFixed(3)).join(' '))}
pruef('ein kleiner Fleck im Ausschnitt schließt sich',dicht(60,140,64,144)>.3*dicht(130,100,190,180));
pruef('eine große Öffnung bleibt offen',im(243,63,287,117).length===0,im(243,63,287,117).length);
/* hoch und schlank, oben und unten verschieden weit geschätzt: steht trotzdem gerade */
{const w=60,h=240,D=new Uint8ClampedArray(w*h*4).fill(170),T=new Float32Array(w*h);for(let i=0;i<w*h;i++){const x=i%w,y=i/w|0;D[i*4+3]=x>14&&x<46&&y>4&&y<236?255:0;T[i]=D[i*4+3]?.4+.5*Math.sin(y/h*3.1):0}const g=GESTALT.ausBild({data:D,width:w,height:h},T,2e4,{tief:.4}),Z=[[],[],[],[],[],[]];for(let k=0;k<2e4;k++)Z[Math.min(5,(g.orte[k*3+1]+1)*3|0)].push(g.orte[k*3+2]);const m=Z.map(z=>z.reduce((a,b)=>a+b,0)/z.length),s=Math.max(...m)-Math.min(...m);pruef('Hohes und Schlankes steht senkrecht',s<.08,s.toFixed(3))}
/* unten hängt ein Stück schwarzer Boden mit dran: es bleibt dunkel, die dunkle Fläche in der Mitte schimmert */
{const w=200,h=120,D=new Uint8ClampedArray(w*h*4),T=new Float32Array(w*h).fill(.6);for(let i=0;i<w*h;i++){const x=i%w,y=i/w|0,v=y>=90?2:in_(x,y,60,30,140,60)?12:170;D.set([v,v,v,x>9&&x<190&&y>9&&y<115?255:0],i*4)}const g=GESTALT.ausBild({data:D,width:w,height:h},T,3e4,{tief:.3}),M=[[0,0],[0,0]];for(let k=0;k<3e4;k++){const X=99.5+g.orte[k*3]*90,Y=62-g.orte[k*3+1]*90,z=X>70&&X<130&&Y>36&&Y<54?0:X>20&&X<180&&Y>98&&Y<110?1:-1;if(z>=0){M[z][0]+=g.farben[k*3+2];M[z][1]++}}const[s,b]=M.map(m=>m[0]/m[1]);pruef('schwarzer Boden unter der Sache bleibt dunkel, die dunkle Fläche darin nicht',b<.05&&s>.09,`Fläche ${s.toFixed(3)}, Boden ${b.toFixed(3)}`)}
/* leer bleibt ein Fehler, den der Arbeiter meldet */
{let t='';try{GESTALT.ausBild({data:new Uint8ClampedArray(400),width:10,height:10},new Float32Array(100),100)}catch(e){t=e.message}pruef('ein leerer Ausschnitt meldet sich',/kein Gegenstand/.test(t),t)}
console.log(`${gut} gut, ${schlecht} schlecht`);process.exit(schlecht?1:0);
