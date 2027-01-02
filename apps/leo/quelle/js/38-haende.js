/* Bedienung mit den Händen: vor der Kamera, mit der Maus oder mit den Fingern auf dem Bildschirm. Alle drei Wege rufen dieselben Handlungen.
   Zeigefinger (auch ein Finger auf dem Glas, nicht die Maus): Punkte weichen aus · greifen und bewegen: drehen (nicht, was aus einem Bild geformt ist) · zwei Hände auseinander: größer · schnell wischen: wegwerfen · Faust: zusammenziehen, dann öffnen: Teile auseinander
   Dazu Blick (der Kopf verschiebt die Perspektive) und Schaufenster (jemand kommt näher, L.E.O. wacht auf).
   Die Kamera geht nur auf ausdrücklichen Wunsch an, ist sichtbar angezeigt und mit einem Klick aus. Gerechnet wird in haende/arbeiter.js auf diesem Gerät: Kein Bild verlässt es, keines wird behalten.
   HAENDE.gesten()  erkennt aus Handstellen die Geste, ohne Kamera prüfbar · HAENDE.groesse(f) .drehe(x,y) .wirf(x,y) .teile(an)  die Handlungen
   HAENDE.stelle()  worauf zuletzt gezeigt wurde · HAENDE.stelleUm(zeit)  worauf um diese Zeit gezeigt wurde · Flächen mit data-hand bekommen Griff und Bewegung der Hand als gewöhnliche Zeigerereignisse */
