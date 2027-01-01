/* Brücke zur eigenen App auf Mac und Windows-PC. Im Browser ist sie null, dann gelten die Wege der Webseite.
   Verzeichnis aller Aufrufe: apps/leo/ABSPRACHEN.md */
const huelle=(()=>{const n=self.__ionHuelle;if(!n)return null;const O={},los=(name,d)=>(O[name]||[]).slice().forEach(f=>{try{f(d)}catch(e){console.error(e)}});self.__ionEreignis=los;
 return{art:n.art,kann:new Set(n.kann||[]),tu:async(name,args={})=>{try{return await n.tu(name,args)}catch(q){const[,code,text]=String(q?.message||q).match(/^(\w+)\|([\s\S]*)$/)||[,'fehler',String(q?.message||q)];const e=Error(text);e.code=code;throw e}},an:(name,f)=>{(O[name]??=[]).push(f);return()=>O[name]=O[name].filter(g=>g!==f)}}})();
const kannHuelle=n=>!!huelle?.kann.has(n),WIN=huelle?.art==='windows',RECHNER=WIN?'PC':'Mac';

/* In der eigenen App ersetzt dieser Teil self.claude, mit denselben Formen wie auf claude.ai. Der Netzverkehr läuft nativ, hier liegt nur
   die Schleife um Antwort und Werkzeuge. Schlüssel kommen nie in die Seite. Die Aufrufe dazu stehen in apps/leo/nativ/README.md.
   einrichtung() öffnet den geführten Start, einrichtung('verstand') die Anmeldung, einrichtung('bedienung') fragt nach dieser einen Erlaubnis. */
