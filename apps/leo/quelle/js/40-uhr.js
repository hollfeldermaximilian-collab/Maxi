/* Zeit aus Lichtpunkten: Uhr, Timer und Stoppuhr als Ziffern in der Mitte. Die Werte kommen immer aus der echten Zeit, nie aus dem Bildtakt.
   Beim Timer sind die Ziffern mit Sand gefüllt. Er rieselt heraus, und wie hoch er noch steht, ist die Zeit, die bleibt. */
const ZEITBILD=(()=>{
 const SAND=[1,.71,.31],EIS=[.5,.77,1],BODEN=-.9,BERG=[.66,.30];let uhr=0,steht=null;
 /* ein Zeichen als Umriss mit Richtung nach außen und als Fläche, beide von oben nach unten geordnet */
 const Z=new Map(),W=150,H=190;
 function zeichen(c){if(Z.has(c))return Z.get(c);const k=el('canvas',{width:W,height:H}),x=k.getContext('2d',{willReadFrequently:true});x.font='600 200px -apple-system,"SF Pro Display",Inter,system-ui,sans-serif';x.textAlign='center';x.fillStyle='#fff';x.fillText(c,W/2,H-22);
  const D=x.getImageData(0,0,W,H).data,an=(i,j)=>i>=0&&j>=0&&i<W&&j<H&&D[(j*W+i)*4+3]>127,R=[],F=[];
  for(let j=0;j<H;j++)for(let i=0;i<W;i++)if(an(i,j)){F.push(i,j);if(!(an(i-1,j)&&an(i+1,j)&&an(i,j-1)&&an(i,j+1))){let a=0,b=0;for(let v=-3;v<4;v++)for(let u=-3;u<4;u++)if(!an(i+u,j+v)){a+=u;b+=v}const l=Math.hypot(a,b)||1;R.push(i,j,a/l,-b/l)}}
  const z={R:Float32Array.from(R),F:Float32Array.from(F)};Z.set(c,z);return z}
 const lauf=d=>d.id?erinnerungen.items.find(r=>r.id===d.id):null,zwei=n=>String(n).padStart(2,'0');
 /* was gerade gilt: Text, Rest des Sandes (1 voll, 0 leer), Sekunde für die Punktreihe */
 function stand(d){const n=Date.now();if(d.zaehlt)return d.zaehlt();/* ein Zähler: {text,reihe:0 bis 60 Lichter,geht} */
  if(d.art==='stoppuhr'){const s=stoppuhr.summe+(stoppuhr.an?n-stoppuhr.an:0),t=Math.floor(s/1e3),h=Math.floor(t/3600);return{text:(h?h+':'+zwei(Math.floor(t/60)%60):zwei(Math.floor(t/60)))+':'+zwei(t%60),reihe:s%1e3/1e3*60,geht:!!stoppuhr.an}}
  if(d.rest!=null){const r=lauf(d),um=!!r&&alarme.has(r.id),rest=Math.max(0,um?0:r?restVon(r):d.bis-n);return{text:kurzZeit(rest).replace(/^(\d):(\d\d)$/,'0$1:$2'),sand:klemm(rest/((r?.dauer||d.dauer||rest)||1)),geht:!r?.pausiert&&!um,um}}
  const z=new Date(d.zeit||n);return{text:zwei(z.getHours())+':'+zwei(z.getMinutes()),reihe:d.zeit?null:z.getSeconds()+z.getMilliseconds()/1e3,geht:!d.zeit}}
 /* Aufteilung der Punkte: Umrisse, Füllung, Strahl und Punktreihe */
 function plane(N,s){const L=[...s.text],timer=s.sand!=null,b=L.map(c=>c===':'?.46:1),A=Math.min(2/b.reduce((a,v)=>a+v,0),.52),q=A/122,o={A,q,y:timer?.52:.1,N,timer,text:'',faecher:[],voll:-1};
  let x=-b.reduce((a,v)=>a+v,0)*A/2;const ziffern=L.filter(c=>c!==':').length,nR=Math.floor(N*(timer?.5:.62)/(ziffern+.18*(L.length-ziffern)));let i=0;
  L.forEach((c,k)=>{const n=Math.floor(nR*(c===':'?.18:1));o.faecher.push({x:x+b[k]*A/2,von:i,n,c:''});i+=n;x+=b[k]*A});
  o.zahl=o.faecher.filter((_,k)=>L[k]!==':');o.strahl=[i,timer?Math.floor(N*.014):0];i+=o.strahl[1];o.reihe=[i,timer?0:Math.floor(N*.11)];i+=o.reihe[1];o.fuell=[i,N-i];
  o.g={orte:new Float32Array(N*3),farben:new Float32Array(N*3),normalen:new Float32Array(N*3),hell:new Float32Array(N),ton:.04};o.zufall=Float32Array.from({length:N},Math.random);
  const f=o.g.farben,m=o.g.normalen;for(let k=0,j=0;k<N;k++,j+=3){const c=timer&&(k>=o.fuell[0]||k>=o.strahl[0]&&k<o.strahl[0]+o.strahl[1])?SAND:EIS,v=.82+.36*o.zufall[k];f[j]=c[0]*v;f[j+1]=c[1]*v;f[j+2]=c[2]*v;m[j+2]=1}
  return o}
 const setz=(g,k,x,y,z,h)=>{const j=k*3;g.orte[j]=x;g.orte[j+1]=y;g.orte[j+2]=z;g.hell[k]=h};
 /* Umriss einer Ziffer: Kanten vorn und hinten, dazwischen die Wand */
 function umriss(o,f,c){f.c=c;const{R}=zeichen(c),n=R.length/4,g=o.g,T1=.07;for(let i=0;i<f.n;i++){const k=f.von+i,a=o.zufall[k],p=Math.min(n-1,Math.floor((i+a)/f.n*n))*4,w=i%5,z=w<3?T1:w<4?-T1:(a*2-1)*T1,j=k*3;setz(g,k,f.x+(R[p]+.5+(a*7%1-.5)*.9-W/2)*o.q,o.y-(R[p+1]+.5+(a*13%1-.5)*.9-95)*o.q,z,w<3?1.15:.5);g.normalen[j]=R[p+2]*(w<3?.5:1);g.normalen[j+1]=R[p+3]*(w<3?.5:1);g.normalen[j+2]=w<3?.8:w<4?-.8:0}}
 /* ein Korn der Füllung: noch in der Ziffer oder schon unten auf dem Haufen */
 function korn(o,i,drin){const k=o.fuell[0]+i,a=o.zufall[k],n=o.fuell[1],g=o.g,q=i/n;
  if(drin){const f=o.zahl[i%o.zahl.length],{F}=zeichen(f.c),p=Math.min(F.length/2-1,Math.floor(q*F.length/2+a*W*.8))*2;setz(g,k,f.x+(F[p]+a*17%1-W/2)*o.q,o.y-(F[p+1]+a*29%1-95)*o.q,(a*41%1*2-1)*.055,o.timer?.62:.3);return}
  const r=Math.cbrt(q+.02),e=Math.sqrt(a*53%1),w=(a*97%1)*T,j=k*3;setz(g,k,Math.cos(w)*e*r*BERG[0],BODEN+BERG[1]*r*(1-e)+.012*(a*61%1),Math.sin(w)*e*r*BERG[0]*.8,.7);g.normalen[j]=Math.cos(w)*.45;g.normalen[j+1]=.8;g.normalen[j+2]=.3+Math.sin(w)*.45}
 function stelle(o,s,t){const g=o.g;let neu=false;[...s.text].forEach((c,k)=>{const f=o.faecher[k];if(f.c!==c){umriss(o,f,c);neu=true}});
  if(!o.timer){if(neu)for(let i=0;i<o.fuell[1];i++)korn(o,i,true);
   const[a,n]=o.reihe;for(let i=0;i<n;i++){const k=a+i,p=i%60,z=o.zufall[k],u=z*T,v=Math.sqrt(z*31%1)*.013,an=s.reihe==null?0:klemm(s.reihe-p+.2);setz(g,k,(p-29.5)/29.5*.96+Math.cos(u)*v,-.42+Math.sin(u)*v,(z*71%1-.5)*.02,s.reihe==null?0:p%5?.16+an*.95:.34+an*.95)}
   return}
  /* von oben nach unten leeren: Korn i geht, sobald der Sand unter seinen Stand gefallen ist */
  const n=o.fuell[1],weg=Math.floor((1-s.sand)*n);if(neu||o.voll<0)for(let i=0;i<n;i++){if(i<weg?o.voll<0||i>=o.voll:true)korn(o,i,i>=weg)}else for(let i=Math.min(weg,o.voll);i<Math.max(weg,o.voll);i++)korn(o,i,i>=weg);o.voll=weg;
  /* Der Strahl: Die Punkte stehen in einer Linie, nur ihr Licht fällt. So reicht er immer bis auf den Haufen. */
  const[a,m]=o.strahl,y0=o.y-76*o.q,y1=BODEN+BERG[1]*Math.cbrt(1-s.sand+.02)-.01,rinnt=s.geht&&s.sand>0;for(let i=0;i<m;i++){const k=a+i,z=o.zufall[k],u=(i+z)/m,b=.013*(1.5-u),v=(Math.sqrt(u)*3.2+z*.35-t*2.6)%1;setz(g,k,(z*23%1-.5)*b*2,y0-(y0-y1)*u,(z*59%1-.5)*b*2,rinnt?.22+.95*Math.max(0,1-Math.abs((v<0?v+1:v)-.5)*3.4):0)}
  if(s.um){const v=.5+.5*Math.sin(t*5);for(const f of o.faecher)for(let i=0;i<f.n;i++)g.hell[f.von+i]=(i%5<3?1.15:.5)*(.35+.9*v)}}
 function takt(d){clearInterval(uhr);let t=0,vor=performance.now();const hier=()=>HOLO.jetzt?.form==='uhr'&&HOLO.jetzt.daten===d;
  uhr=setInterval(()=>{if(!hier()){if(HOLO.jetzt||performance.now()-vor>1e3){clearInterval(uhr);uhr=0}return}const n=performance.now();t+=Math.min(.3,(n-vor)/1e3);vor=n;if(document.hidden||KERN.eis||KERN.morph<1.6&&!ruhig)return;
   if(d.rest!=null&&d.id&&!lauf(d))return holoWeg();const s=stand(d);let o=steht;if(!o||o.d!==d||o.faecher.length!==s.text.length)o=neu(d,s);stelle(o,s,ruhig?0:t);KERN.nach(o.g)},ruhig?1e3:d.zeit?500:66)}
 function neu(d,s){const o=steht=plane(KERN.seite?KERN.seite**2:KERN.N,s);o.d=d;stelle(o,s,0);return o}
 FORM.uhr=d=>{if(d.rest!=null)d.bis??=Date.now()+d.rest;const s=stand(d),o=neu(d,s);takt(d);return{f:o.g,wert:'',zeile:d.text||(d.art==='stoppuhr'?'Stoppuhr':''),koerper:1,greif:1,start:0,neig:.06,pendel:.13,dreht:0,rest:d.rest}};
 /* gestellt zeigt er sich kurz, gerufen und beim Klingeln bleibt er stehen */
 const timerDaten=(r,fest)=>({id:r.id,rest:restVon(r),dauer:r.dauer,text:r.text==='Timer'?'':gross(r.text),bleibt:()=>alarme.has(r.id)||!!fest&&!!lauf(r)});
 function zeige(art){
  if(art==='timer'){const r=timerFinden('')||laufende()[0];if(!r)return'Es läuft kein Timer.';return holo('uhr',timerDaten(r,true))?`Noch ${sagDauer(restVon(r))}.`:timerStand()}
  if(art==='stoppuhr'){if(!stoppuhr.an&&!stoppuhr.summe)return'Die Stoppuhr läuft nicht.';holo('uhr',{art,bleibt:()=>!!stoppuhr.an});return stoppuhrTun('stand')}
  const ab=Date.now();holo('uhr',{bleibt:()=>Date.now()-ab<3e5});return`Es ist ${uhrS(jetzt())}.`}
 /* vor „Zeig … als Hologramm“, das sonst ein Bild davon sucht */
 const vorne=(re,f)=>{REGELN.unshift([re,f]);vornAn++};
 const ZEIG='(?:bitte )?(?:zeige?|blende?|projiziere?|mache?|forme?)(?: (?:mir|uns|mal|bitte|doch|kurz))* ',DAZU='(?: (?:an|ein|groß|als hologramm|in lichtpunkten|aus lichtpunkten|in der mitte|bitte|mal))*[.!?]*$';
 vorne(new RegExp('^'+ZEIG+'(?:die |den )?(?:aktuelle |genaue |jetzige )?(?:uhrzeit|(?<=die )uhr|(?<=die )zeit)'+DAZU,'i'),()=>zeige('uhrzeit'));
 vorne(new RegExp('^'+ZEIG+'(?:den |meinen |die |das )?(?:laufenden )?(?:\\p{L}*timer|countdown|restzeit)'+DAZU,'iu'),()=>zeige('timer'));
 vorne(new RegExp('^'+ZEIG+'(?:die |meine )?(?:laufende )?stopp?uhr'+DAZU,'i'),()=>zeige('stoppuhr'));
 koennen({name:'uhr_zeigen',sagt:'Uhrzeit, laufender Timer oder Stoppuhr als große Ziffern aus Lichtpunkten in der Mitte. Beim Timer rieselt Sand heraus.',felder:{art:{type:'string',enum:['uhrzeit','timer','stoppuhr']}},pflicht:['art'],passt:/uhrzeit|(?:timer|countdown|stoppuhr).*(?:zeig|sehen|groß|hologramm)|(?:zeig|groß|hologramm).*(?:timer|countdown|stoppuhr|uhr)/i,tu:i=>zeige(i.art)});
 /* läuft ein Timer ab, steht er in der Mitte, solange es klingelt */
 const klingelt=r=>{if(r.art==='timer'&&(!HOLO.jetzt||HOLO.jetzt.form==='uhr'||HOLO.jetzt.form==='zahl')&&!HOLO.bau)holo('uhr',{...timerDaten(r),rest:0},1)};
 return{zeige,stand,timerDaten,klingelt}})();
Object.assign(HOLO.hilf,{ZEITBILD});
