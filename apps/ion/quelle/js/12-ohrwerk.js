/* Eigenes Gehör: versteht Deutsch auf diesem Gerät, gerechnet in gehoer/arbeiter.js (siehe quelle/gehoer). Kein Ton verlässt den Rechner.
   Es springt ein, wo der Browser keine Spracherkennung hat oder sie nicht antwortet (Firefox, installierte App, ohne Google), und auf Wunsch immer.
   ohrwerk.Ohr verhält sich wie SpeechRecognition: start(spur), stop(), abort(), onstart, onresult, onerror, onend.
   ohrwerk.da() liegt es bereit?  bereit() geladen?  laden(fort) Versprechen: ja oder nein  mikrofon() fragt danach, nur aus einem Klick  pegel() 0 bis 1 oder null */
const ohrwerk=(()=>{
 const wo=/^https?:/.test(document.baseURI)?new URL('gehoer/',document.baseURI).href:'';let z='aus',w=null,ganz=0,warte=null,fort=null,nr=0,jetzt=null,g=null,uhr=0,laut=null,strom=null;
 const kann=()=>!huelle&&!!(wo&&navigator.mediaDevices?.getUserMedia&&self.AudioWorkletNode&&self.Worker&&self.DecompressionStream),da=()=>/^(?:da|laedt|bereit)$/.test(z);
 const suche=async()=>{if(z!=='aus'||!kann())return da();z='sucht';const r=await rufOhr.recht().catch(()=>''),i=r==='unavailable'?null:await fetch(wo+'inhalt.json',{cache:'no-cache'}).then(a=>a.ok?a.json():null).catch(()=>null);z=i?.teile?'da':'fehlt';ganz=i?.bytes||0;return da()};
 function laden(f){if(f)fort=f;if(z==='bereit')return Promise.resolve(true);if(!da())return Promise.resolve(false);return warte||=new Promise(ja=>{z='laedt';const aus=s=>{z=s;fort=null;warte=null;if(s==='bereit')rufOhr.zweiteStufe(true);else{w?.terminate();w=null;const o=jetzt;if(o)schluss(o,'network')}zeigSysteme();ja(s==='bereit')};
  try{w=new Worker(wo+'arbeiter.js',{type:'module'});w.onerror=e=>{e.preventDefault();aus('kaputt')};w.onmessage=({data:d})=>{
    if(d.art==='stand')fort?.(d.da,d.ganz);
    /* ein Blick auf den angefangenen Satz darf höchstens eine halbe Sekunde kosten, sonst bliebe er hinter dem Sprechen zurück */
    else if(d.art==='bereit')aus(d.tempo>1100?'langsam':'bereit');
    else if(d.art==='fehler')z==='bereit'?jetzt&&schluss(jetzt,'network'):aus('kaputt');
    else if(d.art==='pegel')laut=[Date.now(),d.wert];else if(d.nr===jetzt?.nr)d.art==='aus'?schluss(jetzt):text(jetzt,d)};w.postMessage({art:'laden',wo})}catch{aus('kaputt')}})}
 function text(o,d){const e=Object.assign([{transcript:d.text,confidence:d.sicher}],{isFinal:!!d.fertig}),l=o.l;if(l.length&&!l.at(-1).isFinal)l[l.length-1]=e;else if(d.text)l.push(e);else return;o.onresult?.({results:l});
  /* nach vielen Sätzen in Ruhe neu anfangen, das Mikrofon bleibt dabei offen */if(d.fertig&&l.length>40&&jetzt===o&&!hoert)schluss(o)}
 const mikrofon=async()=>{if(strom?.getAudioTracks()[0]?.readyState==='live')return strom;return strom=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})};
 function zu(){clearTimeout(uhr);w?.postMessage({art:'zu'});try{g?.k.port.postMessage({ende:true});g?.q.disconnect();g?.c.close()}catch{}g=null;laut=null;strom?.getTracks().forEach(t=>t.stop());strom=null}
 function schluss(o,fehler){if(!o.an)return;o.an=false;if(jetzt===o)jetzt=null;if(fehler){zu();o.onerror?.({error:fehler})}else{clearTimeout(uhr);uhr=setTimeout(()=>{if(!jetzt)zu()},1500)}o.onend?.()}
 async function los(o,spur){try{
   const s=spur?new MediaStream([spur]):await mikrofon(),t=s.getAudioTracks()[0];if(!o.an){if(!jetzt)zu();return}if(!await laden())throw Object.assign(Error('Gehör'),{name:'Netz'});if(!o.an)return;
   clearTimeout(uhr);if(g?.t!==t||g.c.state==='closed'){try{g?.q.disconnect();g?.c.close()}catch{}const c=new AudioContext({latencyHint:'interactive'});await c.audioWorklet.addModule(wo+'ton.js');if(!o.an)return void c.close();
    const q=c.createMediaStreamSource(s),k=new AudioWorkletNode(c,'ion-ohr',{numberOfInputs:1,numberOfOutputs:0,channelCount:1,channelCountMode:'explicit'});q.connect(k);g={c,q,k,t,s};t.onended=()=>{if(g?.t===t){const j=jetzt;zu();if(j)schluss(j)}};
    if(c.state==='suspended'){c.resume().catch(()=>{});const an=()=>{for(const a of['pointerdown','keydown'])removeEventListener(a,an,true);c.resume?.().catch(()=>{})};for(const a of['pointerdown','keydown'])addEventListener(a,an,true)}}
   const k=new MessageChannel();w.postMessage({art:'woerter',liste:woerter()});w.postMessage({art:'auf',nr:o.nr,rate:g.c.sampleRate,quelle:k.port2},[k.port2]);g.k.port.postMessage({ziel:k.port1},[k.port1]);o.onstart?.()}
  catch(e){const n=e?.name||'';schluss(o,/NotAllowed|Security/.test(n)?'not-allowed':/NotFound|NotReadable|Overconstrained/.test(n)?'audio-capture':'network')}}
 /* Namen verschreibt jede Erkennung. Diese Wörter bekommen einen kleinen Vorsprung, gemessen so, dass nichts anderes darunter leidet. */
 const FEST='WhatsApp Spotify Instagram TikTok Timer Wecker Wetter Papa Mama Oma Opa Einkaufsliste E-Mail Kalender Zahnarzt Termin Erinnerung Playlist lauter leiser Stopp Halt Warte Nein Nee falsch weiter Danke'.split(' ');
 const woerter=()=>[['Hey Ion',1.6],...FEST.map(t=>[t,1]),...kontakte.items.slice(0,300).flatMap(k=>k.name.split(/\s+/)).filter(t=>t.length>2).map(t=>[t,.8])];
 class Ohr{start(spur){if(this.an)throw new DOMException('läuft schon','InvalidStateError');if(jetzt)jetzt.abort();this.an=true;this.l=[];this.nr=++nr;jetzt=this;los(this,spur)}
  stop(){if(this.an)z==='bereit'&&g?w.postMessage({art:'fertig'}):schluss(this)}
  abort(){if(!this.an)return;this.an=false;if(jetzt===this)jetzt=null;zu();setTimeout(()=>this.onend?.())}}
 return{Ohr,da,kann,suche,laden,mikrofon,bereit:()=>z==='bereit',laedt:()=>z==='laedt',stand:()=>z,groesse:()=>Math.round(ganz/1e6),pegel:()=>laut&&Date.now()-laut[0]<400?laut[1]:null}})();
