/* Der Kalender in der PC-App. Windows gibt keinen heraus, darum liest die App ihn über die private Adresse (iCalendar) von Google, Outlook oder Apple: nur lesen.
   Die Adresse gibt der Nutzer allein in das Fenster der App ein. Hierher kommen nur Namen und Termine. */
function kalPcZeile(){const n=kalPc.length,F=kalPc.filter(k=>k.fehlt).map(k=>`„${k.name}“`),l=aufzaehl(kalPc.map(k=>k.name));
 return{id:'kalender',name:n>1?`${n} Kalender`:'Kalender',stand:n?'app':'anmelden',text:n?`${l}. Nur lesen.${F.length?` ${aufzaehl(F)} ${F.length>1?'antworten':'antwortet'} gerade nicht.`:''}`:'Google, Outlook oder Apple, über die private Adresse. Nur lesen.',...(n<8?{knopf:{text:n?'Weiteren':'Verbinden',tun:()=>frage2(n?'Noch einen Kalender verbinden':'Verbinde meinen Kalender')}}:{})}}
if(PCKAL){
 const lies1=d=>{const alt=kalPc;kalPc=(d?.kalender||[]).filter(k=>k?.name).map(k=>({name:String(k.name).slice(0,60),fehlt:!!k.fehlt}));
  /* ein Kalender, der verstummt, fällt sonst nur dadurch auf, dass Termine fehlen */
  for(const k of kalPc)if(k.fehlt&&!alt.find(a=>a.name===k.name)?.fehlt)mitteile({id:`kalpc-${iso(jetzt())}-${k.name}`,text:`Den Kalender „${k.name}“ kann ich gerade nicht lesen. Seine Termine fehlen so lange.`,quelle:'Kalender'});zeigSysteme()},
  hole=()=>kalPcDa=huelle.tu('kalender.stand').then(lies1,()=>{}),
  frisch=()=>hole().then(()=>{if(kalPc.length)return kalLaden(true);kalStand++;fremdT=[];zeigAlles()});
 hole();beimStart(()=>{kalPcDa.then(()=>kalLaden());huelle.an('kalender.neu',frisch);huelle.an('kalender.stand',lies1)});
 const verbinde=()=>({text:'Ich öffne das Fenster dafür. Füg dort die private Adresse deines Kalenders ein, wie du an sie kommst, steht dabei.',nach:async()=>{
  try{const r=await huelle.tu('kalender.verbinden');await frisch();const h=fremdIn(tagNull(),plusTage(tagNull(),7)).length;notiere(`Kalender „${r.name}“ verbunden, nur lesen`,'Kalender','erledigt');
   return`„${r.name}“ ist verbunden. ${h?`In den nächsten sieben Tagen ${h===1?'steht dort ein Termin':`stehen dort ${h} Termine`}.`:'In den nächsten sieben Tagen steht dort nichts.'}`}
  catch(e){return e?.code==='abgebrochen'?'Gut, dann bleibt es, wie es ist.':e?.message||'Das ging gerade nicht.'}}});
 const trenne=k=>fragJa(`„${k.name}“ trennen? Für später bräuchtest du die Adresse dann noch einmal.`,async()=>{await huelle.tu('kalender.trennen',{name:k.name});await frisch();notiere(`Kalender „${k.name}“ getrennt`,'Kalender','erledigt');return`„${k.name}“ ist getrennt, die Adresse gelöscht.`},'Gut, er bleibt verbunden.');
 const V='(?:bitte |leo,? |kannst du |könntest du )*',M='(?:(?:mit |an )?(?:mein\\p{L}*|den|einen|noch einen|einen? (?:weiteren|zweiten|anderen|neuen)|weitere\\p{L}*) )?',D='(?:google|gmail|outlook|microsoft|apple|icloud|privat\\p{L}*|arbeits|beruflich\\p{L}*)?[- ]?';
 zuerst(new RegExp(`^${V}(?:(?:verbinde?|kopple?|binde?|häng\\p{L}*|richte?|füge?|nimm|schließe?) (?:dich |leo )?(?:bitte )?${M}(?:noch )?${D}kalender(?: (?:an|ein|hinzu|dazu|mit dir|mit leo|bitte))*|${M}(?:noch )?${D}kalender (?:verbinden|koppeln|anbinden|hinzufügen|einrichten|anschließen))$`,'iu'),()=>verbinde());
 zuerst(new RegExp(`^${V}(?:(?:trenne?|entkopple?|entferne?) (?:bitte )?${M}(?:verbindung zu[mr]? )?(?:mein\\p{L}* )?${D}kalender(?: (.{2,60}?))?(?: wieder| ab)*|${M}${D}kalender(?: (.{2,60}?))? (?:trennen|entfernen|abmelden))$`,'iu'),(m,t,roh)=>{const n=(m[1]||m[2]||'').replace(/[„“"]/g,'').trim();if(!kalPc.length)return'Es ist kein Kalender verbunden.';
  const l=n?kalPc.filter(k=>k.name.toLowerCase().includes(n.toLowerCase())):kalPc;if(!l.length)return`Einen Kalender „${gross(n)}“ habe ich nicht. Verbunden ${kalPc.length>1?'sind':'ist'} ${aufzaehl(kalPc.map(k=>`„${k.name}“`))}.`;return l.length===1?trenne(l[0]):fragWahl('Welchen Kalender?',l.map(k=>[k.name,k]),trenne)});
 zuerst(/^(?:welche|was für|wie viele) kalender (?:sind (?:gerade )?verbunden|liest du(?: mit)?|kennst du|hast du|siehst du)$|^(?:ist|hast du) (?:mein|ein|einen|meinen) kalender (?:schon )?(?:verbunden)?$/iu,()=>kalPc.length?kalPcZeile().text.replace(' Nur lesen.',' Ändern kann ich darin nichts.'):'Noch keiner. Sag „Verbinde meinen Kalender“, dann lese ich mit.');
 beimStart(()=>SAGEN.splice(-1,0,['Kalender am PC',['Verbinde meinen Kalender','Welche Kalender liest du?','Was steht morgen an?','Trenne den Kalender']]))}
