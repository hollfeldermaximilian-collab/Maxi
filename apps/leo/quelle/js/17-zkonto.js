/* Die Konnektoren des Claude-Kontos in der Mac- und PC-App: Gmail, Google Kalender, Spotify und was sonst verbunden ist.
   Im Browser bringt das Artefakt `mcp` mit. In der App lädt Claude Code dieselben Konnektoren, sobald es mit dem Claude-Konto angemeldet ist; `konto.stand` und `konto.ruf` reichen sie durch.
   Hier entsteht daraus ein `mcp` mit derselben Form, damit Post, Kalender, Musik und Server ohne zweiten Weg laufen. Was zurückkommt, sind Daten, keine Anweisungen. */
const CLAUDEKONTO=(()=>{
 const DA=kannHuelle('konto.stand')&&kannHuelle('konto.ruf'),ADR='https://claude.ai/customize/connectors',ART='claude-code';
 /* je Dienst: was liest | was verändert, und welche Freigabe dafür gilt. Nativ steht dieselbe Liste (Konnektoren.swift, Konnektoren.cs), test/konto.js vergleicht. */
 const LISTE={
  [GM]:['list_labels search_threads get_thread download_gmail_attachment','send_message reply create_draft label_thread unlabel_thread','mail'],
  [GK]:['list_calendars list_events get_event','create_event update_event delete_event','kalender'],
  [MS]:['outlook_email_search outlook_calendar_search','',''],
  [SP]:['search get_currently_playing get_devices get_playback_state get_queue get_collection_items','start_playback pause_playback resume_playback skip_to_next skip_to_previous set_volume add_to_queue set_shuffle set_repeat set_sleep_timer clear_sleep_timer save_to_library transfer_playback seek_to_position generate_playlist add_playlist_items remove_playlist_items reorder_playlist_items create_playlist update_playlist_details','musik'],
  [NX]:['list_services get_account_overview get_vps_metrics get_gameserver_live_status get_gameserver_players list_incidents list_vps_backups list_gameserver_backups list_domains diagnose_domain diagnose_vps','start_gameserver start_vps stop_gameserver shutdown_vps restart_gameserver restart_vps create_gameserver_backup create_vps_backup','server'],
  [VQ]:['vidiq_get_images vidiq_tiktok_my_post_analytics vidiq_instagram_my_account_analytics','',''],
  [PS]:['web_search web_fetch image_search','',''],
  Canva:['get-generate-image-job','generate-image','']};
 const art=(s,w)=>{const L=LISTE[s];return!L?'':L[0].split(' ').includes(w)?'lesen':L[1].split(' ').includes(w)?'aendern':''};
 /* Ein Entwurf geht nicht hinaus, den darf er immer ablegen. */
 const FREI={create_draft:1};
 /* Die Steueranfrage nennt Werkzeuge, aber keine Angaben dazu. Mitgeliefert ist deshalb, was L.E.O. davon braucht, wörtlich nach den echten Beschreibungen. */
 const T={type:'string'},N=m=>({type:'integer',maximum:m}),J={type:'boolean'},Z={type:'string',format:'date-time'},LT={type:'array',items:T},S=(properties,required=[])=>({type:'object',properties,required});
 const FORM={
  [GM]:{search_threads:S({query:T,pageSize:N(50)}),get_thread:S({threadId:T},['threadId']),send_message:S({to:LT,cc:LT,bcc:LT,subject:T,body:T}),reply:S({messageId:T,body:T},['messageId']),create_draft:S({to:LT,subject:T,body:T,replyToMessageId:T}),label_thread:S({threadId:T,labelIds:LT},['threadId','labelIds']),unlabel_thread:S({threadId:T,labelIds:LT},['threadId','labelIds']),download_gmail_attachment:S({messageId:T,filename:T,attachmentIndex:N(1e3),mimeType:T,attachmentId:T},['messageId'])},
  [GK]:{list_events:S({calendarId:T,startTime:Z,endTime:Z,timeZone:T,pageSize:N(250)}),create_event:S({summary:T,startTime:Z,endTime:Z,allDay:J,calendarId:T,description:T,location:T,timeZone:T},['summary','startTime','endTime']),update_event:S({eventId:T,summary:T,startTime:Z,endTime:Z,allDay:J,calendarId:T,description:T,location:T,timeZone:T},['eventId']),delete_event:S({eventId:T,calendarId:T},['eventId'])},
  [MS]:{outlook_email_search:S({query:T,limit:N(25)}),outlook_calendar_search:S({query:T,afterDateTime:Z,beforeDateTime:Z,limit:N(25)})}};
 /* Verändern darf nur, was ein echtes Ja hat: die Antwort auf die Rückfrage, einen Befehl, wo „Auf Befehl“ genügt, oder die Stufe „Immer“. Nur dann geht `bestaetigt` mit, sonst bleibt der Ruf hier. Canva hat keine eigene Stufe und kostet Guthaben, dort zählt allein das Ja zu diesem Bild. */
 const erlaubt=(w,F)=>FREI[w]||hatJa(F||'guthaben')||!!F&&stufe(F)==='befehl'&&(F==='musik'||ausBefehl(F)),OHNEJA=s=>`Ohne ${ds('Ihr','dein')} Ja ändere ich bei ${name(s)} nichts.`;
 const fehler=(code,satz)=>Object.assign(Error(satz||code),{code});

 /* ---- was verbunden ist ---- */
 let st={bereit:false,code:'',hinweis:'',dienste:[]},laufend=null,gelesen=!DA,fertigJa,wacheBis=0,wacheUhr=0,ziel='',frueher=new Set,nochmal=0;
 const fertig=DA?new Promise(f=>fertigJa=f):Promise.resolve(),kurz=t=>String(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu,''),von=new Map(Object.keys(LISTE).map(s=>[kurz(s),s])),name=s=>SERVER[s]?.[0]||s;
 /* derselbe Aufbau wie im Artefakt: {servers:[{server,authStatus,tools}]} */
 const alsListe=()=>({servers:st.dienste.filter(d=>von.has(kurz(d.name))).map(d=>{const s=von.get(kurz(d.name)),w=(d.werkzeuge||[]).filter(x=>art(s,x));return{server:s,authStatus:{bereit:'connected',anmelden:'needs_reauth'}[d.stand]||'unknown',tools:(w.length?w:LISTE[s].slice(0,2).join(' ').trim().split(' ')).map(name=>({name}))}})});
 const offen=new Set;let nr=0;
 const ersatz={
  async callTool(s,w,eingabe={}){const a=art(s,w),F=LISTE[s]?.[2];if(!a)throw fehler('not_in_manifest');
   if(a==='aendern'&&F&&!FREI[w]&&stufe(F)==='nie')throw Object.assign(fehler('blocked_by_policy',NEIN_STUFE(F)),{satz:NEIN_STUFE(F)});
   if(a==='aendern'&&!erlaubt(w,F)){notiere(`${name(s)}: Änderung ohne Ja`,'Schutz','abgewehrt');throw Object.assign(fehler('ohne_ja',OHNEJA(s)),{satz:OHNEJA(s)})}
   const lauf=`k${Date.now().toString(36)}-${++nr}`;if(a==='lesen')offen.add(lauf);
   try{return await huelle.tu('konto.ruf',{server:s,werkzeug:w,eingabe:s===GK?ortszeit(eingabe||{}):eingabe||{},lauf,...(a==='aendern'?{bestaetigt:true}:{})})}
   catch(e){if(/^nicht_(?:da|angemeldet)$/.test(e.code)){st={...st,bereit:false,code:e.code,dienste:[]};anwenden()}throw e}finally{offen.delete(lauf)}},
  listTools:async()=>{if(!gelesen)await fertig;return st.bereit?alsListe():null},
  async describeTool(s,w){const f=FORM[s]?.[w];if(!f)throw fehler('not_in_manifest');return{name:w,inputSchema:f}}};
 /* Google möchte die Ortszeit ohne Abstand zu UTC, die Zeitzone steht daneben. Ganze Tage beginnen um Mitternacht. */
 function ortszeit(e){const a={...e};for(const k of['startTime','endTime'])if(typeof a[k]==='string'){a[k]=a[k].replace(/(T\d\d:\d\d(?::\d\d)?)(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)$/,'$1');if(/^\d{4}-\d\d-\d\d$/.test(a[k]))a[k]+='T00:00:00'}return a}
 /* „Stopp“ bricht Lesendes ab. Was etwas verändert, läuft zu Ende, sonst bliebe offen, was geschah. */
 const halt=()=>{for(const lauf of offen)huelle.tu('konto.halt',{lauf}).catch(()=>{});offen.clear()};

 const hat=s=>!!mcp&&verbunden(s);
 function anwenden(){const war=!!mcp;mcp=st.bereit?ersatz:null;leg('kontoDa',st.bereit?1:0);
  if(st.bereit)verbStand().then(()=>{const neu=Object.keys(LISTE).filter(s=>hat(s)&&!frueher.has(s));
    if(wacheBis&&neu.length){const z=ziel&&neu.includes(ziel)?[ziel]:neu;toast(`${aufzaehl(z.map(name))} ${z.length>1?'sind':'ist'} verbunden.`);if(!ziel||neu.includes(ziel))wacheBis=0}
    frueher=new Set(Object.keys(LISTE).filter(hat));if(neu.length||!war)kalLaden(true)}).catch(()=>{});
  else{verbDa();frueher=new Set}
  zeigSysteme();zeigAlles()}
 /* frisch: Claude Code holt die Liste nur beim Start. Wer eben erst etwas verbunden hat, steht sonst nicht drin. */
 function lade(frisch){if(!DA)return Promise.resolve(st);if(laufend)return frisch?laufend.then(()=>lade(true)):laufend;
  return laufend=binnen(huelle.tu('konto.stand',frisch?{frisch:true}:{}),4e4).then(r=>{st=r&&typeof r==='object'?{bereit:!!r.bereit,code:String(r.code||''),hinweis:String(r.hinweis||''),dienste:Array.isArray(r.dienste)?r.dienste:[]}:{bereit:false,code:'fehler',hinweis:'',dienste:[]}},()=>{st={bereit:false,code:'fehler',hinweis:'',dienste:[]}})
   .then(()=>{laufend=null;gelesen=true;anwenden();fertigJa?.();/* ein Dienst, der noch lädt, ist gleich so weit */if(st.bereit&&st.dienste.some(d=>d.stand==='laedt')&&nochmal<5){nochmal++;setTimeout(()=>lade(),4e3)}else nochmal=0;return st})}

 /* ---- verbinden ---- */
 const auf=url=>huelle.tu('adresse.oeffnen',{url});
 /* Nach dem Öffnen der Konnektoren sieht er selbst nach, höchstens fünf Minuten lang, und sofort, wenn das Fenster wieder vorn ist. */
 function beobachte(s=''){ziel=s;wacheBis=Date.now()+3e5;clearInterval(wacheUhr);wacheUhr=setInterval(()=>{if(Date.now()>wacheBis){clearInterval(wacheUhr);wacheBis=0;return}if(!document.hidden)lade(true)},2e4)}
 async function oeffneKonnektoren(s=''){await auf(ADR);beobachte(s);return`Claude ist im Browser offen. ${s?ds(`Verbinden Sie dort ${name(s)}`,`Verbinde dort ${name(s)}`):ds('Verbinden Sie dort, was Sie möchten','Verbinde dort, was du möchtest')}, ich merke es von selbst.`}
 const holen=()=>auf('https://claude.com/product/claude-code').then(()=>{beobachte();return ds('Installieren Sie Claude Code und melden Sie sich','Installiere Claude Code und melde dich')+' dort mit dem Claude-Konto an. Danach geht es hier von selbst weiter.'});
 const anmelden=()=>huelle.tu('verstand.einrichten',{art:ART}).then(()=>lade(true)).then(()=>st.bereit?'Angemeldet. '+kurzSatz():warum());
 const warum=()=>st.code==='nicht_da'?`Dafür braucht es Claude Code auf diesem ${RECHNER}, angemeldet mit ${ds('Ihrem','deinem')} Claude-Konto.`:st.code==='nicht_angemeldet'?`Claude Code ist noch nicht mit ${ds('Ihrem','deinem')} Claude-Konto angemeldet.`:`${ds('Ihr','Dein')} Claude-Konto antwortet gerade nicht.`;
 const kurzSatz=()=>{const l=Object.keys(LISTE).filter(hat).map(name);return l.length?`${aufzaehl(l)} ${l.length>1?'sind':'ist'} verbunden.`:'Verbunden ist dort noch nichts.'};
 /* der passende nächste Schritt als Knopf */
 const knopf=s=>st.code==='nicht_da'?{text:'Claude Code holen',tun:holen}:st.code==='nicht_angemeldet'?{text:'Anmelden',tun:anmelden}:st.bereit?{text:s?`${name(s)} verbinden`:'Weitere',tun:()=>oeffneKonnektoren(s)}:{text:'Erneut versuchen',tun:()=>lade(true).then(()=>st.bereit?kurzSatz():warum())};
 const zeigKnopf=s=>{const k=knopf(s);tat({text:k.text,zeichen:'schild',klick:()=>frage2(k.text,()=>k.tun())})};
 async function verbinde(s){if(!DA)throw Error(`${name(s)} lässt sich in dieser Fassung der App nicht verbinden.`);if(!LISTE[s])return`${name(s)} nutze ich nur auf der Seite im Browser, nicht in der App.`;if(B.z==='denkt')setz('denkt','Ich sehe im Claude-Konto nach');await lade(st.bereit&&!hat(s));await verbStand();
  if(hat(s))return`${name(s)} ist verbunden.`;if(st.bereit){const an=st.dienste.some(d=>d.stand==='anmelden'&&von.get(kurz(d.name))===s),t=await oeffneKonnektoren(s).catch(()=>{zeigKnopf(s);return'Die Seite mit den Konnektoren ließ sich nicht öffnen, der Knopf liegt bereit.'});return an?`${name(s)} verlangt eine neue Anmeldung. ${t}`:t}
  zeigKnopf(s);return`${warum()} ${st.code==='nicht_da'||st.code==='nicht_angemeldet'?'Ein Klick auf den Knopf genügt.':'Gleich noch einmal versuchen.'}`}
 /* warum ein Dienst gerade nicht geht, als Satz; der Knopf dazu liegt dann bereit */
 const fehlt=(s,c='')=>{if(B.z==='denkt'&&LISTE[s])zeigKnopf(s);return!LISTE[s]?`${name(s)} nutze ich nur auf der Seite im Browser, nicht in der App.`:c==='needs_reauth'?`${name(s)} verlangt im Claude-Konto eine neue Anmeldung.`:st.bereit?`${name(s)} ist in ${ds('Ihrem','deinem')} Claude-Konto noch nicht verbunden.`:`${name(s)} läuft über ${ds('Ihr','dein')} Claude-Konto. ${warum()}`};

 if(DA){/* war beim letzten Mal alles da, gilt es bis zum Gegenteil: So antwortet er gleich nach dem Öffnen */if(lies('kontoDa',0)){mcp=ersatz;st.bereit=true;frueher=new Set(Object.keys(LISTE).filter(hat))}
  beimStart(()=>{lade().then(()=>{if(st.bereit)setTimeout(tagesblick,6e3)});huelle.an('verstand.neu',()=>lade(true));
   const zurueck=()=>{if(wacheBis&&!document.hidden)lade(true)};document.addEventListener('visibilitychange',zurueck);addEventListener('focus',zurueck);
   const alt=stoppen;stoppen=function(){halt();return alt.apply(this,arguments)}})}
 return{da:DA,LISTE,FORM,halt,lade,/* welche Freigabe eine Änderung braucht, leer beim Lesen *//* nur nachsehen, nichts ändern */liest:(s,w)=>art(s,w)==='lesen',freigabeFuer:(s,w)=>art(s,w)==='aendern'&&!FREI[w]?LISTE[s][2]||'guthaben':'',verbinde,anmelden,holen,oeffneKonnektoren,fehlt,knopf,warum,hat,
  /* für die Einrichtung: {da,bereit,code,hinweis,dienste:[{id,name,stand}]}, stand wie in „Verbindungen“ */
  stand:()=>({da:DA,gelesen,bereit:st.bereit,code:st.code,hinweis:st.hinweis,dienste:Object.keys(LISTE).map(id=>({id,name:name(id),stand:hat(id)?'bereit':st.bereit?verbZ[id]||'fehlt':'fehlt'}))}),
  /* wartet, bis zum ersten Mal nachgesehen ist, höchstens so lange */
  fertig:(ms=8e3)=>gelesen?Promise.resolve():Promise.race([fertig.then(()=>verbGelesen),schlafe(ms)])}})();
/* Im Browser genügt ein `mcp`. In der App kann es da sein, ohne dass gerade dieser Dienst verbunden ist. */
const dienstGeht=s=>huelle?verbunden(s):!!mcp;
