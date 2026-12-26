/* Bild: eine einzige Form, ein Ring aus federnden Strichen. Zustände ändern nur seine Bewegung. */
const cv=$('bild'),x=cv.getContext('2d'),T=Math.PI*2,N=84,NAME='ORION';
let W=0,H=0,amp=0,stoss=0,atem=null,restBogen=1,bogen=1,boot=ruhig?1:0,O={x:0,y:0,r:0},schrift='Inter,-apple-system,system-ui,sans-serif',ink='255,255,255',akz='106,168,255',kopf=0,licht=0;
const seg=[...Array(N)].map(()=>({h:0,v:0,l:0})),wellen=[];
const mass=()=>{const d=Math.min(devicePixelRatio||1,2.5),b=$('app');W=b.offsetWidth;H=b.offsetHeight;cv.width=W*d;cv.height=H*d;x.setTransform(d,0,0,d,0,0)};
const farben=()=>{const l=E.ansicht==='hell'||E.ansicht==='auto'&&matchMedia('(prefers-color-scheme:light)').matches;document.documentElement.dataset.a=l?'hell':'';ink=l?'17,17,19':'255,255,255';akz=l?'31,105,214':'106,168,255';document.querySelector('meta[name=theme-color]').content=l?'#f5f5f7':'#000000';zeichne()};
addEventListener('resize',()=>{mass();zeichne()});
document.fonts?.load('20px Michroma').then(l=>{if(l.length){schrift='Michroma,sans-serif';zeichne()}}).catch(()=>{});
const weich=u=>u<0?0:u>1?1:1-(1-u)**4,ab=(a,b)=>{const d=Math.abs(((a-b)%T+T)%T);return Math.min(d,T-d)};
const welle=a=>{if(!ruhig&&wellen.length<4)wellen.push({a,u:0})};
function male(t,dt){const z=B.z,b=$('buehne'),r=b.getBoundingClientRect(),q=$('app').getBoundingClientRect(),s=q.width/W||1,ziel=Math.min(b.offsetWidth*.42,b.offsetHeight*.43,230),k=ruhig?1:Math.min(1,dt*13);
 O.x+=((r.left-q.left)/s+b.offsetWidth/2-O.x)*(O.r?k:1);O.y+=((r.top-q.top)/s+b.offsetHeight/2-O.y)*(O.r?k:1);O.r+=(ziel-O.r)*(O.r?k:1);
 stoss*=Math.exp(-dt*4);amp+=((z==='spricht'?.42+.2*Math.abs(Math.sin(t*6.1)*Math.sin(t*2.3+1))+stoss*.7:z==='hoert'?.16+stoss:0)-amp)*Math.min(1,dt*(z==='spricht'?12:9));bogen+=(restBogen-bogen)*Math.min(1,dt*3);const luftholen=atem?atem(performance.now()):0;boot=Math.min(1,boot+dt/1.7);
 kopf+=dt*(z==='denkt'?4.4:z==='ruhe'?.32:.9);licht+=((z==='denkt'?1:0)-licht)*Math.min(1,dt*5);
 for(let i=wellen.length;i--;)if((wellen[i].u+=dt*1.5)>1.25)wellen.splice(i,1);
 x.clearRect(0,0,W,H);const R=O.r;if(R<8)return;x.save();x.translate(O.x,O.y);x.lineCap='round';
 for(let i=0;i<N;i++){const a=i/N*T,p=seg[i],da=((kopf-a)%T+T)%T,komet=Math.exp(-da*1.25)*licht;
  let l=.075+.012*Math.sin(a*3+t*.9)+.01*Math.sin(a*2-t*.6);
  if(z==='spricht')l+=amp*(.05+.1*Math.abs(Math.sin(a*4+t*3.1)*Math.sin(a*3-t*4.3))+.06*Math.abs(Math.sin(a*9-t*7)));
  else if(z==='hoert')l+=amp*(.05+.13*Math.abs(Math.sin(a*5-t*2.2)*Math.sin(a*2+t*1.7)))-.012;
  l+=komet*.09;for(const w of wellen)l+=.13*Math.exp(-(((ab(a,w.a)-w.u*Math.PI)/.26)**2))*(1.25-w.u);
  l+=luftholen*.09;l*=weich(boot*2.1-i/N*1.05);
  if(ruhig){p.h=l;p.l=komet}else{p.v+=(l-p.h)*190*dt;p.v*=Math.exp(-13*dt);p.h+=p.v*dt;p.l=komet}
  const c=Math.cos(a-T/4),e=Math.sin(a-T/4),h=Math.max(.012,p.h)*R,m=R*.875,glanz=Math.exp(-((ab(a,kopf)/.62)**2))*(1-licht),al=Math.min(1,.34+p.h*2.3+glanz*.28+p.l*.5-licht*.2);
  x.lineWidth=R*.0165;const blau=Math.min(1,glanz*.75+p.l);x.strokeStyle=`rgba(${ink},${al})`;x.beginPath();x.moveTo(c*(m-h/2),e*(m-h/2));x.lineTo(c*(m+h/2),e*(m+h/2));x.stroke();
  if(blau>.06){x.strokeStyle=`rgba(${akz},${blau*.9})`;x.stroke()}}
 const zug=weich(boot*1.6-.35),puls=1+amp*.018+luftholen*.05;x.lineWidth=Math.max(1.6,R*.014);if(bogen<.995){x.strokeStyle=`rgba(${ink},${.16*zug})`;x.beginPath();x.arc(0,0,R*.655*puls,0,T);x.stroke()}x.strokeStyle=`rgba(${ink},${.92*zug})`;x.beginPath();x.arc(0,0,R*.655*puls,-T/4,-T/4+T*zug*Math.max(.002,bogen));x.stroke();
 x.font=`100px ${schrift}`;const luft=22,br=[...NAME].map(c=>x.measureText(c).width),g=100*R*.74/(br.reduce((a,c)=>a+c,0)+luft*(NAME.length-1));x.font=`${g}px ${schrift}`;x.textBaseline='middle';x.textAlign='left';let X=-R*.37;
 [...NAME].forEach((c,i)=>{x.fillStyle=`rgba(${ink},${weich(boot*3-1.1-i*.16)})`;x.fillText(c,X,R*.008);X+=(br[i]+luft)*g/100});x.restore()}
/* in Ruhe halbe Bildrate, das schont den Akku */
let vor=0;const lauf=ms=>{requestAnimationFrame(lauf);const t=ms/1e3;if(B.z==='ruhe'&&boot===1&&!wellen.length&&!atem&&t-vor<.03)return;const dt=Math.min(.05,Math.max(.001,t-vor));vor=t;male(t,dt)};
function zeichne(){if(ruhig&&W){O.r=0;bogen=restBogen;male(1,.02)}}
