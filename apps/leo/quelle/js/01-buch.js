/* Aktionsbuch: Was nach außen wirkt (Mail, Anruf, Server, Auftrag, Datei …), geschieht auf einen Wunsch hin genau einmal.
   Jede Aktion hat eine Kennung aus Art und Inhalt. Sie steht im Buch, bevor etwas hinausgeht, und bleibt dort eine Weile, auch über ein Neuladen hinweg. Der Inhalt selbst steht nicht darin, nur sein Abdruck, die Zeit und eine kurze Bezeichnung.
   Dieselbe Sache noch einmal macht er nur, wenn der Nutzer es ausdrücklich so sagt („noch einmal“). Ein bloßes „Ja“ genügt dafür nicht.
   Ob etwas geklappt hat, rät er nie: Es zählt, was im Protokoll steht (VERMERKT in 01-basis). Gescheitertes verschwindet aus dem Buch, Unbestätigtes heißt auch so.
   TATBUCH.vorher(art,inhalt,los,o) vor einer Rückfrage · .einmal(art,inhalt,tun,o) beim Ausführen · .war(art,inhalt) und .merk(art,inhalt,o) ohne Rückfrage · .halt(was,satz,los), wenn der Zustand selbst sagt, dass es schon läuft · .wieder(satz) · .kennung(art,inhalt) · .zeilen()
   o: {was:'Die Mail an Lena', ist:'gesendet', gruppe?, frist? in ms, nur? Protokollart}. Setzt die Aktion o.bereit, liegt alles nur zum letzten Tipp des Nutzers bereit: Dann ist nichts geschehen, und nichts steht im Buch. gruppe: Nur die letzte Aktion darin zählt (Server starten, stoppen, wieder starten). */
const TATBUCH=(()=>{const MAL=80,FRIST=9e5,offenL=new Set,erlaubt=new Map;
 const WIEDER=/(?<!\p{L})(?:noch ?ein ?mal|noch ?mals?|nochmal\p{L}*|noch eine?[nrs]?|erneut|(?:wahl)?wiederhol\p{L}*|(?:ein )?(?:zweites|drittes|weiteres) mal|doppelt|trotzdem|dennoch)(?!\p{L})/iu,NICHT=/(?<!\p{L})(?:nicht|kein\p{L}*|nie)\s+(?:(?:doch|bitte|mehr|etwa|alles|das|es)\s+)*(?:noch ?ein|noch ?mal|erneut|doppelt|wiederhol)/iu,
  wieder=(t=satzJetzt)=>WIEDER.test(t)&&!NICHT.test(t),
  ordne=v=>Array.isArray(v)?v.map(ordne):v instanceof Date?+v:v&&typeof v==='object'?Object.fromEntries(Object.keys(v).filter(k=>v[k]!=null&&v[k]!=='').sort().map(k=>[k,ordne(v[k])])):typeof v==='string'?v.replace(/\s+/g,' ').trim().toLowerCase():v,
  /* 53 Bit Abdruck, reicht für ein paar Dutzend Einträge weit aus */
  abdruck=t=>{let a=0xdeadbeef,b=0x41c6ce57;for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677)}a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);return(4294967296*(2097151&b)+(a>>>0)).toString(36)},
  kennung=(art,inhalt)=>`${art}-${abdruck(JSON.stringify(ordne(inhalt??''))??'')}`,
  L=()=>lies('buch',[]).filter(z=>z.bis>Date.now()),setzB=l=>leg('buch',l.slice(-MAL)),finde1=k=>L().find(z=>z.k===k),
  trag=(k,o,s)=>{const jetzt1=Date.now(),war=finde1(k);setzB([...L().filter(z=>z.k!==k&&!(o.gruppe&&z.g===o.gruppe)),{k,...(o.gruppe?{g:o.gruppe}:{}),was:ohneGeheimnis(String(o.was||'Das')).slice(0,90),ist:String(o.ist||'erledigt').slice(0,60),s,z:s==='laeuft'||!war?jetzt1:war.z,bis:jetzt1+(o.frist||FRIST)}])},
  streich=k=>setzB(L().filter(z=>z.k!==k)),
  her=z=>{const d=Date.now()-z.z;return d<75e3?'gerade eben':`vor ${dativ(sagDauer(Math.round(d/6e4)*6e4))}`};
 /* der Satz zur Wiederholung; danach gilt nur „noch einmal“ */
 function halt2(was,satz,los){const bleibt='Gut, es bleibt bei dem einen Mal.';notiere(was+', zweites Mal','Schutz','nicht wiederholt');
  /* ohne frage: Sonst hieße „noch einmal“ hier „sag das noch einmal“ */
  dialog={art:'ja',zeit:Date.now(),ja:()=>wieder()?los():bleibt,nein:bleibt,sonst:t=>wieder(t)?los():undefined};
  return`${satz} Ein zweites Mal nur, wenn ${ds('Sie „noch einmal“ sagen','du „noch einmal“ sagst')}.`}
 const schon=(k,z,los)=>halt2(z.was,offenL.has(k)?`${z.was}: Das läuft gerade noch.`:`${z.was} ist ${her(z)} schon ${z.ist}${z.s==='erledigt'?'':/* lief, als die Seite zuging, oder kam ohne Bestätigung zurück */', die Bestätigung steht noch aus'}.`,()=>{erlaubt.set(k,Date.now()+6e5);return los()});
 const darf=k=>{const b=erlaubt.get(k);if(b)erlaubt.delete(k);return b>Date.now()};
 function vorher(art,inhalt,los,o={}){const k=kennung(art,inhalt),z=finde1(k);if(!z)return los();if(wieder()){erlaubt.set(k,Date.now()+6e5);return los()}return schon(k,z,los)}
 function einmal(art,inhalt,tun,o={}){const k=kennung(art,inhalt),z=finde1(k);if(z&&!darf(k)&&!wieder())return schon(k,z,()=>einmal(art,inhalt,tun,o));
  let stand='',gilt=s=>/gescheitert|abgelehnt|abgebrochen|nicht gesendet/.test(s)?'':/^übergeben|nicht bestätigt|ohne Antwort/.test(s)?'offen':'erledigt';const hoer=(a,s)=>{if(s&&s!=='liegt bereit'&&(!o.nur||o.nur===a))stand=gilt(s)||'weg'};
  trag(k,o,'laeuft');offenL.add(k);VERMERKT.add(hoer);
  const zu=(e,r)=>{VERMERKT.delete(hoer);offenL.delete(k);const s=o.bereit?'':e?(e.offen||stand==='offen'?'offen':''):stand==='weg'?'':stand||(o.gelang?.(r)?'erledigt':'');s?trag(k,o,s):streich(k)},fertig=r=>{if(typeof r?.nach!=='function'){zu(null,r);return r}const f=r.nach;return{...r,nach:async(...a)=>{try{const x=await f(...a);zu(null,x);return x}catch(e){zu(e);throw e}}}};
  let r;try{r=tun()}catch(e){zu(e);throw e}return r?.then?r.then(fertig,e=>{zu(e);throw e}):fertig(r)}
 return{kennung,vorher,einmal,wieder,zeilen:L,/* was selbst einen Zustand hat (ein wartender Auftrag), fragt den statt des Buchs und sagt es hiermit */halt:halt2,/* ohne Satz und Rückfrage, für Dateien: war es eben schon? */war:(art,inhalt)=>!wieder()&&!!finde1(kennung(art,inhalt)),merk:(art,inhalt,o)=>trag(kennung(art,inhalt),o,'erledigt')}})();
