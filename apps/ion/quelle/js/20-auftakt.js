/* Auftakt: ION fährt über den ganzen Bildschirm hoch, im Takt von klang/auftakt.mp3 (liegt nur auf dem Server, fehlt sie, läuft alles stumm).
   Einmal am Tag beim ersten Start, im Browser mit dem ersten Tipp, und auf Zuruf („ich bin zurück“, „fahr hoch“). Danach kommen Uhrzeit, Wetter und
   Termine als Karten, und die Begrüßung spricht. Zu sehen ist nur Gestaltung und Wahres: Der äußere Ring zeigt die Minute, der innere die Stunde. */
E.auftakt??=true;KONTOFELDER.push('auftakt');
document.head.append(el('style',{id:'auftaktstil',text:`
#auftakt{position:fixed;inset:0;z-index:900;overflow:hidden;cursor:pointer;color:#eff6ff;outline:0;user-select:none;-webkit-user-select:none;-webkit-app-region:no-drag;transition:opacity .4s}
#auftakt>*{position:absolute;pointer-events:none}#auftakt>.grund{inset:0;background:radial-gradient(90% 70% at 50% 34%,#081430,#050b1a 55%,transparent),#03060d;transition:opacity 1.05s cubic-bezier(.4,0,.3,1)}#auftakt>canvas{left:0;top:0;width:100%;height:100%}
#auftakt.offen{pointer-events:none}#auftakt.offen>.grund{opacity:0}#auftakt.weg{opacity:0;pointer-events:none}
#auftakt>i{left:50%;top:50%;width:18vw;min-width:120px;height:2px;margin:-1px 0 0;border-radius:2px;background:linear-gradient(90deg,transparent,#8fd4ff 30%,#fff 50%,#8fd4ff 70%,transparent);transform:translateX(-50%) scaleX(.55);opacity:.85;animation:auftaktruht 3.2s ease-in-out infinite alternate}@keyframes auftaktruht{to{transform:translateX(-50%) scaleX(1);opacity:.5}}
#auftakt>p{left:0;right:0;bottom:max(9vh,calc(env(safe-area-inset-bottom,0px) + 40px));margin:0;text-align:center;font-size:15px;color:#9bafcc}#auftakt:not(.wartet)>i{display:none}#auftakt>p{transition:opacity .4s}#auftakt:not(.wartet)>p{opacity:0}#auftakt.hinweis:not(.offen)>p{opacity:.7}
#auftakt>b{inset:0;display:none;place-items:center;font-size:clamp(34px,7vmin,64px);font-weight:300;letter-spacing:.42em;text-indent:.42em}#auftakt.kurz>b{display:grid;animation:auftaktkurz .5s ease-out both}@keyframes auftaktkurz{from{opacity:0}}
@media(prefers-reduced-motion:reduce){#auftakt>i{animation:none;transform:translateX(-50%)}}
`}));
const AUF={stand:'',start:null,feld:null,lauf:null,mass:null,vorher:lies('da',0)>0};
/* wartet: Ruhebild vor dem ersten Tipp. laeuft: Bild und Klang. Danach leer. */
const auftaktOffen=()=>!!(AUF.stand||AUF.start),auftaktDa=()=>lies('auftakt','')>=tagHeute();
function auftaktDran(leise){return!!E.auftakt&&!leise&&!auftaktOffen()&&!auftaktDa()&&!E.pause&&!/schlaf|notfall/.test(E.modus)&&B.form!=='klein'&&B.z==='ruhe'&&!telefonat&&!istStumm()&&!belegt(jetzt(),new Date(Date.now()+6e4)).length}
/* die Aufnahme, höchstens die ersten neun Sekunden */
const auftaktKlang=(()=>{let da=null;return Object.assign(()=>da??=(async()=>{if(/^file:/.test(document.baseURI))return null;const r=await fetch(new URL('klang/auftakt.mp3',document.baseURI).href);if(!r.ok||/html/.test(r.headers.get('content-type')||''))return null;return new(self.OfflineAudioContext||self.webkitOfflineAudioContext)(2,1,44100).decodeAudioData(await r.arrayBuffer())})().catch(()=>null).then(b=>b||(da=null)),{/* in der App ein anderes Lied gewählt */neu(){da=null}})})();
const AUFTAKTENDE=8.95,AUFTAKTOFFEN=7.15,AUFTAKTSATZ=7.7;
function auftaktFeld(wartet){AUF.feld?.remove();const f=AUF.feld=el('div',{id:'auftakt',role:'button',tabindex:'0','aria-label':wartet?'ION hochfahren':'ION fährt hoch. Antippen überspringt.',class:wartet?'wartet':''},el('div',{class:'grund'}),el('i'),el('canvas',{'aria-hidden':'true'}),el('b',{text:'ION','aria-hidden':'true'}),el('p',{text:wartet?'Zum Hochfahren antippen':'Antippen überspringt'}));f.addEventListener('click',()=>auftaktTipp());document.body.append(f);f.focus?.({preventScroll:true});return f}
/* wie: 'los' beginnt oder überspringt, 'ab' lässt ihn aus */
function auftaktTipp(wie='los'){if(AUF.stand==='wartet'){if(wie==='ab'){leg('auftakt',tagHeute());return auftaktRaus()}try{tonwerk()}catch{}auftaktStart()}else AUF.lauf?.weiter()}
function auftaktRaus(ms=420){const f=AUF.feld;AUF.stand='';AUF.lauf=null;AUF.feld=null;if(!f)return;if(f.contains(document.activeElement))document.activeElement.blur();f.classList.add('weg');setTimeout(()=>f.remove(),ms)}
/* spielt Bild und Klang; karten() ruft, wenn sich das Bild öffnet. Fertig mit 'gut', sobald gesprochen werden darf, oder mit 'weg', wenn jemand dazwischenkommt. */
function auftaktSpiel(karten){if(B.form==='klein'||AUF.lauf){karten?.();return Promise.resolve('gut')}
 return new Promise(async ja=>{const f=AUF.feld&&AUF.stand==='wartet'?AUF.feld:auftaktFeld(),n=nr,uhren=[],a=AUF.lauf={auf:false,frei:false};let bild=0,quelle=null,regler=null,messer=null,zu=false;AUF.stand='laeuft';f.classList.remove('wartet');f.setAttribute('aria-label','ION fährt hoch. Antippen überspringt.');f.querySelector('p').textContent='Antippen überspringt';
  holoWeg();seitenWeg(true);if(offenT())fensterZu();menue(false);
  const still=s=>{if(!quelle)return;const q=quelle;quelle=null;try{blende(regler.gain,0,s);q.stop(ac.currentTime+s+.05)}catch{}},
   frei=wie=>{if(a.frei)return;a.frei=true;if(E.vorlesen&&regler)try{blende(regler.gain,.2,.4)}catch{}ja(wie)},
   auf=()=>{if(a.auf)return;a.auf=true;f.classList.add('offen');try{karten?.()}catch(e){console.error(e)}},
   ende=(ms,s)=>{if(zu)return;zu=true;uhren.forEach(clearTimeout);clearInterval(wache);still(s);auftaktRaus(ms);setTimeout(()=>cancelAnimationFrame(bild),ms)};
  /* Tipp oder Escape: sofort zu Karten und Begrüßung */
  a.weiter=()=>{auf();frei('gut');ende(420,.35)};
  const wache=setInterval(()=>{if(!a.frei&&(nr!==n||B.z==='hoert')){a.auf=a.frei=true;ja('weg');ende(260,.2)}},80),um=(s,g)=>uhren.push(setTimeout(g,s*1e3));
  if(ruhig){f.classList.add('kurz');um(1.1,auf);um(1.2,()=>frei('gut'));um(1.5,()=>ende(420,.2));return}
  /* Bild und Ton beginnen zusammen. Braucht der Ton länger, setzt er später an der passenden Stelle ein. */
  let t0=0;a.ton=false;const tonAn=async()=>{const ton=E.toene&&await auftaktKlang();if(!ton||zu)return;const w=tonwerk();if(ac.state!=='running')await binnen(ac.resume(),3e3);const ab=t0?Math.max(0,(performance.now()-t0)/1e3):0;if(zu||a.frei||ab>6||ac.state!=='running')return;
   regler=w.ac.createGain();messer=w.ac.createAnalyser();messer.fftSize=256;regler.gain.value=ab?0:.85;if(ab)blende(regler.gain,.85,.25);quelle=w.ac.createBufferSource();quelle.buffer=ton;quelle.connect(regler).connect(messer).connect(w.ac.destination);quelle.start(ac.currentTime+(ab?0:.03),ab,AUFTAKTENDE-ab);a.ton=true;a.tonAb=ab};
  await binnen(tonAn(),900);if(zu)return;t0=performance.now()+30;
  const maler=auftaktMaler(f.querySelector('canvas'),()=>messer),mal=()=>{bild=requestAnimationFrame(mal);maler((performance.now()-t0)/1e3,a.auf&&zu)};
  um(1.6,()=>f.classList.add('hinweis'));um(4.4,()=>f.classList.remove('hinweis'));um(AUFTAKTOFFEN,auf);um(AUFTAKTSATZ,()=>frei('gut'));um(AUFTAKTENDE,()=>ende(300,.2));mal()})}

