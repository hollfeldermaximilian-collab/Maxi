/* Brücke zur eigenen App auf Mac und iPhone. Im Browser ist sie null, dann gelten die Wege der Webseite.
   Verzeichnis aller Aufrufe: apps/ion/ABSPRACHEN.md */
const huelle=(()=>{const n=self.__ionHuelle;if(!n)return null;const O={},los=(name,d)=>(O[name]||[]).slice().forEach(f=>{try{f(d)}catch(e){console.error(e)}});self.__ionEreignis=los;
 return{art:n.art,kann:new Set(n.kann||[]),tu:async(name,args={})=>{try{return await n.tu(name,args)}catch(q){const[,code,text]=String(q?.message||q).match(/^(\w+)\|([\s\S]*)$/)||[,'fehler',String(q?.message||q)];const e=Error(text);e.code=code;throw e}},an:(name,f)=>{(O[name]??=[]).push(f);return()=>O[name]=O[name].filter(g=>g!==f)}}})();
const kannHuelle=n=>!!huelle?.kann.has(n);

/* In der eigenen App ersetzt dieser Teil self.claude, mit denselben Formen wie auf claude.ai. Der Netzverkehr läuft nativ, hier liegt nur
   die Schleife um Antwort und Werkzeuge. Schlüssel kommen nie in die Seite. Die Aufrufe dazu stehen in apps/ion/nativ/README.md.
   einrichtung() öffnet die Einrichtung, einrichtung('verstand') nur einen Schritt davon. */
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
  const lauf='l'+Date.now().toString(36)+(++zaehler);let m={inhalt:[],stop:''},dort=false;
  const weg=()=>{laeufe.delete(lauf);signal?.removeEventListener('abort',halt)},halt=()=>{weg();tu('verstand.halt',{lauf}).catch(still);nein(ABBRUCH())};
  signal?.addEventListener('abort',halt,{once:true});
  laeufe.set(lauf,{zeig:h.zeig,ende:f=>{weg();f?nein(f):ja({...m,dort})},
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
  tu('verstand.senden',{lauf,anfrage}).then(r=>{dort=dort||r?.schleife==='dort'},f=>{weg();nein(f.code==='nicht_da'?fehler('',f.message):f)})});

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
 const holeStand=async()=>stand=await tu('verstand.stand').catch(()=>({art:'',name:'',bereit:false,hinweis:''}));
 huelle.verstand=()=>stand;
 const schlicht=()=>stand.art==='geraet';

 async function denker(eingabe,o={}){
  const N=typeof eingabe==='string'?[{role:'user',content:eingabe}]:eingabe.map(n=>({...n})),regel=o.system||(N.length>1&&N[0].role==='user'&&N[1].role==='user'&&typeof N[0].content==='string'?N.shift().content:''),einzeln=!regel;
  const W=schlicht()?[]:o.tools||(einzeln?[]:alleWerkzeuge()),[stabil,wechselnd]=regel?teilen(regel.replaceAll('im_netz_suchen','der Websuche')):['',''];
  if(o.images?.length){const l=N.at(-1);l.content=[...await Promise.all([...o.images].slice(0,4).map(bildTeil)),{type:'text',text:String(l.content)}]}
  const A={stabil,wechselnd,messages:N,tools:formen(W),websuche:!schlicht()&&(!einzeln||!!o.webSearch),einzeln,effort:o.effort||'low'},h=sammler(o,W);let stop='',pausen=0;
  try{for(let runde=0;;runde++){const r=await einmal(A,h,o.signal);h.zeig();stop=r.stop;if(r.dort)break;if(r.container)A.container=r.container;
    if(stop==='pause_turn'&&pausen++<5){const l=A.messages.at(-1),c=zurueck(r.inhalt);A.messages=l.role==='assistant'?[...A.messages.slice(0,-1),{role:'assistant',content:[...l.content,...c]}]:[...A.messages,{role:'assistant',content:c}];continue}
    const rufe=r.inhalt.filter(b=>b?.type==='tool_use');if(stop!=='tool_use'||!rufe.length||runde>11)break;
    /* nacheinander, denn zwei Werkzeuge können dieselbe Rückfrage stellen */
    const E=[];for(const b of rufe){const w=await h.werkzeug(b.name,b.input,b.kaputt);if(o.signal?.aborted)throw ABBRUCH();E.push({type:'tool_result',tool_use_id:b.id,content:w.inhalt,...(w.fehler?{is_error:true}:{})})}
    A.messages=[...A.messages,{role:'assistant',content:zurueck(r.inhalt)},{role:'user',content:E}]}}
  catch(e){
   /* Ist schon etwas getan, darf niemand von vorn anfangen: Dann endet die Antwort mit dem, was war. */
   if(e.code==='cancelled'||!h.benutzt)throw Object.assign(e,{text:h.ganz});
   h.luecke();h.text(e.code==='rate_limited'?'Danach war das Kontingent erschöpft.':'Danach riss die Verbindung ab. Erledigt ist nur, was ich schon gemeldet habe.');h.zeig()}
  const text=h.ganz.trim();if(stop==='refusal')throw Object.assign(fehler('refused','Dabei kann ich nicht behilflich sein.'),{text});if(!text&&!h.benutzt)throw fehler('empty_completion','Es kam keine Antwort.');
  return{text,truncated:/^(?:max_tokens|model_context_window_exceeded)$/.test(stop),sources:h.quellen()}}
 denker.limits=async()=>schlicht()?{}:{tools:{maxCount:64},webSearch:{maxSearches:5},images:{maxCount:4,mediaTypes:['image/jpeg','image/png','image/webp','image/gif',...(mac?['image/heic']:[])]}};
 denker.json=async(e,o)=>JSON.parse((await denker(e,o)).text.replace(/^```(?:json)?\s*|\s*```$/g,''));

 /* Vorwärmen: Bis der Satz zu Ende gesprochen ist, steht die Leitung schon. */
 let warm=0;const waermen=()=>{if(!stand.bereit||Date.now()-warm<45e3)return;warm=Date.now();const r=versuch(()=>regeln());if(r)tu('verstand.vorwaermen',{stabil:teilen(r.replaceAll('im_netz_suchen','der Websuche'))[0],tools:schlicht()?[]:formen(alleWerkzeuge())}).catch(still)};
 huelle.an('ohr.ruf',waermen);huelle.an('ohr.stand',d=>d?.offen&&waermen());huelle.an('system.wach',waermen);
 /* Kommt der Verstand erst später dazu oder geht er weg, gilt das sofort. */
 huelle.an('verstand.neu',async()=>{await holeStand();const g=stand.bereit?await denker.limits():{};versuch(()=>{grenzen=g;sample=stand.bereit?denker:null;$('foto').hidden=!g.images;zeigSysteme()});warm=0;waermen()});

 /* Ablage auf dem Gerät, angesprochen wie db auf claude.ai */
 let alles=null;const hoerer={},abbild=l=>({docs:l.map(v=>({id:v.id,data:()=>v})),metadata:{fromCache:false}});
 const db={collection:pfad=>{const liste=pfad.split('/').pop();return{
  doc:id=>({id,/* Die Seite löscht mit einer Marke, die Ablage führt ihre eigene */set:daten=>daten?.weg?tu('ablage.loesche',{liste,id}):tu('ablage.setze',{liste,id,daten}),delete:()=>tu('ablage.loesche',{liste,id})}),
  onSnapshot(f,nein=still){(hoerer[liste]??=[]).push(f);(alles??=tu('ablage.alles')).then(r=>f(abbild(r.listen?.[liste]||[])),nein);return()=>{hoerer[liste]=hoerer[liste].filter(g=>g!==f)}}}}};
 huelle.an('ablage.neu',async({liste})=>{if(!hoerer[liste])return;const l=await tu('ablage.lies',{liste}).catch(()=>null);if(l)hoerer[liste].forEach(f=>f(abbild(l)))});

 const DIENSTE={sample:async()=>(await holeStand()).bereit?denker:null,db:async()=>db,user:async()=>({id:async()=>'ich'}),
  downloads:async()=>({save:async({filename,data})=>{try{return await tu('datei.sichern',{name:filename,text:typeof data==='string'?data:await data.text()})}catch(e){throw e.code==='abgebrochen'?fehler('declined',e.message):e}}}),
  permissions:async()=>({state:async()=>({state:kannHuelle('ohr.auf')?'granted':'unavailable'})})};
 self.claude={use:async n=>DIENSTE[n]?.()??null};

 /* Einrichtung: ein Schritt nach dem anderen, jede Freigabe einzeln und mit Grund. Alles lässt sich überspringen und später nachholen. */
 const STIL=`#einr{position:fixed;inset:0;z-index:95;display:grid;place-items:center;padding:24px max(20px,env(safe-area-inset-left,0px)) calc(24px + env(safe-area-inset-bottom,0px));background:radial-gradient(120% 90% at 50% 40%,color-mix(in srgb,var(--bg) 82%,transparent),var(--bg));animation:einr-an .5s both;font-size:17px;outline:0}#einr.zu{animation:einr-an .35s reverse both}@keyframes einr-an{from{opacity:0}}
#einr>div{width:min(100%,400px);padding:34px 28px 20px;border-radius:32px;text-align:center;background:var(--fenster,linear-gradient(168deg,#182743,#0c1528 46%,#080e1c));box-shadow:var(--kante,inset 0 0 0 1px var(--linie)),var(--tiefe,0 24px 60px rgba(0,0,0,.5));animation:einr-karte .5s var(--k,ease) both}@keyframes einr-karte{from{opacity:0;transform:translateY(14px) scale(.985)}}
#einr .z{width:64px;height:64px;margin:0 auto 18px;border-radius:50%;display:grid;place-items:center;color:var(--akz);background:var(--f3,var(--f2));box-shadow:var(--kante,none)}#einr .z svg.i{width:28px;height:28px}
#einr h2{margin:0 0 8px;font-size:24px;font-weight:600;letter-spacing:-.02em;text-wrap:balance}#einr p{margin:0 auto 22px;max-width:32ch;color:var(--matt);line-height:1.42;text-wrap:pretty}#einr .zahl{margin:0 0 20px;font-size:44px;font-weight:600;letter-spacing:.08em;font-variant-numeric:tabular-nums;color:var(--ink)}
#einr button{display:block;width:100%;min-height:50px;border-radius:25px;font-weight:600;transition:transform .3s var(--k,ease),opacity .3s}#einr button:active{transform:scale(.97)}#einr button+button{margin-top:10px}#einr .eins{color:#fff;background:linear-gradient(var(--blau1,#2b7bf2),var(--blau2,#1559cf))}#einr .zwei{background:var(--f3,var(--f2))}#einr .leise{min-height:44px;font-weight:400;color:var(--matt)}#einr button[disabled]{opacity:.55}
#einr label{display:flex;justify-content:space-between;align-items:center;gap:14px;margin:-6px 0 22px;padding:12px 16px;border-radius:18px;background:var(--f2);text-align:left;font-size:15px}#einr ol{display:flex;justify-content:center;gap:7px;margin:16px 0 0;padding:0;list-style:none}#einr li{width:6px;height:6px;border-radius:3px;background:var(--f3,var(--linie));transition:width .4s var(--k,ease),background .4s}#einr li.hier{width:18px;background:var(--akz)}
@media(prefers-reduced-motion:reduce){#einr,#einr>div{animation:none}}`;
 let feld=null,punkte=[0,1],laeuft=null;
 /* Zeigt eine Karte und liefert, welche Taste gedrückt wurde. Eine Taste mit Arbeit wartet, bis sie getan ist. */
 const karte=({zeichen,titel,text,mitte,tasten})=>new Promise(r=>{
  if(!feld){document.head.append(el('style',{text:STIL}));feld=el('div',{id:'einr',role:'dialog','aria-modal':'true','aria-labelledby':'einr-t',tabindex:'-1'});
   /* Tasten bleiben hier: Eingabe nimmt die erste, Escape die letzte */
   feld.addEventListener('keydown',e=>{e.stopPropagation();const k=feld.querySelectorAll('button');if(e.key==='Enter'&&e.target===feld)k[0].click();else if(e.key==='Escape')k[k.length-1].click()});document.body.append(feld)}
  const K=tasten.map(([t,wert,tun],i)=>{const b=el('button',{type:'button',class:i&&i===tasten.length-1?'leise':i?'zwei':'eins',text:t});b.addEventListener('click',async()=>{if(!tun)return r(wert);K.forEach(k=>k.disabled=true);b.textContent='Einen Moment …';try{r(await tun()??wert)}catch(e){b.textContent=t;K.forEach(k=>k.disabled=false);p.textContent=e.message}});return b});
  const p=el('p',{text,'aria-live':'polite'});feld.replaceChildren(el('div',{},el('div',{class:'z'},icon(zeichen)),el('h2',{id:'einr-t',text:titel}),p,mitte||null,...K,punkte[1]>1?el('ol',{'aria-hidden':'true'},...Array.from({length:punkte[1]},(_,i)=>el('li',{class:i===punkte[0]?'hier':''}))):null));feld.focus({preventScroll:true})});
 const schalter=(text,an,f)=>{const e=el('input',{type:'checkbox',role:'switch',checked:an});e.addEventListener('change',()=>f(e.checked));return el('label',{},text,e)};
 const zuKarte=()=>{const f=feld;feld=null;if(!f)return;f.classList.add('zu');setTimeout(()=>f.remove(),340)};

 const FREI={mikrofon:['mikro','Zuhören','Damit Sie mit mir sprechen können. Ich reagiere nur auf „Hey Ion“. Was sonst gesagt wird, bleibt auf dem Gerät und wird sofort verworfen.'+(kannHuelle('ohr.immer')?' Auf Wunsch auch, wenn Sie gerade etwas anderes tun oder das iPhone gesperrt ist; oben leuchtet dann der orange Punkt.':'')],
  mitteilungen:['glocke','Mitteilungen','Für Wecker, Timer und Fristen, auch wenn ich gerade nicht zu sehen bin.'],
  kalender:['kalender','Kalender und Erinnerungen','Damit ich Ihre Termine kenne und auf Ihr Wort neue eintrage.'],
  kontakte:['akte','Kontakte','Damit „Ruf Mama an“ die richtige Nummer findet.'],
  gesundheit:['herz','Gesundheit','Schritte, Training, Schlaf und Ruhepuls. Ich lese nur. Was für eine Antwort nötig ist, geht dabei an Claude.'],
  bildschirm:['bild','Bildschirm','Damit ich auf Ihr Wort hinsehe. Nie von selbst, und Sie sehen es jedes Mal. macOS verlangt danach einen Neustart von mir.'],
  bedienung:['tastatur','Bedienungshilfe','Damit ich auf Ihr Wort Fenster anordne, für Sie klicke und tippe und eine WhatsApp nicht nur aufsetze, sondern auch abschicke. Von selbst rühre ich nichts an.'],
  haus:['haus','Zuhause','Damit ich auf Ihr Wort Licht, Heizung und Szenen schalte.'],
  standort:['weg','Standort','Nur für das Wetter und auf einen Kilometer gerundet. Ohne ihn nehme ich den Ort aus den Einstellungen.']};
 async function freigeben(art){const[zeichen,titel,text]=FREI[art],spaeter=['Später',false];
  const s=(await tu('freigabe.stand').catch(()=>({})))[art];if(!s||s==='erlaubt'||s==='fehlt')return s==='erlaubt';
  const r=s==='abgelehnt'?'abgelehnt':await karte({zeichen,titel,text,mitte:art==='mikrofon'&&kannHuelle('ohr.immer')?schalter('Immer zuhören',(await tu('ohr.immer').catch(()=>({an:true}))).an,an=>tu('ohr.immer',{an}).catch(still)):null,tasten:[['Erlauben','',async()=>(await tu('freigabe.frage',{art})).stand],spaeter]});
  if(r!=='abgelehnt')return r==='erlaubt';
  return await karte({zeichen,titel,text:'Das ist in den Einstellungen des Geräts abgelehnt. Dort können Sie es erlauben, dann geht es weiter.',tasten:[['Einstellungen öffnen',true,()=>tu('freigabe.oeffne',{art}).then(()=>true)],spaeter]})&&karte({zeichen,titel,text:'Sobald es erlaubt ist, bin ich so weit.',tasten:[['Weiter',true]]})}

 /* Mac und iPhone verbinden: Beide zeigen dieselbe Zahl, bestätigt wird auf beiden. */
 const folge=[];let wecke=still;huelle.an('kopplung.neu',d=>{folge.push(d);wecke();if(!laeuft&&/^(?:sucht|zahl)$/.test(d.stand))einrichten('kopplung')});
 const naechste=async()=>{while(!folge.length)await new Promise(r=>wecke=r);return folge.shift()};
 async function koppeln(){const zeichen='team',titel=mac?'iPhone verbinden':'Mit dem Mac verbinden',ab=['Abbrechen','ab'];
  if(!folge.length)try{await tu('kopplung.beginne')}catch(e){return karte({zeichen,titel,text:e.message,tasten:[['Gut',false]]})}
  for(let d={stand:'sucht'};;){let r;const weiter=naechste();
   if(d.stand==='gekoppelt'){folge.length=0;return karte({zeichen:'haken',titel:'Verbunden',text:`${d.name||'Das andere Gerät'} und dieses Gerät teilen ab jetzt Listen und Gedächtnis, verschlüsselt und nur im eigenen Netz.`,tasten:[['Weiter',true]]})}
   if(d.stand==='gescheitert')return karte({zeichen,titel,text:d.satz||'Die Verbindung kam nicht zustande.',tasten:[['Gut',false]]});
   if(d.stand==='zahl')r=karte({zeichen,titel:'Dieselbe Zahl?',text:`Zeigt ${d.name||'das andere Gerät'} genau diese Zahl? Wenn nicht, brechen Sie bitte ab.`,mitte:el('div',{class:'zahl',text:String(d.zahl).replace(/^(\d{3})/,'$1 ')}),tasten:[['Ja, dieselbe','ja'],['Nein','ab']]});
   else r=karte({zeichen,titel,text:mac?'Öffnen Sie Ion auf dem iPhone und wählen Sie dort „Mit dem Mac verbinden“. Beide Geräte müssen im selben WLAN sein.':'Wählen Sie auf dem Mac in der Menüleiste unter Ion „iPhone verbinden“. Beide Geräte müssen im selben WLAN sein.',tasten:[['Ich warte …','warte',()=>weiter.then(()=>'neu')],ab]});
   const was=await Promise.race([r,weiter.then(v=>({neu:v}))]);
   if(was==='ab'){tu('kopplung.bestaetige',{ja:false}).catch(still);folge.length=0;return false}
   if(was==='ja'){tu('kopplung.bestaetige',{ja:true}).catch(still);d=await weiter}else d=was.neu||await weiter}}

 async function denken(immer){await holeStand();if(stand.bereit&&(!immer&&stand.art!=='geraet'))return;
  const zeichen='kern',titel='Mit Claude verbinden',spaeter=['Später',''],schluessel=['API-Schlüssel eintragen','',()=>tu('verstand.einrichten',{art:'schluessel'}).then(()=>true)];
  const text=mac?stand.art==='claude-code'?'Claude Code ist auf diesem Mac schon da. Melden Sie sich einmal an, dann denke ich über Ihr eigenes Claude-Konto.':'Ich denke mit Claude. Am einfachsten geht das über Claude Code mit Ihrem eigenen Claude-Konto. Es ist auf diesem Mac noch nicht installiert.'
   :`Am besten denke ich über Ihren Mac mit, solange beide im selben WLAN sind. Unterwegs hilft ein eigener API-Schlüssel.${stand.art==='geraet'?' Bis dahin antwortet das kleinere Modell auf dem iPhone.':''}`;
  const r=await karte({zeichen,titel,text,tasten:[mac?stand.art==='claude-code'?['Anmelden','',()=>tu('verstand.einrichten',{art:'claude-code'}).then(()=>true)]:['Claude Code holen','holen']:['Mit dem Mac verbinden','mac'],schluessel,spaeter]});
  if(r==='holen'){tu('adresse.oeffnen',{url:'https://claude.com/product/claude-code'}).catch(still);await karte({zeichen,titel,text:'Installieren Sie Claude Code und melden Sie sich dort an. Danach geht es hier weiter.',tasten:[['Fertig',true]]});return denken()}
  if(r==='mac')await koppeln();await holeStand()}

 async function uebernehmen(){const zeichen='buch',titel='Daten mitnehmen',zu=['Nein, danke',''];
  const r=await karte({zeichen,titel,text:'Haben Sie mich schon im Browser benutzt? Dort unter Einstellungen, Daten, „Alle Daten sichern“. Die Datei wählen Sie hier.',tasten:[['Datei wählen','',()=>new Promise((ja,nein)=>{const e=el('input',{type:'file',accept:'.json,application/json'});e.addEventListener('cancel',()=>nein(Error('Es wurde keine Datei gewählt.')));e.addEventListener('change',async()=>{try{
    const w=JSON.parse(await e.files[0].text()),n=await tu('ablage.uebernimm',{daten:w}),S=w.einstellungen;if(S&&typeof S==='object'){for(const k in E)if(k!=='m'&&typeof S[k]===typeof E[k])E[k]=S[k];sichere();versuch(()=>einstNeu())}ja(n)}catch(q){nein(q instanceof SyntaxError?Error('Diese Datei ist keine Sicherung von mir.'):q)}});e.click()})],zu]});
  if(r)await karte({zeichen:'haken',titel:'Übernommen',text:r.eintraege===1?'Ein Eintrag ist da.':`${r.eintraege} Einträge sind da.`,tasten:[['Weiter',true]]})}

 async function kurzbefehl(){const r=await karte({zeichen:'ruf',titel:'Wirklich anrufen und schreiben',text:'iOS lässt mich das nur über einen Kurzbefehl, den Sie einmal hinzufügen. Er tut nur etwas, wenn Sie es mir sagen. Ohne ihn genügt jeweils ein Fingertipp.',tasten:[['Kurzbefehl hinzufügen',true,()=>tu('kurzbefehl.einrichten').then(()=>true)],['Später',false]]});return r}

 /* Apples Sprachpaket hört genauer. Geladen wird es nur auf dieses Ja hin. */
 async function paket(){const s=await tu('ohr.paket').catch(()=>null);if(s?.stand!=='fehlt')return;return karte({zeichen:'mikro',titel:'Genauer zuhören',text:'Ich verstehe Sie auch so. Genauer geht es mit einem Sprachpaket von Apple, das dieses Gerät einmal lädt. Wie groß es ist, nennt Apple vorher nicht. Ohne Ihr Ja lade ich nichts.',tasten:[['Ja, laden','',()=>tu('ohr.paket',{laden:true}).then(r=>r.stand==='da')],['Nicht laden',false]]})}

 /* iPhone: Über anderen Apps darf keine App von selbst erscheinen. Bild-in-Bild geht, wenn der Nutzer es will, und nur beim Verlassen. */
 async function schweben(){const s=await tu('fenster.schweben').catch(()=>null);if(!s?.moeglich)return;return karte({zeichen:'weit',titel:'Über anderen Apps',text:'„Hey Ion“ wirkt auch gesperrt und in anderen Apps, solange ich einmal geöffnet wurde und weiterlaufe. Ganz ausgeschaltet hört ein iPhone nichts. Möchten Sie mich dabei sehen? Dann schwebe ich als kleines Fenster mit, sobald Sie mich verlassen.',tasten:[['Ja, mitschweben',true,()=>tu('fenster.schweben',{an:true}).then(()=>true)],['Nein, nur hören',false,()=>tu('fenster.schweben',{an:false}).then(()=>false)]]})}

 async function willkommen(){let an=mac?await tu('anmeldung.start').then(r=>r.an,()=>null):null;
  await karte({zeichen:'kern',titel:'Ich bin Ion',text:mac?'Ihr Assistent auf diesem Mac. Auf „Hey Ion“ erscheine ich unten rechts, egal was gerade offen ist, und verschwinde danach wieder. Damit ich da bin, wenn Sie ihn anschalten, starte ich mit dem Mac. Noch ein paar kurze Fragen.':'Ihr Assistent auf diesem iPhone. Noch ein paar kurze Fragen, dann bin ich bereit.',mitte:an==null?null:schalter('Mit dem Mac starten',an,v=>tu('anmeldung.start',{an:v}).catch(still)),tasten:[['Los geht’s',true]]})}

 /* Das Lied zum Hochfahren kommt vom Nutzer. Ohne läuft alles genauso, nur still. */
 async function lied(){const s=await tu('auftakt.lied').catch(()=>null);if(!s||s.da)return;return karte({zeichen:'musik',titel:'Ihr Lied zum Hochfahren',text:'Einmal am Tag fahre ich mit Bild und Klang hoch. Das Lied dazu wählen Sie. Ich behalte davon nur den Anfang, als Kopie auf diesem Gerät. Ohne Lied geht alles genauso, nur still.',tasten:[['Auftaktlied wählen …','',()=>tu('auftakt.lied',{tun:'waehlen'}).then(r=>r.da)],['Ohne Lied',false]]})}

 /* Kurz anfangen: Was nicht jeder gleich braucht, erfrage ich, wenn es so weit ist. Wer mag, erledigt es hier. */
 const SPAETER={mitteilungen:()=>freigeben('mitteilungen'),kalender:()=>freigeben('kalender'),kontakte:()=>freigeben('kontakte'),...(mac?{}:{gesundheit:()=>freigeben('gesundheit')}),daten:uebernehmen};
 async function mehr(gleich){if(gleich!==true&&!await karte({zeichen:'haken',titel:'Das Wichtigste steht',text:'Nach Kalender, Kontakten und Mitteilungen frage ich erst, wenn Sie etwas davon brauchen. Sie können es auch jetzt erledigen.',tasten:[['Fertig',false],['Jetzt erledigen',true]]}))return;for(const s of Object.values(SPAETER))await s()}

 const SCHRITTE={mikrofon:()=>freigeben('mikrofon'),paket,verstand:()=>denken(),...(mac?{}:{schweben,kurzbefehl}),lied,mehr};
 const einrichten=nur=>laeuft??=(async()=>{try{versuch(()=>halt());
   /* Karten brauchen Platz: Der Mac startet sonst in der kleinen Form */
   if(mac)versuch(()=>typeof formSetzen==='function'?formSetzen('gross',true):tu('fenster.form',{form:'gross'}).catch(still));
   if(nur){punkte=[0,1];return await(nur==='kopplung'?koppeln():nur==='verstand'?denken(true):nur==='mehr'?mehr(true):SCHRITTE[nur]?SCHRITTE[nur]():SPAETER[nur]?SPAETER[nur]():FREI[nur]?freigeben(nur):null)}
   const S=Object.values(SCHRITTE);punkte=[0,S.length+1];await willkommen();for(const s of S){punkte[0]++;await s()}
   leg('eingerichtet',1);const hoert=(await tu('freigabe.stand').catch(()=>({}))).mikrofon==='erlaubt';versuch(()=>antworte(hoert?'Ich bin bereit. Sagen Sie „Hey Ion“, wenn Sie mich brauchen.':'Ich bin bereit. Tippen Sie mich an, wenn Sie mich brauchen.'))}
  finally{zuKarte();laeuft=null;versuch(()=>zeigAlles())}})();
 /* Erst wenn die Seite steht */
 setTimeout(()=>{versuch(()=>{ortSpeicher=mac?'dieser Mac':'dieses iPhone'});setTimeout(waermen,900);if(kannHuelle('freigabe.stand')&&!lies('eingerichtet',0))einrichten().catch(still)},400);
 return einrichten})();
