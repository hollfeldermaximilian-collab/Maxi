/* Rufwort auf dem Gerät: „Hey Ion“ erkennen, ohne dass vorher ein Ton das Gerät verlässt. Rechnet in einem Arbeiter (rufwort/ruf-arbeiter.js und ruf.wasm, siehe quelle/rufwort).
   rufOhr.da()      geht das hier?                 rufOhr.auf()   Mikrofon auf, auf „Hey Ion“ warten; Versprechen: true oder false. Fragt nur aus einem Klick heraus, nach einer Ablehnung nur mit auf(true)
   rufOhr.zu()      Mikrofon aus und freigegeben   rufOhr.pause(an)  offen lassen, aber nichts melden (während ohnehin zugehört wird)
   rufOhr.recht()   Versprechen: granted, prompt, denied, unavailable oder leer (unbekannt), ohne zu fragen
   Ein Ruf geht an gerufen({rest:'',wert,sicher}). Danach meldet rufOhr nichts mehr, bis auf() oder pause(false) kommt.
   Der Kern schlägt nur vor. Erst wenn auch im Text „Hey Ion“ steht, darf Ion etwas zeigen oder sagen:
   rufOhr.start(r)  Spracherkennung r starten, der Ton läuft ab dem Rufwort mit; liefert, ob das ging. Wenn nicht (ältere Browser), hört r erst ab jetzt, dann gibt es keine Gegenprobe
   rufOhr.spur()    dasselbe für eigene Wege: die Tonspur ab der Pause vor „Hey Ion“, einmal nach jedem Ruf, sonst null
   rufOhr.lueckenlos()  geht das?                  rufOhr.ohneRuf(t)  „Hey Ion“ am Satzanfang entfernen, auch verhört
   rufOhr.bestaetigt(t,sicher)  steht das Rufwort im Text? Spracherkennungen kennen den Namen nicht und schreiben oft „Hey Ian“ oder „Hey und“: das zweite zählt nur nach einem sicheren Ruf
   rufOhr.zweiteStufe(an)  auch undeutliche Rufe vorschlagen (sicher:false). Nur einschalten, wenn die Spracherkennung auf dem Gerät rechnet (processLocally): sonst ginge bei jedem Fehlgriff Ton an den Anbieter des Browsers
   rufOhr.stand()   aus, startet, tippen (wartet auf die erste Berührung), bereit, nein */