Object.assign(PFADE,{hand:'M7.500 12.500V6.700a1.400 1.400 0 012.800 0V11M10.300 11V4.900a1.400 1.400 0 012.800 0V11M13.100 11V5.900a1.400 1.400 0 012.800 0v5.600M15.900 11.500V8.400a1.400 1.400 0 012.800 0V14c0 4-2.600 6.500-6.200 6.500-2.900 0-4.500-1.300-5.900-3.700l-2.300-4a1.400 1.400 0 012.300-1.500l.9 1.200',auge2:'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 14.800a2.800 2.800 0 100-5.600 2.800 2.800 0 000 5.600z'});
const HAENDE=(()=>{
 const h=HOLO,K=KERN;
 const steht=()=>h.jetzt&&!h.karten.length&&K.form&&!/^(?:wirbel|suche|denkt|musik)$/.test(h.jetzt.form)&&B.form!=='klein'?h.jetzt:null;
 const gestalt=j=>K.gewandelt||(j?.form==='ding'?j.daten.gestalt:j?.form==='szene'?j.daten.g:null);

 /* ---- Größe: ein Faktor auf den Radius des Schwarms, auf Karten auf ihren Maßstab. Kostet keinen neuen Punkt. ---- */
 const mass=feder(1,90);let zielM=1,fuer=null,gestaucht=false;
 const grenze=f=>klemm(f,.55,h.jetzt?.karte?4:1.75),sofort=()=>{if(ruhig){if(h.jetzt)haltung(h.jetzt);zeichne()}};
 const groesse=f=>{if(!steht())return 0;zielM=grenze(f);h.aktiv=Date.now();sofort();return zielM};
 {const alt=K.ort;K.ort=dt=>{alt(dt);if(h.jetzt!==fuer){fuer=h.jetzt;zielM=1;gestaucht=false}const z=gestaucht?zielM*.42:zielM;if(ruhig)mass.w=z;else mass.auf(z,Math.min(dt,.05));if(!h.jetzt?.karte)K.r*=mass.w}}
 {const alt=K.nachForm;K.nachForm=dt=>{alt(dt);if(h.jetzt?.karte)h.lupe=(ruhig?1:h.lupe||1)*mass.w;je(dt)}}
 /* der Satz galt der Form: Sie bleibt stehen, auch wenn sie nicht noch einmal genannt wird */
 const haelt=()=>{if(!h.jetzt)return;h.zug=zug;h.basis=h.davor;h.fest=true;h.sache={nr,form:h.jetzt.form};h.aktiv=Date.now()};
 const stauche=an=>{if(!steht())return false;gestaucht=an;h.aktiv=Date.now();sofort();return true};
 const drehe=(x,y)=>{const j=steht();if(!j?.greif)return false;h.aktiv=Date.now();if(j.starr)return false;if(ruhig){h.dx+=x;h.dy=klemm(h.dy+y,-1.3,1.3);sofort()}else{h.zx+=x;h.zy+=y}return true};

 /* ---- Wegwerfen: Die Punkte fliegen in die Richtung der Bewegung davon, danach kehren sie als Kern zurück. Geholt ist es mit einem Klick wieder. ---- */
 let wurf=0;
 /* Richtung auf dem Schirm → Richtung in der gedrehten Form */
 const zurueckgedreht=(x,y)=>{const o=K.wo([0,0,0]),v=[[.1,0,0],[0,.1,0],[0,0,.1]].map(p=>{const q=K.wo(p);return(q[0]-o[0])*x+(q[1]-o[1])*y}),l=Math.hypot(...v)||1;return v.map(a=>a/l)};
 function wirf(x=1,y=0){const j=steht(),l=Math.hypot(x,y)||1;if(!j||wurf)return false;h.fass=null;gestaucht=false;const g=gestalt(j),weg=()=>{wurf=0;if(j.daten.haelt==='wurf')j.daten.haelt=false;if(h.jetzt===j)holoWeg()};
  if(g&&!ruhig&&K.morph>1.6){const v=zurueckgedreht(x/l,y/l),n=g.orte.length/3,O=new Float32Array(g.orte),H=new Float32Array(n),alt=g.hell;if(j.form==='szene'&&!j.daten.haelt)j.daten.haelt='wurf';let s=9301;const z=()=>(s=(s*48271)%2147483647)/2147483647;for(let i=0;i<n;i++){const w=1.1+3.4*z()**1.6,b=.55*z();O[i*3]+=v[0]*w+(z()-.5)*b;O[i*3+1]+=v[1]*w+(z()-.5)*b;O[i*3+2]+=v[2]*w+(z()-.5)*b;H[i]=(alt?alt[i]:1)*Math.max(0,.5-w*.11)}/* die Punkte sind schon verwandelt (Schnitt, Röntgen, Regal), nicht noch einmal */if(K.um){K.um=null;K.umOrt=null}K.nach({...g,orte:O,hell:H});wurf=setTimeout(weg,620)}else weg();
  toast('Weggeworfen','Zurückholen',()=>hole(j));return true}
 function hole(j=h.letzte){if(!j)return false;clearTimeout(wurf);wurf=0;if(j.daten.haelt==='wurf')j.daten.haelt=false;const da=j.form==='szene'?SZENE.zeige(j.daten):holo(j.form,j.daten,1);if(da){h.zug=zug;h.basis=h.davor;h.fest=true;h.sache={nr,form:j.form}}return da}

 /* ---- Teile auseinander: Hand, Finger, Befehlsrad und Stimme gehen denselben Weg, die Regie kennt die Teile und ihre Namen ---- */
 const offenIst=()=>!!REGIE.stand?.u?.teile;
 /* antwortet mit einem Satz oder '' */
 function teile(an=!offenIst()){const j=steht();if(!j||j.karte||!gestalt(j)||an===offenIst())return'';h.aktiv=Date.now();return REGIE.TU.teile(an)||''}

 /* ---- Maus und Finger. Ziehen dreht schon (16-holo); hier kommen zwei Finger, Rad, Wurf und langes Drücken dazu. ---- */
 document.head.append(el('style',{text:`
body[data-h] :is(#buehne,#kern){touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
#app>#hzeiger{position:absolute;inset:0;max-width:none;margin:0;z-index:30;pointer-events:none;overflow:hidden}#hzeiger i{position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;background:radial-gradient(circle,rgba(190,228,255,.95) 0 3px,rgba(110,190,255,.26) 4px 10px,transparent 17px);opacity:0;transition:opacity .25s,scale .18s var(--k)}#hzeiger i.da{opacity:1}#hzeiger i.zu{scale:.62;filter:brightness(1.5)}
#app>#hkam{position:absolute;z-index:6;left:0;top:0;margin:0;width:var(--kb,128px);aspect-ratio:4/3;border-radius:16px;overflow:hidden;background:#05080d;padding:0;border:0;cursor:pointer;box-shadow:0 10px 30px -12px #000;animation:auf .4s var(--k)}
#hkam video,#hkam canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}#hkam video{opacity:.62}#hkam b{position:absolute;left:8px;bottom:7px;color:#fff;filter:drop-shadow(0 1px 2px #000)}#hkam b svg{display:block;width:15px;height:15px}#hkam em{position:absolute;right:5px;top:5px;display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:rgba(10,16,26,.62);color:#fff}#hkam em svg{width:12px;height:12px}
@media(max-width:999px){#app>#hkam{--kb:92px;border-radius:13px}}@media(max-width:999px) and (max-height:560px){#app>#hkam{--kb:74px}}
body[data-schau=zu] :is(#bild,#schein,#kegel){opacity:.16!important;transition:opacity 1.6s}body[data-schau] :is(#bild){transition:opacity .7s}
`}));
 const finger=new Map;let zwei=null,start=null,lang=0,letzteStelle=null;
 const zuK=(x,y)=>[(x-K.x)/K.r,-(y-K.y)/K.r],merkStelle=(x,y,wie,art)=>{letzteStelle={x,y,wie,zeit:Date.now()};spur(x,y,wie,art)};
 /* ---- Der Weg des Zeigers in den letzten Sekunden: Gemeint ist die Stelle beim Wort „das“, nicht die am Ende des Satzes ---- */
 const SPUR=[];function spur(x,y,wie,art){const n=Date.now(),l=SPUR.at(-1);if(l&&l.wie===wie&&l.art===art&&Math.hypot(l.x-x,l.y-y)<3&&(wie!=='hand'||n-l.zeit<45)){l.bis=n;return}SPUR.push({x,y,wie,art,zeit:n,bis:n});while(SPUR.length>240||SPUR.length>1&&n-SPUR[1].zeit>9e3)SPUR.shift()}
 /* wo der Zeiger um diese Zeit am längsten ruhte. Eine Maus liegt still, auch wenn sie nichts meldet; ein Finger gilt noch kurz, nachdem er weg ist; eine Hand nur, solange sie zu sehen ist. → {x,y,wie,zeit: zuletzt bewegt} */
 function stelleUm(t=Date.now(),vor=1150,nach=350){const von=t-vor,bis=Math.min(Date.now(),t+nach),HALT={hand:180,touch:9e3,pen:9e3},L=[];SPUR.forEach((p,i)=>{const e=Math.min(SPUR[i+1]?.zeit??Infinity,p.bis+(HALT[p.wie]??6e4)),a=Math.max(p.zeit,von),b=Math.min(e,bis);if(b>=a)L.push({...p,a,b})});const Z=L.some(p=>p.art==='zeigt')?L.filter(p=>p.art==='zeigt'):L;let best=null;
  for(const p of Z){let w=0,x=0,y=0,r=0,R=null;for(const q of Z){if(q.wie!==p.wie||Math.hypot(q.x-p.x,q.y-p.y)>42)continue;const m=(q.a+q.b)/2,g=(q.b-q.a+8)*Math.exp(-Math.abs(m-t)/650);w+=g;x+=q.x*g;y+=q.y*g;if(g>r){r=g;R=q}}/* ruhte die Maus an einer Stelle, gilt genau die: Die Mitte zweier naher Stellen läge auf einer Karte schon in der nächsten Gegend */if(!best||w>best.w)best={w,...(p.wie!=='hand'&&r>w*.4?{x:R.x,y:R.y}:{x:x/w,y:y/w}),wie:p.wie,art:p.art,zeit:p.zeit}}
  return best&&{x:best.x,y:best.y,wie:best.wie,art:best.art,zeit:best.zeit}}
 const abstand=()=>{const[a,b]=[...finger.values()];return Math.hypot(a.x-b.x,a.y-b.y)};
 const langHalt=()=>{clearTimeout(lang);lang=0};
 function runter(e){if(e.button>0||!h.jetzt||e.pointerId>=900)return;finger.set(e.pointerId,{x:e.clientX,y:e.clientY});merkStelle(e.clientX,e.clientY,e.pointerType);
  if(finger.size===1){start={x:e.clientX,y:e.clientY,zeit:performance.now(),weg:[]};if(e.pointerType!=='mouse')K.finger=zuK(e.clientX,e.clientY);langHalt();lang=setTimeout(()=>{lang=0;if(finger.size!==1||h.gezogen)return;const p=[...finger.values()][0];h.fass=null;h.gezogen=true;AN.lang?.(p.x,p.y)},560)}
  else if(finger.size===2&&steht()){langHalt();h.fass='zwei';h.gezogen=true;K.finger=null;zwei={d:Math.max(20,abstand()),f:zielM,klein:1}}}
 addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&!finger.size&&h.jetzt&&e.target.closest?.('#buehne,#hkarten'))merkStelle(e.clientX,e.clientY,'mouse');const f=finger.get(e.pointerId);if(!f)return;f.x=e.clientX;f.y=e.clientY;merkStelle(f.x,f.y,e.pointerType);if(h.gezogen)langHalt();
  if(zwei&&finger.size>=2){const v=abstand()/zwei.d;zwei.klein=Math.min(zwei.klein,v);if(!zwei.auf&&zwei.klein<.5&&v>zwei.klein*1.45){zwei.auf=true;stauche(false);teile()}else if(!zwei.auf){if(v<.5)stauche(true);else{stauche(false);groesse(zwei.f*v)}}return}
  if(e.pointerType!=='mouse')K.finger=zuK(f.x,f.y);if(start){start.weg.push([performance.now(),f.x,f.y]);if(start.weg.length>12)start.weg.shift()}},{passive:true});
 function hoch(e){if(!finger.delete(e.pointerId))return;langHalt();if(e.pointerType!=='mouse')K.finger=null;if(zwei){if(finger.size<2){if(!zwei.auf)stauche(false);zwei=null;h.fass=null;setTimeout(()=>h.gezogen=false,30)}start=null;return}
  /* geworfen heißt: in einem Zug und schnell aus der Form hinaus. Ein Schwung innerhalb dreht sie nur. */
  const s=start;start=null;if(!s||e.type==='pointercancel'||!steht())return;const n=performance.now(),w=s.weg.filter(p=>n-p[0]<90),a=w[0];if(!a||n-s.zeit>520)return;const dx=e.clientX-a[1],dy=e.clientY-a[2],v=Math.hypot(dx,dy)/Math.max(8,n-a[0]),raus=Math.min(K.r*1.2,innerWidth*.4,innerHeight*.4);if(v>1.5&&Math.hypot(e.clientX-s.x,e.clientY-s.y)>K.r*.9&&Math.hypot(e.clientX-K.x,e.clientY-K.y)>raus)wirf(dx,dy)}
 $('buehne').addEventListener('pointerdown',runter);addEventListener('pointerup',hoch);addEventListener('pointercancel',hoch);
 $('buehne').addEventListener('wheel',e=>{if(!steht())return;e.preventDefault();groesse(zielM*Math.exp(-klemm(e.deltaY*(e.deltaMode?18:1),-120,120)*.0022))},{passive:false});
 /* weitere Griffe (js/51-formen.js): griff(z) übernimmt ihn, wenn es wahr liefert; dann kommen zieht(z) und los(z). zeigt(z) übernimmt den gestreckten Finger. */
 const AN={lang:null,griff:null,zieht:null,los:null,zeigt:null,zeigtNicht:null,/* js/51-formcheck.js: 33 Stellen des Körpers je Bild, oder null */koerper:null,/* js/51-vortrag.js: Lage des Gesichts je Bild, oder null */kopf:null};
 for(const e of[$('buehne'),$('hkarten')])e.addEventListener('contextmenu',e=>{if(!h.jetzt||!AN.lang)return;e.preventDefault();langHalt();AN.lang(e.clientX||K.x,e.clientY||K.y)});

 /* ---- Gesten aus Handstellen. Rein und ohne Uhr: gesten().nimm(funde.haende, zeit, seitenverhältnis) → {haende:[{id,x,y,art}],ereignisse:[…]} ----
    art: offen, zeigt, griff, faust. x,y: 0 bis 1 wie im Spiegel, links ist links. */
 const STELLE={griff:[4,8],zeigt:[8],faust:[5,9,13,17],offen:[0,5,9,13,17]};
 function haltungVon(f,s){const q=f.w||f.p,k=f.w?1:s,d=(a,b)=>Math.hypot((q[a*3]-q[b*3])*k,q[a*3+1]-q[b*3+1],(q[a*3+2]-q[b*3+2])*k),m=(d(0,9)+d(0,5)+d(0,17))/3||1e-6,aus=[5,9,13,17].map(i=>d(i+3,0)>d(i+1,0)*1.1),n=aus.filter(Boolean).length;
  return{spitz:d(4,8)/m,n,aus,/* in der Faust liegt die Zeigefingerspitze am Handteller, im Griff steht sie davor */eng:n?9:d(8,0)/m,faust:n===0&&d(8,0)/m<1.25,zeigt:aus[0]&&!aus[1]&&!aus[2]}}
 function gesten(){let H=[],nr1=0,paar=null,pause=0,takt=66,zuletzt=0;/* takt: wie schnell das Gerät Bilder schafft. Auf langsamen Geräten gelten längere Fristen, sonst fehlt dazwischen ein Bild. */
  const eins=(a,wert,dt)=>{/* One-Euro: ruhig, wenn die Hand ruht, flink, wenn sie fährt */const v=(wert-a.x)/Math.max(dt,.001);a.v+=(v-a.v)*(1-Math.exp(-dt*8));const g=1.6+9*Math.abs(a.v),e=1-Math.exp(-2*Math.PI*g*dt);a.x+=(wert-a.x)*e;return a.x};
  return{nimm(L,zeit,s=4/3){const E=[],alt=H,neu=[];if(zuletzt&&zeit>zuletzt)takt+=(Math.min(600,zeit-zuletzt)-takt)*.3;zuletzt=zeit;
   for(const f of L||[]){const w=haltungVon(f,s),mx=1-(f.p[0]+f.p[15]+f.p[51])/3,my=(f.p[1]+f.p[16]+f.p[52])/3;let a=null,b=.3;for(const x of alt)if(!neu.includes(x)){const d=Math.hypot(x.mx-mx,x.my-my);if(d<b){b=d;a=x}}
    a??={id:++nr1,seit:zeit,art:'',will:'',mal:0,artSeit:zeit,weg:[],fx:null};const dt=klemm((zeit-(a.zeit??zeit-66))/1e3,.01,.3);
    /* eine Faust bleibt eine, auch wenn die Messung an der Grenze zittert */let will=w.faust||a.art==='faust'&&w.eng<1.45?'faust':a.art==='griff'?w.spitz<.62?'griff':'offen':w.spitz<.4&&!(w.zeigt&&w.spitz>.3)?'griff':w.zeigt?'zeigt':'offen';if(will==='offen'&&w.zeigt)will='zeigt';
    if(will===a.art)a.mal=0;else{a.mal=will===a.will?a.mal+1:1;a.will=will;if(a.mal>=2||!a.art){a.vorArt=a.art;a.vorSeit=a.artSeit;a.art=will;a.artSeit=zeit;a.mal=0;a.fx=null}}
    const S=STELLE[a.art],px=1-S.reduce((v,i)=>v+f.p[i*3],0)/S.length,py=S.reduce((v,i)=>v+f.p[i*3+1],0)/S.length;if(!a.fx){a.fx={x:px,v:0};a.fy={x:py,v:0}}a.x=eins(a.fx,px,dt);a.y=eins(a.fy,py,dt);a.mx=mx;a.my=my;a.zeit=zeit;a.weg.push([zeit,mx,my,a.art]);while(a.weg.length&&zeit-a.weg[0][0]>900)a.weg.shift();neu.push(a)}
   /* kurz verdeckt ist nicht losgelassen */for(const x of alt)if(!neu.includes(x)&&zeit-x.zeit<Math.max(220,takt*1.7))neu.push(x);H=neu;const da=H.filter(x=>x.zeit===zeit);
   /* Faust: erst wenn sie ruht, zieht sie zusammen. Öffnet sie sich, geht es auseinander. */
   for(const x of da){const w=x.weg.filter(p=>p[3]==='faust'&&zeit-p[0]<=Math.max(440,takt*2.6)),ruht=w.length>1&&w.every(p=>Math.hypot(p[1]-x.mx,p[2]-x.my)<.035);if(x.art==='faust'&&!x.zu&&!x.faehrt&&zeit-x.artSeit>240&&H.length<2){if(ruht){x.zu=true;E.push({art:'zu',id:x.id})}}if(x.art==='faust'&&!x.zu&&w.length&&Math.hypot(w[0][1]-x.mx,w[0][2]-x.my)>.05)x.faehrt=true;if(x.art!=='faust'){if(x.zu)E.push({art:x.art==='offen'?'auf':'los',id:x.id});x.zu=x.faehrt=false}}
   for(const x of alt)if(x.zu&&!H.includes(x))E.push({art:'los',id:x.id});
   /* zwei Hände: ihr Abstand */
   const P=da.filter(x=>zeit-x.seit>180);if(P.length===2&&P[0].art!=='zeigt'&&P[1].art!=='zeigt'){const d=Math.max(.05,Math.hypot((P[0].mx-P[1].mx)*s,P[0].my-P[1].my)),fest=P.every(x=>/griff|faust/.test(x.art)),k=fest?'fest':'offen';if(!paar||paar.k!==k){paar={k,d,an:fest}}const v=d/paar.d;if(!paar.an&&(v>1.18||v<.84)){paar.an=true;paar.d=d}else if(paar.an)E.push({art:'zwei',v:d/paar.d,neu:!paar.war}),paar.war=true;pause=zeit+500}else if(paar&&H.length<2){if(paar.war)E.push({art:'zweiaus'});paar=null}
   /* Wischen: eine offene Hand, die schon da war und kurz ruhte, fährt schnell quer durchs Bild */
   if(da.length===1&&!paar&&zeit>pause){const x=da[0],W=x.weg,jung=W.filter(p=>zeit-p[0]<=330),vor=W.filter(p=>zeit-p[0]>330&&zeit-p[0]<=700);if(x.art!=='griff'&&x.art!=='faust'&&zeit-x.seit>450&&jung.length>2&&vor.length>1&&!W.some(p=>zeit-p[0]<700&&/griff|faust/.test(p[3]))){const a=jung[0],dx=(x.mx-a[1])*s,dy=x.my-a[2],r=Math.hypot((vor.at(-1)[1]-vor[0][1])*s,vor.at(-1)[2]-vor[0][2]),weit=Math.hypot(dx,dy);let bahn=0;jung.slice(1).forEach((p,i)=>bahn+=Math.hypot((p[1]-jung[i][1])*s,p[2]-jung[i][2]));if(weit>.36&&r<.16&&weit>bahn*.86){E.push({art:'wisch',x:dx/weit,y:dy/weit});pause=zeit+1100}}}
   return{haende:da.map(({id,x,y,art,artSeit})=>({id,x,y,art,seit:artSeit})),ereignisse:E}},get zahl(){return H.length}}}

 /* ---- Was die Hände bewirken ---- */
 const Z=new Map;let zeigerE=null,G=gesten(),zweiF=1;
 /* der mittlere Teil des Kamerabilds reicht über den ganzen Schirm, sonst müsste man sich strecken */
 const aufSchirm=(x,y)=>[klemm((x-.14)/.72,0,1)*innerWidth,klemm((y-.16)/.62,0,1)*innerHeight];
 const zeigerAus=()=>{for(const z of Z.values()){laesst(z);z.e.remove()}Z.clear();h.hand=false;K.finger=null};
 const ereignis=(wo,art,z)=>wo.dispatchEvent(new PointerEvent(art,{clientX:z.x,clientY:z.y,pointerId:900+z.id%50,pointerType:'touch',isPrimary:true,button:art==='pointermove'?-1:0,buttons:art==='pointerup'?0:1,bubbles:true,cancelable:true}));
 function laesst(z){if(z.eigen){z.eigen=false;AN.los?.(z)}if(z.ziel){ereignis(z.ziel.isConnected?z.ziel:window,'pointerup',z);if(Date.now()-z.ab<450&&Math.hypot(z.x-z.x0,z.y-z.y0)<26)z.ziel.closest?.('button')?.click();z.ziel=null}if(z.dreht){z.dreht=false;if(h.fass==='hand')h.fass=null}}
 function wirke({haende,ereignisse}){zeigerE??=$('app').appendChild(el('div',{id:'hzeiger','aria-hidden':'true'}));const da=new Set;
  for(const x of haende){let z=Z.get(x.id);const[sx,sy]=aufSchirm(x.x,x.y);if(!z){z={id:x.id,x:sx,y:sy,e:zeigerE.appendChild(el('i'))};Z.set(x.id,z);requestAnimationFrame(()=>z.e.classList.add('da'))}
   /* Wechselt die Haltung, wechselt auch die Stelle der Hand, die gilt: dann neu ansetzen statt springen */const hielt=/griff|faust/.test(z.art||''),haelt1=/griff|faust/.test(x.art),wechsel=z.art!==x.art,vx=z.zx??sx,vy=z.zy??sy;z.art=x.art;z.zx=sx;z.zy=sy;z.weg=0;da.add(x.id);
   /* abgelegt wird, wo die Finger zuletzt hielten, nicht wo der Zeiger gerade nachkommt */if(hielt&&!haelt1){if(z.ziel){z.x=vx;z.y=vy;ereignis(window,'pointermove',z)}laesst(z)}if(wechsel&&hielt!==haelt1){z.x=sx;z.y=sy}if(haelt1&&!hielt){z.x0=z.x;z.y0=z.y;z.ab=Date.now();z.lang=false;const f=document.elementsFromPoint(z.x,z.y).find(e=>e.closest?.('[data-hand]'));if(f){z.ziel=f;ereignis(f,'pointerdown',z)}else if(steht()&&AN.griff?.(z))z.eigen=true;else if(steht()?.greif&&haende.length===1){z.dreht=true;h.fass='hand'}}z.e.classList.toggle('zu',haelt1);if(ruhig)folge(z,1)}
  for(const[id,z]of Z)if(!da.has(id)&&++z.weg>4){laesst(z);z.e.classList.remove('da');setTimeout(()=>z.e.remove(),300);Z.delete(id)}
  if(haende.length>1)for(const z of Z.values())if(z.dreht)laesst(z);h.hand=Z.size>0;
  const aufFlaeche=[...Z.values()].some(z=>z.ziel||z.eigen);if(!aufFlaeche)for(const e of ereignisse){if(e.art==='wisch')wirf(e.x,e.y);else if(e.art==='zu')stauche(true);else if(e.art==='los')stauche(false);else if(e.art==='auf'){if(gestaucht){stauche(false);teile()}}else if(e.art==='zwei'){if(e.neu)zweiF=zielM;groesse(zweiF*e.v)}}
  if(!haende.length&&!Z.size)K.finger=null}
 function folge(z,e){if(z.eigen&&gestaucht)stauche(false);const x=z.x,y=z.y;z.x+=(z.zx-z.x)*e;z.y+=(z.zy-z.y)*e;z.e.style.transform=`translate(${z.x.toFixed(1)}px,${z.y.toFixed(1)}px)`;merkStelle(z.x,z.y,'hand',z.art);if(z.ziel)ereignis(window,'pointermove',z);else if(z.eigen)AN.zieht?.(z);else if(z.dreht&&!gestaucht){/* fest gegriffen und ruhig gehalten: dasselbe wie langes Drücken */if(z.art==='griff'&&!z.lang&&Date.now()-z.ab>1100){z.lang=true;if(Math.hypot(z.x-z.x0,z.y-z.y0)<24){laesst(z);AN.lang?.(z.x,z.y);return}}drehe((z.x-x)/Math.max(60,K.r)*.95,(z.y-y)/Math.max(60,K.r)*.7)}else if(z.art==='zeigt'&&AN.zeigt?.(z))K.finger=null;else if(z.art!=='griff'&&z.art!=='faust'){AN.zeigtNicht?.();const f=zuK(z.x,z.y);K.finger=Math.hypot(...f)<1.6&&z.art==='zeigt'?f:null}}
 /* je Bild: Die Hand kommt fünfzehnmal in der Sekunde, der Schwarm läuft schneller. Dazwischen gleitet der Zeiger. */
 function je(dt){if(Z.size)for(const z of Z.values())folge(z,1-Math.exp(-dt*16));if(C?.will.blick)blickJe(dt)}

 /* ---- Blick: Wer den Kopf bewegt, sieht um die Form herum ---- */
 const blick={x:0,y:0,zx:0,zy:0,da:0};
 function blickNimm(k){if(!k){if(++blick.da>20){blick.zx=blick.zy=0}return}blick.da=0;const x=klemm((.5-k.x)*3,-1.5,1.5),y=klemm((k.y-.45)*3,-1.2,1.2);/* kleine Bewegungen sind Zittern */if(Math.abs(x-blick.zx)>.05)blick.zx=x;if(Math.abs(y-blick.zy)>.05)blick.zy=y}
 function blickJe(dt){const e=1-Math.exp(-dt/.38);blick.x+=(blick.zx-blick.x)*e;blick.y+=(blick.zy-blick.y)*e;K.zeiger=[blick.x,blick.y]}

 /* ---- Schaufenster ---- */
 const schau={nah:0,leer:0,wach:true,gruss:0};
 function schauNimm(k,t){const nah=k&&k.b>.13;if(nah){schau.leer=0;schau.nah||=t;if(!schau.wach&&t-schau.nah>700){schau.wach=true;B.schau='auf';if(!h.jetzt)welle();if(Date.now()-schau.gruss>6e4){schau.gruss=Date.now();if(B.z==='ruhe'&&!dialog)antworte(reihum('schau',[`Hallo. ${ds('Fragen Sie','Frag')} mich ruhig etwas.`,'Guten Tag. Ich bin L.E.O. und beiße nicht.',`Schön, dass jemand vorbeikommt. Was ${ds('möchten Sie','möchtest du')} sehen?`]))}}}else{schau.nah=0;schau.leer||=t;if(schau.wach&&t-schau.leer>2e4&&B.z==='ruhe'){schau.wach=false;B.schau='zu'}}}

 /* ---- Kamera und Arbeiter ---- */
 let C=null,A=null,tote=0,stand='';const wo=()=>self.HAENDE_WO||new URL('haende/',document.baseURI).href;
 const rechnet=()=>tote<3&&typeof Worker==='function'&&typeof createImageBitmap==='function'&&typeof DecompressionStream==='function'&&(huelle?kannHuelle('haende'):/^https?:$/.test(location.protocol)||!!self.HAENDE_WO),kamera=()=>!!navigator.mediaDevices?.getUserMedia&&(!huelle||kannHuelle('kamera'));
 function laden(was){if(!A){let a;try{a=A=new Worker(wo()+'arbeiter.js',{type:'module'})}catch{return Promise.reject(Error('Die Handerkennung startet hier nicht'))}a.da=new Set;a.onmessage=({data:m})=>{if(A!==a)return;if(m.art==='stand'){stand=m.ganz?Math.round(m.da/m.ganz*100)+' %':'';insel()}else if(m.art==='bereit'){for(const w of m.was)a.da.add(w);a.fertig?.()}else if(m.art==='funde')nimm(m);else if(m.art==='fehler'){if(m.bei==='bild')C&&(C.wartet=false);else a.kaputt?.(Error(m.text))}};a.onerror=e=>{e.preventDefault?.();tote++;a.kaputt?.(Error('Die Handerkennung startet hier nicht'));arbeiterWeg()}}
  const a=A,fehlt=was.filter(w=>!a.da.has(w));if(!fehlt.length)return Promise.resolve();return new Promise((ok,x)=>{a.fertig=()=>{if(was.every(w=>a.da.has(w))){a.fertig=a.kaputt=null;clearTimeout(u);stand='';ok()}};a.kaputt=e=>{a.fertig=a.kaputt=null;clearTimeout(u);x(e)};const u=setTimeout(()=>a.kaputt?.(Error('Die Handerkennung lädt zu lange')),9e4);a.postMessage({art:'laden',wo:wo(),was,lager:!huelle})})}
 function arbeiterWeg(){A?.terminate();A=null;stand=''}
 const mess={bilder:0,ms:0,hz:0,ab:0};
 function nimm(m){const c=C;if(!c)return;c.wartet=false;c.ms=c.ms?c.ms*.8+m.ms*.2:m.ms;mess.bilder++;mess.ms=c.ms;const n=performance.now();if(mess.ab){const hz=1e3/(n-mess.ab);mess.hz+=(hz-mess.hz)*.1}mess.ab=n;if(c.will.hand){wirke(G.nimm(m.haende,m.zeit,c.seite));zeichneHand(m.haende)}if(c.will.koerper)AN.koerper?.(m.koerper,m.zeit,c.seite,c.linien);if(c.kopfDran){if(c.will.kopf)AN.kopf?.(m.kopf,m.zeit,c.seite);if(c.will.blick)blickNimm(m.kopf);if(c.will.schau)schauNimm(m.kopf,m.zeit)}}
 const FINGER=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[0,17]];
 function zeichneHand(L){const c=C?.linien;if(!c)return;const x=c.getContext('2d'),w=c.width,b=c.height;x.clearRect(0,0,w,b);x.lineWidth=2.4;x.lineCap=x.lineJoin='round';x.strokeStyle='rgba(140,212,255,.95)';for(const f of L)for(const l of FINGER){x.beginPath();l.forEach((i,k)=>x[k?'lineTo':'moveTo'](f.p[i*3]*w,f.p[i*3+1]*b));x.stroke()}}
 /* höchstens fünfzehn Bilder je Sekunde, nie zwei zugleich, weniger, wenn der Schwarm ins Stocken gerät */
 function schleife(c){if(C!==c)return;const n=performance.now(),dran=Math.max(66,(c.ms||0)*1.25,K.mess?.takt>45?125:0);if(!c.wartet&&c.bereit&&n-c.vor>=dran-4&&c.video.videoWidth&&c.video.currentTime!==c.bildZeit){c.vor=n;c.bildZeit=c.video.currentTime;c.wartet=true;c.zahl++;c.seite=c.video.videoWidth/c.video.videoHeight;const kopf=!!(c.will.blick||c.will.schau||c.will.kopf)&&(!c.will.hand||c.zahl%2===0);c.kopfDran=kopf;const b=384;createImageBitmap(c.video,{resizeWidth:b,resizeHeight:Math.round(b/c.seite),resizeQuality:'low'}).then(bild=>{if(C!==c||!A){bild.close();return}A.postMessage({art:'bild',bild,zeit:n,hand:!!c.will.hand,kopf,koerper:!!c.will.koerper},[bild])},()=>c.wartet=false)}c.uhr=setTimeout(()=>schleife(c),16)}
 const ohneK=e=>/NotFound|Overconstrained/.test(e?.name)?'Hier ist keine Kamera angeschlossen.':/NotReadable/.test(e?.name)?'Die Kamera benutzt gerade ein anderes Programm.':'Die Kamera ist für mich nicht freigegeben.';
 const STATT='Mit Maus und Fingern geht dasselbe: ziehen dreht, zwei Finger oder das Rad vergrößern.';
 let auftrag=0;
 /* an({hand:1}|{blick:1}|{schau:1}): schaltet dazu, was gewünscht ist. Ein Satz kommt zurück. */
 async function an(will,geklickt){if(!kamera())return huelle?`Die Kamera ist in dieser App noch nicht für mich eingerichtet. ${STATT}`:`Eine Kamera erreiche ich hier nicht. ${STATT}`;if(!rechnet())return`Die Handerkennung liegt hier nicht bereit. ${STATT}`;
  const dran=++auftrag;let c=C;if(!c){FOTOS.zu?.();if(huelle)await huelle.tu('kamera').catch(()=>{});let strom;try{strom=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:640},height:{ideal:480},frameRate:{ideal:15,max:30}}})}catch(e){if(/NotAllowed|Security/.test(e?.name)&&!geklickt)tat({text:'Kamera einschalten',zeichen:'kamera',klick:()=>{tat();an(will,1).then(t=>antworte(t))}});return`${ohneK(e)} ${STATT}`}
   if(dran!==auftrag){strom.getTracks().forEach(t=>t.stop());return''}
   const video=el('video',{'aria-hidden':'true'});video.muted=true;video.playsInline=true;video.autoplay=true;video.srcObject=strom;const linien=el('canvas',{width:192,height:144}),e=el('button',{type:'button',id:'hkam','aria-label':'Kamera ist an. Ausschalten'},video,linien,el('b',{},icon('kamera')),el('em',{},icon('weg2')));e.addEventListener('click',()=>{zu();toast('Kamera aus')});
   c=C={strom,video,linien,e,will:{},wartet:false,bereit:false,vor:0,zahl:0,ms:0,seite:4/3};G=gesten();strom.getVideoTracks()[0]?.addEventListener('ended',()=>C===c&&zu());$('app').append(e);platz();insel();await video.play().catch(()=>{})}
  if(C!==c)return'';const vor={...c.will};Object.assign(c.will,will);insel();const was=[...(c.will.hand?['hand']:[]),...(c.will.blick||c.will.schau||c.will.kopf?['kopf']:[]),...(c.will.koerper?['koerper']:[])];
  try{await laden(was)}catch(e){if(C===c){c.will=vor;if(!Object.values(vor).some(Boolean))zu()}notiere('Handerkennung','Kamera','ging nicht: '+e.message);return`${e.message}. ${STATT}`}
  if(C!==c)return'';if(!c.bereit){c.bereit=true;schleife(c);notiere('Kamera für Hände','Kamera','an')}if(c.will.schau&&B.schau==null){B.schau='auf';schau.wach=true;schau.leer=0;schau.gruss=Date.now()}insel();return'ok'}
 function aus(was){if(!C)return false;delete C.will[was];if(was==='hand'){zeigerAus();stauche(false);zeichneHand([])}if(was==='schau')delete B.schau;if(was==='blick')K.zeiger=[0,0];if(!C.will.hand&&!C.will.schau&&!C.will.koerper&&!C.will.kopf&&(was!=='blick'||!C.will.blick))zu();insel();return true}
 function zu(){auftrag++;const c=C;if(!c)return false;C=null;clearTimeout(c.uhr);c.strom.getTracks().forEach(t=>t.stop());c.video.srcObject=null;c.e.remove();zeigerAus();gestaucht=false;delete B.schau;if(c.will.blick)K.zeiger=[0,0];/* der Arbeiter hält sonst zwanzig Megabyte fest */setTimeout(()=>{if(!C)arbeiterWeg()},45e3);notiere('Kamera für Hände','Kamera','aus');insel();return true}
 addEventListener('pagehide',zu);document.addEventListener('visibilitychange',()=>{if(document.hidden)zu()});
 {const alt=FOTOS.kamera;FOTOS.kamera=(...a)=>{zu();return alt(...a)}}
 /* die Vorschau steht unten links in der Mitte, neben der linken Spalte: dort liegt sonst nichts */
 function platz(){if(!C)return;const b=$('buehne'),e=C.e,l=document.querySelector('.spalte.l')?.getBoundingClientRect(),x=l?.width&&l.right<innerWidth*.45?l.right+12:12;e.style.transform=`translate(${Math.round(x)}px,${Math.round(Math.max(60,b.offsetTop+b.offsetHeight-e.offsetHeight-8))}px)`}
 addEventListener('resize',platz);setInterval(platz,500);
 {const alt=HAKEN.laeuft;HAKEN.laeuft=()=>alt()||(C?['kamera',C.bereit?'Kamera an':`Kamera an, lädt${stand?' '+stand:''}`,'Aus',()=>{zu();toast('Kamera aus')}]:null)}

 /* ---- Sätze ---- */
 const KANN=[['Zeigefinger','Punkte weichen aus'],['Greifen und bewegen','Weltkugel und Karten drehen'],['Beide Hände auseinander','größer'],['Schnell wischen','wegwerfen'],['Faust, dann öffnen','zusammenziehen, dann Teile auseinander']],AUCH=[['Ziehen','Weltkugel und Karten drehen'],['Zwei Finger oder Rad','größer, kleiner'],['Schnell hinauswischen','wegwerfen'],['Zwei Finger eng zusammen und wieder auf','Teile auseinander'],['Lange drücken, Rechtsklick','Befehlsrad']];
 const hilfe=(mit=!!C)=>tafel({titel:mit?'Mit den Händen':'Mit Maus und Fingern',zeichen:'hand',punkte:(mit?KANN:AUCH).map(z=>z.join(': '))});
 const start1=async()=>{const blickAn=lies('blick',1),n=nr,r=await an({hand:1,...(blickAn?{blick:1}:{})});if(r!=='ok')return r;if(nr===n)hilfe(true);return reihum('haende',[`Ich sehe ${ds('Ihre','deine')} Hände. Zwei auseinander machen es größer, ein Wisch wirft es weg. Das Kamerabild bleibt auf diesem Gerät.`,`Hände erkannt, sobald ${ds('Sie','du')} sie ${ds('heben','hebst')}. Gerechnet wird nur auf diesem Gerät.`])};
 const mitW=t=>{const p=start1(),n=nr;return Promise.race([p,schlafe(900).then(()=>null)]).then(r=>{if(r!=null)return r;p.then(t=>{if(t)holoSag(t,nr===n?n:nr)});return'Ich mache die Augen auf.'})};
 const VOR='(?:(?:bitte|und|jetzt|leo|mal|mach|mache|schalte?|stelle?|aktiviere?|starte?|beginne?|ich (?:will|möchte)|lass (?:mich|uns)|kann ich)(?: (?:dich|es|das|die|den|mal|bitte|jetzt|jetzt mal))* )*',
  /* Wer die Hände oder die Kamera bedient, will kein Hologramm davon: „Schaufenstermodus“ ist keine Sache, zu der es ein Bild braucht */
  re=(s,f)=>zuerst(new RegExp(`^(?:${VOR}(?:${s}))(?: bitte)?$`,'iu'),(...a)=>{const r=f(...a);if(r!==undefined&&r!==null&&zug)zug.bedient=true;return r});{const alt=sacheZeigen;sacheZeigen=function(){return zug?.bedient?false:alt()}}
 re('(?:die )?(?:steuerung|bedienung) (?:mit|über|durch) (?:den |meinen |meine |die |der )?h(?:ä|a)nden?(?: (?:an|ein|starten|einschalten))?|(?:die )?(?:hand|gesten|hände|luft)-?steuerung(?: (?:an|ein|starten|einschalten))?|(?:dich |es |das )?(?:mit|über) (?:den |meinen |meiner |der |die )?(?:händen|hand|gesten) (?:steuern|bedienen|drehen|bewegen)|steuere? (?:dich |es )?mit (?:den |meinen )?händen|(?:die )?hände (?:an|ein|erkennen)|(?:erkenne?|sieh|verfolge?) meine hände',()=>C?.will.hand?`${ds('Ihre','Deine')} Hände sehe ich schon. ${ds('Greifen Sie','Greif')} einfach zu.`:mitW());
 re('(?:die )?(?:hand|gesten|hände|luft)-?steuerung (?:aus|ab|weg|beenden|ausschalten|stoppen|abschalten)|(?:die )?(?:steuerung|bedienung) mit (?:den )?händen (?:aus|beenden|ausschalten)|(?:die )?hände (?:aus|weg)|(?:beende|stoppe?) (?:die )?(?:hand|gesten)steuerung',()=>C?.will.hand?(zu(),'Kamera aus.'):undefined);
 re('(?:die |deine )?kamera (?:aus|zu|weg|ab|ausschalten|abschalten|ausmachen|beenden|stoppen)|(?:schließe?|beende|stoppe?) (?:die |deine )?kamera|(?:sieh|schau|guck) (?:mich )?nicht mehr (?:zu|hin|an)',()=>C?(zu(),'Kamera aus.'):undefined);
 re('(?:folge?|folg) (?:mir |meinem |meinen )?(?:mit dem )?(?:blick|kopf|augen|gesicht)|(?:den |meinen )?(?:blick|kopf)(?: verfolgen| folgen| an| ein)|(?:die )?(?:kopf|blick)-?(?:steuerung|verfolgung)(?: an| ein)?|(?:die )?perspektive (?:folgt|folge|nach|mit) (?:meinem|dem) (?:kopf|blick)',async()=>{leg('blick',1);const r=await an({blick:1});return r==='ok'?`${ds('Bewegen Sie','Beweg')} den Kopf, dann ${ds('sehen Sie','siehst du')} um die Form herum.`:r});
 re('(?:den |die |meinem |meinen )?(?:blick|kopf|kopfsteuerung|blicksteuerung|kopfverfolgung|blickverfolgung)(?: nicht)?(?: mehr)? (?:aus|weg|ab|ausschalten|verfolgen|folgen)|folge? (?:meinem|dem) (?:blick|kopf) nicht(?: mehr)?',()=>{if(!C?.will.blick)return;leg('blick',0);aus('blick');if(C&&!C.will.hand&&!C.will.schau)zu();return'Die Perspektive bleibt jetzt ruhig.'});
 re('(?:den |das |ins |in den )?schaufenster-?(?:modus|betrieb)?(?: (?:an|ein|starten|einschalten))?|wach(?:e)? auf,? (?:wenn|sobald) (?:jemand|einer|wer) (?:kommt|vorbeikommt|näher ?kommt|sich nähert|da ist)|(?:begrüße?|empfange?) (?:leute|jeden|gäste|besucher|menschen)(?:,? (?:die|der) (?:kommt|kommen|vorbeikommen|sich nähern))?',async()=>{const r=await an({schau:1});return r==='ok'?'Ich halte die Augen offen und wache auf, wenn jemand näher kommt. Das Bild bleibt hier.':r});
 re('(?:den |das )?schaufenster-?(?:modus|betrieb)? (?:aus|weg|beenden|ausschalten)',()=>C?.will.schau?(aus('schau'),'Schaufenster aus.'):undefined);
 re('(?:welche gesten (?:gibt es|kennst du|kannst du)|wie (?:steuere?|bediene?|drehe?) ich (?:dich|das|es|die form|das hologramm)(?: mit (?:den |der )?(?:händen|hand|maus|fingern))?|(?:zeige? (?:mir )?)?(?:die |alle )?gesten)',(m,t)=>{const mit=/händen|gesten/i.test(t);return hilfe(mit||!!C)?mit&&!C?`So geht es mit den Händen. ${ds('Sagen Sie','Sag')} „Steuerung mit den Händen“, dann schalte ich die Kamera ein.`:'So geht es.':undefined});
 re('(?:wirf|schmeiß|werfe|schleuder\\p{L}*) (?:es|das|ihn|sie|das ding|das hologramm)(?: jetzt| einfach)?(?: weg| fort| raus)?(?: nach (?:links|rechts|oben|unten))?(?: weg| fort| raus)?',(m,t)=>{if(!steht())return;const r=/links/i.test(t)?[-1,0]:/oben/i.test(t)?[0,-1]:/unten/i.test(t)?[0,1]:[1,-.15];return wirf(...r)?'Und weg.':undefined});
 re('(?:ziehe?|nimm|baue?) es auseinander|(?:explosions(?:ansicht|zeichnung))|in (?:seine )?(?:einzel)?teile(?: zerlegen)?|zerlege? es',()=>{if(!steht())return;haelt();return teile(true)||undefined});
 re('(?:setze?|baue?|füge?) es (?:wieder )?zusammen|wieder zusammensetzen',()=>{if(!steht()||!offenIst())return;haelt();return teile(false)||undefined});
 SAGEN.splice(-1,0,['Mit den Händen',['Steuerung mit den Händen','Folge meinem Kopf','Schaufenster an','Welche Gesten gibt es?','Kamera aus']]);
 return{gesten,haltungVon,groesse,drehe,wirf,hole,stauche,teile,an,aus,zu,steht,gestalt,mess,schau,blick,wirke,STATT,AN,hilfe,
  stelle:(ms=9e3)=>letzteStelle&&Date.now()-letzteStelle.zeit<ms?letzteStelle:null,stelleUm,spur,merkStelle,schauNimm,blickNimm,offen:offenIst,get mass(){return zielM},get kamera(){return C},get gestaucht(){return gestaucht}}})();
Object.assign(HOLO.hilf,{HAENDE});