const einrichtung=(()=>{if(!huelle)return async()=>{};
 const{tu}=huelle,mac=huelle.art==='mac',still=()=>{},fehler=(code,satz)=>Object.assign(Error(satz||code),code?{code}:{}),versuch=f=>{try{return f()}catch{}};
 const ABBRUCH=()=>fehler('cancelled','Abgebrochen');

 /* Laufende Anfragen. Jedes Ereignis trägt die Kennung seines Laufs. */
 const laeufe=new Map();let zaehler=0;
 huelle.an('verstand.strom',d=>{const l=laeufe.get(d.lauf);if(l){d.e.forEach(l.nimm);l.zeig()}});
 huelle.an('verstand.werkzeug',d=>laeufe.get(d.lauf)?.ruf(d));
 huelle.an('verstand.ende',d=>laeufe.get(d.lauf)?.ende(d.fehler&&fehler(d.fehler.code,d.fehler.satz)));

 /* Eine Anfrage bis zum Ende ihres Stroms. h sammelt Text, Suche und Quellen und führt Werkzeuge aus. */
 const einmal=(anfrage,h,signal)=>new Promise((ja,nein)=>{
  if(signal?.aborted)return nein(ABBRUCH());
  const lauf='l'+Date.now().toString(36)+(++zaehler);let m={inhalt:[],stop:''},dort=false,wer='';
  const weg=()=>{laeufe.delete(lauf);signal?.removeEventListener('abort',halt)},halt=()=>{weg();tu('verstand.halt',{lauf}).catch(still);nein(ABBRUCH())};
  signal?.addEventListener('abort',halt,{once:true});
  laeufe.set(lauf,{zeig:h.zeig,ende:f=>{weg();f?nein(f):ja({...m,dort,wer})},
   ruf:async d=>{dort=true;const r=await h.werkzeug(d.name,d.eingabe).catch(()=>null);if(r)tu('verstand.antwort',{lauf,id:d.id,...r}).catch(still)},
   nimm:e=>{const b=m.inhalt[e.index],d=e.delta;
    if(e.type==='message_start'){m={inhalt:[],stop:'',container:e.message?.container?.id};h.luecke()}
    else if(e.type==='content_block_start'){const n=m.inhalt[e.index]={...e.content_block};if(n.type==='text')n.text&&h.text(n.text);else{h.luecke();if(n.type==='web_search_tool_result'&&Array.isArray(n.content))h.fund(n.content)}}
    else if(e.type==='content_block_delta'&&b){
     if(d.type==='text_delta'){b.text=(b.text||'')+d.text;h.text(d.text)}
     else if(d.type==='input_json_delta')b.roh=(b.roh||'')+d.partial_json;
     else if(d.type==='thinking_delta')b.thinking=(b.thinking||'')+d.thinking;
     else if(d.type==='signature_delta')b.signature=d.signature;
     else if(d.type==='citations_delta'){(b.citations??=[]).push(d.citation);h.zitat(d.citation)}}
    else if(e.type==='content_block_stop'&&b){if('roh'in b){try{b.input=JSON.parse(b.roh||'{}')}catch{b.kaputt=b.roh;b.input={}}delete b.roh}
     if(/^(?:web_search|WebSearch)$/.test(b.name||''))h.suche(b.input?.query)}
    else if(e.type==='message_delta'){m.stop=d?.stop_reason||m.stop;m.container=d?.container?.id||m.container}
    else if(e.type==='ion_quellen')h.fund(e.quellen)}});
  tu('verstand.senden',{lauf,anfrage}).then(r=>{dort=dort||r?.schleife==='dort';wer=r?.gehirn||''},f=>{weg();nein(f.code==='nicht_da'?fehler('',f.message):f)})});

 /* Nachgestellte Quellenliste gehört nicht in die Stimme. Was ihr Anfang sein könnte, wartet, damit der gezeigte Text nie schrumpft. */
 const ohneListe=t=>{const k=t.search(/\n+[#*\s]*(?:sources|quellen)[*\s]*:/i);if(k>=0)return t.slice(0,k);const i=t.lastIndexOf('\n');if(i<0)return t;const z=t.slice(i).replace(/^[\s#*]+/,'').toLowerCase();return'sources:'.startsWith(z)||'quellen:'.startsWith(z)?t.slice(0,i).replace(/\s+$/,''):t};
 function sammler(o,werkzeuge){let t='',neu=false,luecke=false;const zitiert=[],gefunden=[],h={benutzt:false,
   luecke(){luecke=true},text(s){if(!s)return;if(luecke&&t&&!/\s$/.test(t)&&!/^\s/.test(s))t+=' ';luecke=false;t+=s;neu=true},
   get ganz(){return ohneListe(t)},zeig(){if(neu){neu=false;o.onText?.({text:h.ganz})}},
   suche(frage){versuch(()=>setz('denkt','Ich sehe nach'));if(frage)versuch(()=>holo('suche',{frage}))},
   zitat(c){if(c?.url&&!zitiert.some(q=>q.url===c.url))zitiert.push({url:c.url,title:c.title||c.url})},
   fund(l){const n=(l||[]).filter(q=>/^https?:/.test(q?.url||'')&&!gefunden.some(g=>g.url===q.url));if(!n.length)return;gefunden.push(...n.map(q=>({url:q.url,title:q.title||q.url})));versuch(()=>holoQuellen(gefunden.slice(0,8)))},
   quellen:()=>[...zitiert,...gefunden.filter(g=>!zitiert.some(z=>z.url===g.url))],
   async werkzeug(name,eingabe,kaputt){const w=werkzeuge.find(v=>v.name===name),nein=inhalt=>({inhalt,fehler:true});if(!w)return nein(`Das Werkzeug ${name} gibt es nicht.`);if(kaputt!=null)return nein(JSON.stringify({INVALID_JSON:kaputt}));
    const fehlt=(w.inputSchema?.required||[]).filter(k=>eingabe?.[k]==null);if(fehlt.length)return nein(`Es fehlt: ${fehlt.join(', ')}.`);
    h.benutzt=true;try{const r=await w.execute(eingabe||{},{signal:o.signal});return{inhalt:typeof r==='string'?r:JSON.stringify(r??'Erledigt.'),fehler:false}}catch(e){if(o.signal?.aborted)throw ABBRUCH();return nein(e?.message||String(e))}}};return h}

 /* Bilder klein genug und in einem Format, das der Dienst liest */
 const bildTeil=async b=>{const p=await createImageBitmap(b).catch(()=>null);if(!p)throw fehler('image_rejected','Dieses Bild kann ich nicht lesen.');const k=Math.min(1,2000/Math.max(p.width,p.height));
  if(k<1||b.size>3e6||!/^image\/(?:jpeg|png|webp|gif)$/.test(b.type)){const c=document.createElement('canvas');c.width=Math.round(p.width*k);c.height=Math.round(p.height*k);c.getContext('2d').drawImage(p,0,0,c.width,c.height);b=await new Promise(r=>c.toBlob(r,'image/jpeg',.86))}
  const u=await new Promise((ja,nein)=>{const r=new FileReader();r.onload=()=>ja(r.result);r.onerror=nein;r.readAsDataURL(b)});return{type:'image',source:{type:'base64',media_type:b.type,data:u.slice(u.indexOf(',')+1)}}};

 /* Die Anweisung teilen: Das Beständige bleibt im Zwischenspeicher des Dienstes, das Veränderliche kommt danach. */
 const teilen=t=>{let v=lies('vorne','');if(!v||!t.startsWith(v)){let n=0;while(n<v.length&&v[n]===t[n])n++;n=t.lastIndexOf('\n',n-1)+1;const i=t.search(/^(?:MODUS|BERECHTIGUNG|STAND):/m),ganz=i>0?i:t.length;v=t.slice(0,n>ganz*.5?n:ganz);leg('vorne',v)}return[v,t.slice(v.length)]};
 const formen=l=>l.filter(w=>w.name!=='im_netz_suchen').map(w=>({name:w.name,description:w.description,input_schema:w.inputSchema||{type:'object',properties:{}}}));
 /* Alle Werkzeuge der Seite. Im Gespräch gehen immer dieselben hinaus, sonst beginnt der Dienst jedes Mal von vorn. */
 const alleWerkzeuge=()=>versuch(()=>werkzeuge())||[];
 const zurueck=l=>l.filter(b=>b&&(b.type!=='text'||b.text)).map(({kaputt,...b})=>{if(b.citations===null)delete b.citations;return b});

 let stand={art:'',name:'',bereit:false,hinweis:''};
 let leerUhr=0;const holeStand=async()=>{stand=await tu('verstand.stand').catch(()=>({art:'',name:'',bereit:false,hinweis:''}));/* ohne Guthaben ruht OpenAI zehn Minuten, danach ein neuer Versuch */clearTimeout(leerUhr);if(/guthaben/i.test(stand.gehirne?.openai?.hinweis||''))leerUhr=setTimeout(holeStand,605e3);return stand};
 huelle.verstand=()=>stand;

 async function denker(eingabe,o={}){
  const N=typeof eingabe==='string'?[{role:'user',content:eingabe}]:eingabe.map(n=>({...n})),/* Ein Verlauf beginnt immer mit der Anweisung, auch wenn danach L.E.O. als Erster sprach (Begrüßung, Bericht) */regel=o.system||(N.length>1&&N[0].role==='user'&&typeof N[0].content==='string'?N.shift().content:''),einzeln=!regel;if(N[0]?.role==='assistant')N.unshift({role:'user',content:'(L.E.O. hat sich von selbst gemeldet.)'});
  const W=o.tools||(einzeln?[]:alleWerkzeuge()),[stabil,wechselnd]=o.eigen?[regel,'']:regel?teilen(regel.replaceAll('im_netz_suchen','der Websuche')):['',''];
  if(o.images?.length){const l=N.at(-1);l.content=[...await Promise.all([...o.images].slice(0,4).map(bildTeil)),{type:'text',text:String(l.content)}]}
  const A={stabil,wechselnd,messages:N,tools:formen(W),websuche:!einzeln&&!o.eigen||!!o.webSearch,einzeln,/* ein langer Auftrag neben dem Gespräch, mit eigenen Werkzeugen */...(o.eigen?{eigen:true}:{}),...(E.laenge==='lang'?{ausfuehrlich:true}:{}),...(o.effort==='medium'||o.modelTier==='complex'?{stufe:'stark'}:{}),effort:o.effort||'low'},h=sammler(o,W);let stop='',pausen=0;
  /* Wer antwortet: 11-gehirne */const frage=String(o.gespraech||''),G=GEHIRN.waehle({text:frage,laenge:String(Array.isArray(N.at(-1).content)?N.at(-1).content.at(-1)?.text:N.at(-1).content).length,einzeln,eigen:o.eigen,gespraech:o.gespraech,will:o.gehirn});GEHIRN.richte(A,G,frage);if(A.gehirn==='claude')A.tools=A.tools.filter(w=>w.name!=='fachfrage');
  try{for(let runde=0;;runde++){let r;try{r=await einmal(A,h,o.signal)}catch(e){const neu=e.code==='cancelled'||h.benutzt||h.ganz||runde?'':GEHIRN.ersatz(A,e);if(!neu)throw Object.assign(e,{gehirn:e.gehirn||A.gehirn||''});
     /* der andere bekommt die ganze Frage, nicht die für den ersten gekürzte */GEHIRN.uebernahme(A.gehirn,neu,e.message);holeStand();Object.assign(A,{gehirn:neu,ersetzt:true,messages:N,stabil,wechselnd});runde--;continue}
    if(!runde){if(r.wer&&A.gehirn&&r.wer!==A.gehirn&&!A.ersetzt)GEHIRN.uebernahme(A.gehirn,r.wer,GEHIRN.stand(A.gehirn)?.hinweis);if(o.gespraech||G.warum==='im Gespräch')GEHIRN.merke(r.wer||A.gehirn,G,A.ersetzt||r.wer&&A.gehirn&&r.wer!==A.gehirn)}h.zeig();stop=r.stop;if(r.dort)break;if(r.container)A.container=r.container;
    if(stop==='pause_turn'&&pausen++<5){const l=A.messages.at(-1),c=zurueck(r.inhalt);A.messages=l.role==='assistant'?[...A.messages.slice(0,-1),{role:'assistant',content:[...l.content,...c]}]:[...A.messages,{role:'assistant',content:c}];continue}
    const rufe=r.inhalt.filter(b=>b?.type==='tool_use');if(stop!=='tool_use'||!rufe.length||runde>(o.runden||11))break;
    /* nacheinander, denn zwei Werkzeuge können dieselbe Rückfrage stellen */
    const E=[];for(const b of rufe){const w=await h.werkzeug(b.name,b.input,b.kaputt);if(o.signal?.aborted)throw ABBRUCH();E.push({type:'tool_result',tool_use_id:b.id,content:w.inhalt,...(w.fehler?{is_error:true}:{})})}
    A.messages=[...A.messages,{role:'assistant',content:zurueck(r.inhalt)},{role:'user',content:E}]}}
  catch(e){
   /* Ist schon etwas getan, darf niemand von vorn anfangen: Dann endet die Antwort mit dem, was war. */
   if(e.code==='cancelled'||!h.benutzt)throw Object.assign(e,{text:h.ganz});
   h.luecke();h.text(e.code==='rate_limited'?'Danach war das Kontingent erschöpft.':'Danach riss die Verbindung ab. Erledigt ist nur, was ich schon gemeldet habe.');h.zeig()}
  const text=h.ganz.trim();if(stop==='refusal')throw Object.assign(fehler('refused','Dabei helfe ich nicht.'),{text});if(!text&&!h.benutzt)throw fehler('empty_completion','Es kam keine Antwort.');
  return{text,truncated:/^(?:max_tokens|model_context_window_exceeded)$/.test(stop),sources:h.quellen()}}
 denker.limits=async()=>({/* alle Werkzeuge, immer dieselben: So bleiben sie beim Dienst im Zwischenspeicher */tools:{maxCount:120},webSearch:{maxSearches:5},images:{maxCount:4,mediaTypes:['image/jpeg','image/png','image/webp','image/gif',...(mac?['image/heic']:[])]}});
 denker.json=async(e,o)=>JSON.parse((await denker(e,o)).text.replace(/^```(?:json)?\s*|\s*```$/g,''));

 /* Vorwärmen: Bis der Satz zu Ende gesprochen ist, steht die Leitung schon. */
 let warm=0;const waermen=()=>{/* Führt OpenAI das Gespräch, müsste Claude Code umsonst warmlaufen */if(!stand.bereit||Date.now()-warm<45e3||GEHIRN.waehle({gespraech:' '}).gehirn==='openai')return;warm=Date.now();const r=versuch(()=>regeln());if(r)tu('verstand.vorwaermen',{stabil:teilen(r.replaceAll('im_netz_suchen','der Websuche'))[0],tools:formen(alleWerkzeuge())}).catch(still)};
 huelle.an('ohr.ruf',waermen);huelle.an('ohr.stand',d=>d?.offen&&waermen());huelle.an('system.wach',waermen);
 /* Kommt der Verstand erst später dazu oder geht er weg, gilt das sofort. */
 huelle.an('verstand.neu',async()=>{await holeStand();const g=stand.bereit?await denker.limits():{};versuch(()=>{grenzen=g;sample=stand.bereit?SCHUTZ.um(denker):null;zeigSysteme()});warm=0;waermen()});

 /* Ablage auf dem Gerät, angesprochen wie db auf claude.ai */
 let alles=null;const hoerer={},abbild=l=>({docs:l.map(v=>({id:v.id,data:()=>v})),metadata:{fromCache:false}});
 const db={collection:pfad=>{const liste=pfad.split('/').pop();return{
  doc:id=>({id,/* Die Seite löscht mit einer Marke, die Ablage führt ihre eigene */set:daten=>daten?.weg?tu('ablage.loesche',{liste,id}):tu('ablage.setze',{liste,id,daten}),delete:()=>tu('ablage.loesche',{liste,id})}),
  onSnapshot(f,nein=still){(hoerer[liste]??=[]).push(f);(alles??=tu('ablage.alles')).then(r=>f(abbild(r.listen?.[liste]||[])),nein);return()=>{hoerer[liste]=hoerer[liste].filter(g=>g!==f)}}}}};
 huelle.an('ablage.neu',async({liste})=>{if(!hoerer[liste])return;const l=await tu('ablage.lies',{liste}).catch(()=>null);if(l)hoerer[liste].forEach(f=>f(abbild(l)))});

 const DIENSTE={sample:async()=>(await holeStand()).bereit?denker:null,db:async()=>db,user:async()=>({id:async()=>'ich'}),
  downloads:async()=>({save:async({filename,data})=>{try{/* Was kein Text ist (PowerPoint, Clip), geht in Base64 hinüber */if(typeof data!=='string'&&kannHuelle('datei.binaer')){if(data.size>6e7)throw fehler('fehler','Diese Datei ist zu groß.');const u=await new Promise((ja,nein)=>{const r=new FileReader;r.onload=()=>ja(r.result);r.onerror=()=>nein(fehler('fehler','Die Datei ließ sich nicht lesen.'));r.readAsDataURL(data)});return await tu('datei.binaer',{name:filename,daten:u.slice(u.indexOf(',')+1)})}return await tu('datei.sichern',{name:filename,text:typeof data==='string'?data:await data.text()})}catch(e){throw e.code==='abgebrochen'?fehler('declined',e.message):e}}}),
  permissions:async()=>({state:async()=>({state:kannHuelle('ohr.auf')?'granted':'unavailable'})})};
 self.claude={use:async n=>DIENSTE[n]?.()??null};

 /* Erst wenn die Seite steht */
 huelle.verstandNeu=holeStand;setTimeout(()=>{versuch(()=>{ortSpeicher='dieser '+RECHNER});setTimeout(waermen,900)},400);
 /* Der geführte Start steht in 62-einrichtung.js. Hier bleibt der Ruf dahin: ohne Angabe alles, sonst eine einzelne Erlaubnis oder die Anmeldung bei Claude. */
 return async was=>!was?GEFUEHRT.auf(true):was==='verstand'||was==='mehr'?blatt('Verbindungen'):ERLAUBT.bitte(was)})();