/* Das Bild. Eine Leinwand, gerechnet aus der Zeit allein: Fallen Bilder aus, bleibt der Takt. Die Einschläge der Aufnahme setzen je einen Teil:
   Raum aus Licht, dann I, O und N. Zum Schluss werden I und N zu den Kanten der Karten und das O zum Kern. */
function auftaktMaler(flaeche,messerDa=()=>null){const c=flaeche.getContext('2d'),SCHLAG=[.75,2.9,5,6.1,7.15],PI2=Math.PI*2,mix=(a,b,t)=>a+(b-a)*t,teil=(t,a,b)=>klemm((t-a)/(b-a)),aus=x=>1-(1-x)**4,ein=x=>x*x*x,beide=x=>x<.5?4*x*x*x:1-(2-2*x)**3/2,
  J=jetzt(),minute=J.getMinutes(),stunde=J.getHours(),datum=J.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'}),pegelD=new Uint8Array(128),
  P=Array.from({length:150},(_,i)=>{const w=i*2.39996,r=.3+.9*Math.sqrt((i*.61803)%1);return[Math.cos(w)*r,Math.sin(w)*r,(i*.754877)%1]}),
  SCHEIBEN=[[1.4,.5,-.12,.3],[1.95,.6,.2,.26],[2.85,.85,-.24,.34]].flatMap(([z,l,y,h],i)=>[[-1,z,l,y,h,i],[1,z+.22,l,-y,h,i+.5]]),
  BOEGEN=[[.68,.13,[0,.8,1.5,2.5,3.6,4.3]],[.9,-.09,[.4,1.7,2.9,3.2,4.4,5.7]],[1.2,.06,[0,1.1,2.4,3.9,4.9,5.2]]],
  GLUT=[[17,.035,'#2f86ff'],[11,.055,'#3c90ff'],[7,.09,'#4f9fff'],[4.2,.15,'#6bb6ff'],[2.3,.34,'#a6d9ff'],[1,1,'#f4faff']],
  schein=(()=>{const s=document.createElement('canvas');s.width=s.height=256;const g=s.getContext('2d'),v=g.createRadialGradient(128,128,0,128,128,128);for(const[a,f]of[[0,'rgba(206,234,255,1)'],[.035,'rgba(128,196,255,.8)'],[.12,'rgba(52,138,255,.42)'],[.3,'rgba(28,98,244,.2)'],[.6,'rgba(16,64,196,.07)'],[1,'rgba(10,40,130,0)']])v.addColorStop(a,f);g.fillStyle=v;g.fillRect(0,0,256,256);return s})();
 let W=0,H=0,D=0,m=0,s=1,anteil=1,kante=null,laut=0,zuvor=0;const M=AUF.mass={bilder:0,summe:0,laengstes:0,lang:0,zeiten:[],D:0};
 const messe=()=>{const w=innerWidth,h=innerHeight;if(w===W&&h===H)return;W=w;H=h;m=Math.min(W,H);s=klemm(m/820,.62,1.7);kante=null;let d=Math.min(devicePixelRatio||1,2);while(W*H*d*d>3.3e6)d*=.94;setzeD(d)},setzeD=d=>{D=M.D=d;flaeche.width=Math.round(W*d);flaeche.height=Math.round(H*d)};
 const strich=(x1,y1,x2,y2,w,al)=>{if(al<=.004)return;for(const[b,h,f]of GLUT){c.globalAlpha=al*h;c.strokeStyle=f;c.lineWidth=w*b;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke()}},
  ring=(x,y,r,w,al)=>{if(al<=.004||r<=0)return;for(const[b,h,f]of GLUT){c.globalAlpha=al*h;c.strokeStyle=f;c.lineWidth=w*b;c.beginPath();c.arc(x,y,r,0,PI2);c.stroke()}};
 return(t,schluss)=>{messe();const n=performance.now();if(zuvor){const d=n-zuvor;M.bilder++;M.summe+=d;M.zeiten.push(d);if(d>M.laengstes)M.laengstes=d;if(d>34)M.lang++;
   /* zu langsam: erst gröber, dann sparsamer */
   if(M.bilder===24||M.bilder===60){const l=M.zeiten.slice(-20).sort((a,b)=>a-b)[10];if(l>21){anteil*=.55;setzeD(Math.max(.6,D*.68))}}}zuvor=n;
  const messer=messerDa();if(messer){messer.getByteFrequencyData(pegelD);let q=0;for(let i=0;i<24;i++)q+=pegelD[i];laut+=(klemm(q/24/210)-laut)*.3}
  c.setTransform(D,0,0,D,0,0);c.clearRect(0,0,W,H);if(t>AUFTAKTENDE+.3)return;t=Math.max(0,t);c.globalCompositeOperation='lighter';c.lineCap='round';c.lineJoin='round';
  const o=beide(teil(t,AUFTAKTOFFEN,7.95)),rest=1-o,K=KERN,cx=mix(W/2,K.x||W/2,o),cy=mix(H/2,K.y||H/2,o),kraft=SCHLAG.reduce((q,h)=>q+(t<h?0:Math.exp(-(t-h)*3)),0)*(1+laut*.35),fahrt=t*.55+SCHLAG.reduce((q,h)=>q+(t<h?0:(1-Math.exp(-(t-h)*2.2))*.75),0)+ein(teil(t,7,8.3))*5,letzt=1-teil(t,8.1,8.8);
  /* Schein */
  c.globalAlpha=klemm(.1+.2*aus(teil(t,.6,1.6))+.42*kraft)*mix(1,.35,o)*letzt;let g=m*(1.1+1.5*kraft);c.drawImage(schein,cx-g,cy-g,g*2,g*2);if(kraft>.03){c.globalAlpha=klemm(kraft*.62)*letzt;c.drawImage(schein,cx-W*.75,cy-26*s-20*kraft,W*1.5,52*s+40*kraft)}
  /* Boden und Decke aus Licht, vom Horizont her */
  const weit=aus(teil(t,.75,1.75));if(weit>0&&rest>.01){const hy=H*.66,r=weit*W*.62;c.save();c.beginPath();c.rect(cx-r,0,r*2,H);c.clip();for(const q of[1,-1]){const v=c.createLinearGradient(0,cy,0,cy+q*hy);v.addColorStop(0,'rgba(90,170,255,0)');v.addColorStop(.16,'rgba(84,164,255,.16)');v.addColorStop(.6,'rgba(96,178,255,.42)');v.addColorStop(1,'rgba(70,140,255,.12)');c.strokeStyle=v;c.lineWidth=s;c.globalAlpha=klemm(.62+.6*kraft)*rest;c.beginPath();for(let i=-15;i<=15;i++)if(i){c.moveTo(cx+i*W*.021,cy+q*hy*.1);c.lineTo(cx+i*W*.21,cy+q*hy)}for(let k=0;k<11;k++){const z=1+((k-fahrt)%11+11)%11*.92,y=cy+q*hy/z;c.moveTo(cx-W,y);c.lineTo(cx+W,y)}c.stroke()}c.restore();if(weit<1){strich(cx-r,cy-H*.5*weit,cx-r,cy+H*.5*weit,1.1*s,1-weit);strich(cx+r,cy-H*.5*weit,cx+r,cy+H*.5*weit,1.1*s,1-weit)}}
  /* Lichtpunkte, die vorbeiziehen */
  if(t>.4&&rest>.01){const zahl=Math.round(P.length*anteil),dz=.012+.05*kraft+.09*o;for(let b=0;b<3;b++){c.globalAlpha=[.2,.42,.8][b]*teil(t,.4,1.4)*rest;c.strokeStyle=['#5aa6ff','#8ccbff','#dff1ff'][b];c.lineWidth=s*[.9,1.3,1.9][b];c.beginPath();for(let i=0;i<zahl;i++){const p=P[i],z=((p[2]-fahrt*.16)%1+1)%1;if((z>.6?0:z>.26?1:2)!==b)continue;const k=.3/(z+.05),l=.3/(z+dz+.05),x=cx+p[0]*W*k*.62,y=cy+p[1]*H*k*.62;if(x<-20||x>W+20||y<-20||y>H+20)continue;c.moveTo(x,y);c.lineTo(cx+p[0]*W*l*.62,cy+p[1]*H*l*.62+.01)}c.stroke()}}
  /* Glasscheiben gleiten aus der Tiefe an die Wände */
  for(const[q,z0,l,y1,h1,i]of SCHEIBEN){const hoch=H>W*1.2,y0=y1*(hoch?2.3:1),h=h1*(hoch?.5:1),d=aus(teil(t,3+i*.22,4.5+i*.22));if(!d||rest<.02)continue;const z=z0+(1-d)*9-o*z0*.8+Math.sin(t*.7+i*2)*.03,z2=z+l;if(z<.35)continue;const X=q*.67*W,ort=(a,b)=>[cx+X/a,cy+b*H*1.25/a],e=.07,E8=[[z,y0-h/2+h*e],[z+l*e,y0-h/2],[z2-l*e,y0-h/2],[z2,y0-h/2+h*e],[z2,y0+h/2-h*e],[z2-l*e,y0+h/2],[z+l*e,y0+h/2],[z,y0+h/2-h*e]].map(v=>ort(...v)),v=c.createLinearGradient(E8[0][0],0,E8[3][0],0);v.addColorStop(0,'rgba(150,206,255,.34)');v.addColorStop(.22,'rgba(96,166,255,.17)');v.addColorStop(.55,'rgba(120,186,255,.1)');v.addColorStop(.62,'rgba(190,226,255,.2)');v.addColorStop(.7,'rgba(90,150,250,.07)');v.addColorStop(1,'rgba(70,130,240,.05)');c.globalAlpha=d*rest*klemm(.8+.5*kraft);c.fillStyle=v;c.beginPath();E8.forEach((p,k)=>k?c.lineTo(...p):c.moveTo(...p));c.closePath();c.fill();c.lineWidth=s*klemm(2/z,.6,1.5);c.strokeStyle='rgba(168,216,255,.62)';c.stroke();c.lineWidth=s*klemm(3.4/z,.8,2.6);c.strokeStyle='rgba(236,247,255,.8)';c.beginPath();c.moveTo(...E8[7]);c.lineTo(...E8[0]);c.lineTo(...E8[1]);c.stroke()}
  /* weite Bögen, größer als der Bildschirm */
  c.lineCap='butt';for(let i=0;i<3;i++){const[r,v,S]=BOEGEN[i],d=aus(teil(t,3+i*.3,4.4+i*.3));if(!d||rest<.02)continue;c.globalAlpha=(.3-.06*i+.25*kraft)*rest;c.strokeStyle='#6db6ff';c.lineWidth=s*(1.6+i*.5);c.beginPath();const w=(t-3)*v+(1-d)*2.4+o*v*7,R=r*m*(1+o*.7);for(let k=0;k<6;k+=2){const a=S[k]+w,b=a+(S[k+1]-S[k])*d;c.moveTo(cx+Math.cos(a)*R,cy+Math.sin(a)*R);c.arc(cx,cy,R,a,b)}c.stroke()}
  /* Minutenring: sechzig Striche, hell bis zur jetzigen Minute */
  const R=1+o*1.5,mr=aus(teil(t,2.95,4)),hell=rest**1.6;if(mr>0&&hell>.01){const r=.37*m*R*mix(2.3,1,mr),w0=(1-mr)*-1.5;for(const an of[0,1]){c.globalAlpha=(an?.95:.4)*mr*hell;c.strokeStyle=an?'#e6f4ff':'#5fa9f5';c.lineWidth=s*(an?2:1.4);c.beginPath();for(let i=0;i<60;i++)if((i<=minute)===!!an){const a=i/60*PI2-PI2/4+w0*(1+i/90),l=(i%5?.014:.028)*m,x=Math.cos(a),y=Math.sin(a);c.moveTo(cx+x*r,cy+y*r);c.lineTo(cx+x*(r+l),cy+y*(r+l))}c.stroke()}
   const z=beide(teil(t,3.3,4.6));c.globalAlpha=.5*hell;c.strokeStyle='#86c8ff';c.lineWidth=s*1.1;c.beginPath();for(const q of[1,-1])c.arc(cx,cy,.425*m*R,-PI2/4,-PI2/4+q*z*Math.PI,q<0),q>0&&c.moveTo(cx,cy-.425*m*R);c.stroke();if(z>0&&z<1)for(const q of[1,-1]){const a=-PI2/4+q*z*Math.PI;c.globalAlpha=.9;c.drawImage(schein,cx+Math.cos(a)*.425*m-34*s,cy+Math.sin(a)*.425*m-34*s,68*s,68*s)}}
  /* Stundenring: vierundzwanzig Bögen, hell bis zur jetzigen Stunde */
  if(t>4.95&&hell>.01)for(const an of[0,1]){c.strokeStyle=an?'#9ad6ff':'#3f7fd6';c.lineWidth=s*(an?4.2:3);c.globalAlpha=(an?.85:.36)*hell;c.beginPath();for(let i=0;i<24;i++)if((i<=stunde)===!!an){const d=aus(teil(t,4.98+i*.022,5.3+i*.022));if(!d)continue;const a=i/24*PI2-PI2/4+.03,r=.325*m*R*mix(1.25,1,d),b=a+(PI2/24-.06)*d;c.moveTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);c.arc(cx,cy,r,a,b)}c.stroke()}
  c.lineCap='round';
  /* I, O, N */
  const h=.085*m,d=.2*m,p2=beide(teil(t,4.5,5)),p3=beide(teil(t,5.7,6.1)),dick=3*s*(1+.5*kraft),da=1-teil(t,7.75,8.35),xI=cx-d/2*(p2+p3),xO=cx+d/2*(p2-p3),xN=cx+d*mix(1.25,1,p3);
  if(o&&!kante){const w=$('wk').children,l=innerWidth>=1000&&B.wk?w[0].getBoundingClientRect():null,r=l&&w[1].getBoundingClientRect();kante={l:l?.height>40?l:null,r:r?.height>40?r:null}}
  if(t<2.9){const k=t<.75?mix(.05,.17,beide(teil(t,0,.75))):0,z=ein(teil(t,2.42,2.9)),w=z*Math.PI/2,l=t<.75?k*W:mix(mix(.17*W,.62*W,aus(teil(t,.75,1.15))),h,beide(teil(t,1.7,2.85)));strich(cx-Math.cos(w)*l,cy-Math.sin(w)*l,cx+Math.cos(w)*l,cy+Math.sin(w)*l,mix(1.3*s,dick,z),t<.75?.9:1)}
  else{const k=kante?.l,x=k?mix(xI,k.right+7,o):xI-o*W*.2,y=k?mix(cy,k.top+k.height/2,o):cy,l=k?mix(h,k.height/2,o):h;strich(x,y-l,x,y+l,mix(dick,1.4*s,o),k?da:rest)}
  if(t>4.4){const z=teil(t,4.4,5),r=t<5?mix(.95*m,h,ein(z)):mix(h,Math.max(h,K.r||h),o);ring(xO,cy,r,mix(dick,1.2*s,o),(t<5?ein(z):1)*(1-teil(t,7.8,8.6)))}
  if(t>5.72){const k=kante?.r,X=k?k.left-7:cx+W*.2+d,b=h*.72,y=k?mix(cy,k.top+k.height/2,o):cy,l=k?mix(h,k.height/2,o):h,al=k?da:rest,Q=[[xN-b,1],[xN-b,-1],[xN+b,1],[xN+b,-1]].map(([x,q])=>[mix(x,X,o),y+q*l]);let z=beide(teil(t,5.72,6.1))*3;for(let i=0;i<3&&z>0;i++,z--){const v=Math.min(1,z);strich(...Q[i],mix(Q[i][0],Q[i+1][0],v),mix(Q[i][1],Q[i+1][1],v),mix(dick,1.4*s,o),al*(i===1?rest:1))}}
  /* das Datum, solange der Name steht */
  const dt=teil(t,5.1,5.7)*(1-teil(t,6.95,7.25));if(dt>0){c.globalAlpha=dt*.8;c.fillStyle='#b9d6f5';c.textAlign='center';c.textBaseline='middle';c.font=`400 ${Math.max(12,.0225*m).toFixed(1)}px -apple-system,BlinkMacSystemFont,"SF Pro Text",Inter,system-ui,sans-serif`;if('letterSpacing'in c)c.letterSpacing='.04em';c.fillText(datum,cx,cy+.185*m)}
  /* Wellen bei jedem Einschlag, quer über alles */
  const diag=Math.hypot(W,H);for(const q of SCHLAG)for(const v of[0,.14]){const x=teil(t,q+v,q+v+1.35);if(!x||x===1)continue;c.globalAlpha=(1-x)**2*(v?.28:.6);c.strokeStyle=v?'#5aa6ff':'#cfeaff';c.lineWidth=s*(1+7*(1-x));c.beginPath();c.arc(cx,cy,aus(x)*diag*.6,0,PI2);c.stroke()}
  if(schluss)return}}