const rufOhr=(()=>{
 const ORT='rufwort/';let strom=null,ctx=null,knoten=null,quelle=null,ziel=null,arb=null,modell=null,stufe=false,z='aus',grund='',pegel=0,lauf=0,letzter=0,frei=0,nr=0;
 const kann=()=>!!(navigator.mediaDevices?.getUserMedia&&self.AudioWorkletNode&&self.WebAssembly&&self.Worker);
 /* In der eigenen App hört die App selbst. Auf dem Telefon und in Safari gibt der Browser das Mikrofon nur einem zur gleichen Zeit: dort bleibt es beim Antippen. */
 /* Auf claude.ai sagt die Seite vorab, ob das Mikrofon frei ist, sonst der Browser. In den Handy-Apps und Teilen der Desktop-App ist es das nie. */
 let recht='';const lesen=async()=>{let s=null;try{s=await Promise.race([claudeDa('permissions').then(p=>p?.state?.('microphone')),new Promise(f=>setTimeout(f,3000))])}catch{}s=s?.state||s;if(typeof s!=='string')try{s=(await navigator.permissions.query({name:'microphone'})).state}catch{s=''}return recht=s||''};
 const SAFARI=/^(?!.*(?:chrom|crios|edg|firefox|android)).*safari/i.test(navigator.userAgent),da=()=>!huelle&&!MOBIL&&!SAFARI&&kann()&&z!=='nein'&&recht!=='denied'&&recht!=='unavailable';
 const setze=(n,g='')=>{z=n;grund=g};
 const laden=()=>modell||=(async()=>{const a=await fetch(ORT+'ruf.wasm');if(!a.ok)throw Error('rufwort/ruf.wasm fehlt');return a.arrayBuffer()})().catch(e=>{modell=null;throw e});
 function zu(){lauf++;frei=0;try{knoten?.port.postMessage({ende:true});quelle?.disconnect();knoten?.disconnect()}catch{}strom?.getTracks().forEach(t=>t.stop());ziel?.stream.getTracks().forEach(t=>t.stop());ctx?.close?.().catch(()=>{});arb?.terminate();strom=ctx=knoten=quelle=ziel=arb=null;pegel=0;if(z!=='nein')setze('aus')}
 async function auf(nochmal){
  if(nochmal===true){if(z==='nein')setze('aus');recht=''}if(!da())return false;if(z==='bereit'||z==='tippen'){pause(false);return true}if(z==='startet')return warte;
  setze('startet');return warte=oeffnen(++lauf,nochmal===true)}
 let warte=null;
 async function oeffnen(n,nochmal){const weg=()=>n!==lauf,klick=()=>navigator.userActivation?.isActive!==false,geste=klick();
  try{const e=await lesen();if(weg())return false;if(e==='unavailable'||e==='denied'&&!nochmal){zu();setze('nein',e==='denied'?'Mikrofon nicht erlaubt':'Mikrofon in dieser Ansicht nicht vorgesehen');return false}
   if(e==='prompt'&&!geste&&!klick()){zu();setze('aus','braucht einen Klick');return false}
   const m=laden();m.catch(()=>{});
   const s=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,autoGainControl:true,noiseSuppression:true}});if(weg()){s.getTracks().forEach(t=>t.stop());return false}strom=s;
   const g=await m;if(weg())return false;const c=ctx=new AudioContext({latencyHint:'playback'});await c.audioWorklet.addModule(ORT+'ruf-arbeiter.js');if(weg())return false;
   arb=new Worker(ORT+'ruf-arbeiter.js');const k=new MessageChannel();knoten=new AudioWorkletNode(c,'ion-ruf',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'});
   ziel=c.createMediaStreamDestination();quelle=c.createMediaStreamSource(s);quelle.connect(knoten);knoten.connect(ziel);knoten.port.postMessage({ziel:k.port1},[k.port1]);
   const fertig=new Promise((ja,nein)=>{arb.onerror=()=>{nein(Error('Arbeiter'));if(!weg()&&z!=='startet'){zu();setze('aus','Arbeiter')}};arb.onmessage=({data:d})=>{if(d.bereit)ja();else if(d.fehler)nein(Error(d.fehler));else if('pegel'in d)pegel=d.pegel;else if('ruf'in d&&!weg())ruf(d)}});
   arb.postMessage({wasm:g,rate:c.sampleRate,stufe});arb.postMessage({quelle:k.port2},[k.port2]);await fertig;if(weg())return false;
   /* Ohne Fingertipp auf der Seite lässt der Browser keinen Ton laufen: dann beim ersten Tipp */
   s.getTracks()[0].onended=()=>{if(!weg()){zu();setze('aus','Mikrofon weg')}};
   if(c.state==='suspended')await Promise.race([c.resume().catch(()=>{}),new Promise(f=>setTimeout(f,400))]);if(weg())return false;
   if(c.state==='running')setze('bereit');else{setze('tippen');const los=()=>{for(const a of['pointerdown','keydown'])removeEventListener(a,los,true);if(!weg())c.resume().then(()=>{if(!weg()&&z==='tippen')setze('bereit')}).catch(()=>{})};for(const a of['pointerdown','keydown'])addEventListener(a,los,true)}
   return true}
  catch(e){if(weg())return false;zu();const n=e?.name||'';/* abgelehnt oder nicht vorgesehen: nicht noch einmal fragen, die Browser-Erkennung übernimmt */setze('nein',/NotAllowed|Security/.test(n)?'Mikrofon nicht erlaubt':/NotFound|Overconstrained|NotReadable|NotSupported/.test(n)?'kein Mikrofon frei':String(e?.message||n));return false}}
 function ruf({ruf:wert,sicher}){letzter=performance.now();frei=1;nr++;pause(true);if(typeof gerufen==='function')gerufen({rest:'',wert,sicher,quelle:'geraet'})}
 const zweiteStufe=an=>{stufe=!!an;arb?.postMessage({stufe})};
 function pause(an){arb?.postMessage({pause:!!an});if(!an){frei=0;knoten?.port.postMessage({zu:true})}}
 /* Desktop-Chrome und Edge ab 135 nehmen eine Tonspur an. Andere überhören den Zusatz und öffnen ihr eigenes Mikrofon. */
 const spurGeht=()=>eigenes()||+(/(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent)?.[1]||0)>=135&&!MOBIL,lueckenlos=()=>spurGeht()&&z==='bereit';
 function spur(){const t=frei&&lueckenlos()?ziel?.stream.getAudioTracks()[0]:null;frei=0;if(t?.readyState!=='live')return null;knoten.port.postMessage({nach:(performance.now()-letzter)/1000});return t}
 function start(r){const t=spur();if(t)try{r.start(t);return true}catch(e){knoten?.port.postMessage({zu:true});if(e?.name==='InvalidStateError'&&!/track|audio/i.test(e.message||''))throw e}r.start();return false}
 /* So schreibt eine Spracherkennung „Hey Ion“, wenn sie den Namen nicht kennt: eng meist, weit nur zusammen mit einem sicheren Ruf */
 const ENG=/^\s*(?:hey+|hei|hej|hay|hai|high|kai|he|hi|ey|herr|geh|hallo|ok(?:ay)?)[,.!]?\s*(?:ion|i[- ]?on|iion|e+on|a[iy]on|eion|ijon|[jy]o+n|orion|e?ian|iona|jön|[jy]un|yoon|yeon|young|eond|iwan|ivan|i own)(?![\wäöüß])[,.!?:\s]*/i,WEIT=/^\s*(?:(?:hey+|hei|hej|hay|hai|he|hi|ey|herr|geh|hallo|ok(?:ay)?)[,.!]?\s*(?:ja und|i and|i und|on|an|ann|un|und|in|ein|ain|eean|eyen|i|yan|y[aei]n|ions|john|jung)|(?:hey?|hei|hay|ha|ge|ke|ki|fe)-?[ijy]?[aou]n)(?![\wäöüß])[,.!?:\s]*/i,NUR=/^\s*(?:ion|orion)(?![\wäöüß])[,.!?:\s]*/i;
 const bestaetigt=(t,sicher)=>ENG.test(t||'')||!!sicher&&WEIT.test(t||''),ohneRuf=t=>{t=String(t||'');for(const m of[ENG,WEIT,NUR])if(m.test(t))return t.replace(m,'').trim();return t.trim()};
 setTimeout(lesen);
 return{da,auf,zu,recht:lesen,pause,zweiteStufe,spur,start,lueckenlos,bestaetigt,ohneRuf,stand:()=>z,grund:()=>grund,pegel:()=>pegel,frisch:()=>!!frei&&lueckenlos(),gezaehlt:()=>nr}})();