/* ---- Was danach gesagt und gezeigt wird ---- */
const auftaktKopf=()=>`${gruss()}${anrede()}. Willkommen${AUF.vorher?' zurück':''}.`,claudeWach=()=>bereit?Promise.resolve():new Promise(r=>{let n=0;const u=setInterval(()=>{if(bereit||++n>80){clearInterval(u);r()}},100)});
/* liest Listen, Kalender und Wetter schon während des Bildes */
function auftaktVorab(){const listen=Promise.all([mitteilungen,fristen,aufgaben,erinnerungen].map(l=>l.fertig)).then(()=>binnen(kalLauf,3e3)),sucht=()=>!!wetterLauf||kannHuelle('wetter.lesen')||!!(hierOrt()&&(!bereit||sample&&grenzen.webSearch));let fertig=false,d=null;
 const wetter=(kannHuelle('wetter.lesen')?Promise.resolve():claudeWach()).then(()=>wetterTag(undefined,1)).then(t=>{d=t?wetterMerk?.d||null:null;return t},()=>'').finally(()=>{fertig=true;if(WK.art==='tag'&&WK.zug===zug)tagKarten(d)});
 return{karten:()=>tagKarten(d,{wartet:!fertig&&sucht()}),
  async rest(kopf){await binnen(listen,2500);const w=await binnen(wetter,6500)||'',an=WK.zug===zug,soll=!berichtDa()&&E.tagesbericht!=='aus';let t=w;if(soll){const b=await tagesText(false,kopf);berichtFertig(b.text,E.tagesbericht!=='vorlesen');if(E.tagesbericht==='vorlesen')t=b.text.slice(kopf.length).trim()}if(an){tagKarten(d);/* auf dem Telefon bleibt ein Bild stehen, sonst rückt der Text bei jedem Wechsel */if(innerWidth>=1000)tagFolge(d);else if(d)wetterBildZeig(d)}return t}}}
/* wie antworte(), nur kommt der Rest nach, während der Gruß schon spricht */
async function sprichNach(kopf,nach){wechsel();const n=nr;neueBitte('',{fertig:true});neuerZug('');tat();WK.zug=zug;const M=strom=mundFuer(n,zug.u);letzteAntwort=kopf;M.setz(kopf+' ');const w=await Promise.resolve(nach()).catch(()=>'');if(n!==nr)return'';const t=w?kopf+' '+w:kopf;letzteAntwort=t;$('ansage').textContent=t;M.ende(t);return t}
/* der erste Start des Tages: Auftakt, Gruß und der Tagesbericht in einem */
function auftaktStart(){return AUF.start??=(async()=>{leg('auftakt',tagHeute());const v=auftaktVorab(),wie=await auftaktSpiel(v.karten);if(wie!=='gut')return;const kopf=auftaktKopf();let o='';const t=await sprichNach(kopf,async()=>{const r=await v.rest(kopf);o=ortFrage();return[r,o].filter(Boolean).join(' ')});if(!t)return;chat.merke({t:Date.now(),i:'',e:t});if(o)ortAntwort()})().catch(e=>console.error(e)).finally(()=>AUF.start=null)}
/* auf Zuruf, so oft man mag */
async function auftaktRuf(){leg('auftakt',tagHeute());AUF.vorher=true;const v=auftaktVorab();if(await auftaktSpiel(v.karten)!=='gut')return'';const kopf=auftaktKopf();return{text:kopf,nach:()=>v.rest(kopf)}}
const auftaktStell=an=>{E.auftakt=an;sichere();const e=$('e-auftakt');if(e)e.checked=an;return an?'Gut. Einmal am Tag fahre ich mit Bild und Klang hoch.':'Der Auftakt bleibt aus. Auf „Fahr hoch“ kommt er trotzdem.'};
zuerst(/^(?:(?:so|hallo|hey|hi|ion)[, ]+)*(?:ich bin (?:jetzt |nun )?(?:wieder )?(?:zurück|zu ?hause|daheim)(?: ion)?|ich bin wieder da|fahre? (?:(?:dich|das|den|alles|ion|system|systeme|rechner|bitte|mal|jetzt|wieder) )*hoch|(?:system(?:e)? |ion )?(?:bitte )?hochfahren|(?:starte?|spiele?|zeige?)(?: mir)?(?: bitte)?(?: (?:den|die|das|noch ?mal))* (?:auftakt|hochfahr\w*|startsequenz)|auftakt)$/i,()=>auftaktRuf());
zuerst(/^(?:kein(?:en)? auftakt(?: mehr)?|(?:schalte?|stelle?|mach) (?:den |bitte )*(?:auftakt|hochfahranimation|startsequenz) (?:bitte )?(aus|ab|an|ein)|(?:auftakt|startsequenz) (aus|an))$/i,m=>auftaktStell(/^(?:an|ein)$/i.test(m[1]||m[2]||'')));
/* Escape, Leertaste und Eingabe wirken hier und nicht darunter; wer losschreibt, will schreiben */
addEventListener('keydown',e=>{if(!/wartet|laeuft/.test(AUF.stand)||e.metaKey||e.ctrlKey||e.altKey)return;if(/^(?:Escape|Enter| )$/.test(e.key)){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)auftaktTipp(e.key==='Escape'?'ab':'los')}else if(e.key.length===1)auftaktTipp('ab')},true);
beimStart(()=>{
 /* Schalter in den Einstellungen, beim Tagesbericht */
 if(!$('e-auftakt')){const s=el('input',{id:'e-auftakt',type:'checkbox',on:{change:()=>auftaktStell(s.checked)}});$('tagfeld').append(el('label',{},el('span',{},'Auftakt',el('small',{text:'einmal am Tag mit Bild und Klang hochfahren'})),s))}
 const zeig=()=>{$('e-auftakt').checked=!!E.auftakt},alt=einstNeu;einstNeu=()=>{alt();zeig()};zeig();
 /* Im Browser gibt es vor dem ersten Tipp keinen Ton: So lange steht das Ruhebild. In der App beginnt der Auftakt mit „tag.beginnt“. */
 if(E.toene&&E.auftakt&&!auftaktDa())auftaktKlang();leg('auftaktprobe',1);if(huelle||lies('auftaktprobe',0)!==1||!auftaktDran())return;auftaktFeld(true);AUF.stand='wartet';const u=setInterval(()=>{if(AUF.stand!=='wartet')return clearInterval(u);if(B.z!=='ruhe'||B.form==='klein')auftaktTipp('ab')},150)});
