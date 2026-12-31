/* Das Postfach in der PC-App. Sie meldet sich selbst beim Mailanbieter an (IMAP und SMTP). Adresse und Kennwort gibt der Nutzer allein in ihr Fenster ein; hierher kommt nur die Adresse.
   Gelesen, entworfen und gesendet wird über dieselben Aufrufe wie auf dem Mac, mit denselben Freigaben. */
function postPcZeile(){return{id:'mail',name:'Postfach',stand:postPc?'app':'anmelden',text:postPc?`${postPc}. Lesen, Entwürfe ablegen und nach ${ds('Ihrem','deinem')} Ja senden.`:'Gmail, GMX, WEB.DE, iCloud, T-Online und andere.',...(postPc?{}:{knopf:{text:'Verbinden',tun:()=>frage2('Verbinde mein Postfach')}})}}
if(PCPOST){
 const ist=d=>{postPcIst(d?.adresse);post={liste:[],zeit:0};zeigSysteme()};
 huelle.tu('mail.stand').then(ist,()=>{});beimStart(()=>huelle.an('mail.neu',ist));
 const verbinde=()=>({text:'Ich öffne das Fenster dafür. Trag Adresse und Kennwort bitte nur dort ein, nicht hier im Gespräch.',nach:async()=>{
  try{const r=await huelle.tu('mail.verbinden');ist(r);notiere('Postfach verbunden','E-Mail','erledigt');
   const n=(await postLesen({ungelesen:true,anzahl:30}).catch(()=>null))?.length;
   return`Das Postfach ${r.adresse} ist verbunden.${n==null?'':n?` ${n===1?'Eine ungelesene Mail wartet':n>29?'Mindestens dreißig ungelesene Mails warten':`${gross(sagZahl(n))} ungelesene Mails warten`}.`:' Ungelesen ist dort nichts.'}`}
  catch(e){return e?.code==='abgebrochen'?'Gut, dann bleibt es, wie es ist.':fragJa(`${e?.message||'Das ging gerade nicht.'} Noch einmal versuchen?`,verbinde,'Gut, dann später.')}}});
 const trenne=()=>postPc?fragJa(`Das Postfach ${postPc} trennen? Für später bräuchte ich das Kennwort dann noch einmal.`,async()=>{await huelle.tu('mail.trennen');ist();notiere('Postfach getrennt','E-Mail','erledigt');return'Getrennt, der Zugang ist gelöscht.'},'Gut, es bleibt verbunden.'):'Es ist kein Postfach verbunden.';
 const V='(?:bitte |leo,? |kannst du |könntest du )*',M='(?:(?:mit |an )?(?:mein\\p{L}*|das|den|die|ein|einen) )?',A='(?:google ?mail|gmail|gmx|web[. ]?de|icloud|t-?online|freenet|yahoo|posteo)',
  P=`(?:(?:(?:${A}|google|apple|privat\\p{L}*|beruflich\\p{L}*)[- ]?)?(?:postfach|posteingang|(?:e-?)?mails?(?:[- ]?(?:konto|adresse|account|postfach))?)|${A}(?:[- ](?:konto|adresse|account))?)`;
 zuerst(new RegExp(`^${V}(?:(?:verbinde?|kopple?|binde?|richte?|füge?|schließe?) (?:dich |leo )?(?:bitte )?${M}${P}(?: (?:an|ein|hinzu|dazu|mit dir|mit leo|bitte))*|${M}${P} (?:verbinden|koppeln|anbinden|hinzufügen|einrichten|anschließen))$`,'iu'),()=>postPc?`Das Postfach ${postPc} ist schon verbunden. Für ein anderes sag zuerst „Trenne mein Postfach“.`:verbinde());
 zuerst(new RegExp(`^${V}(?:(?:trenne?|entkopple?|entferne?|melde?) (?:bitte )?(?:mich (?:von|aus) )?(?:die verbindung zu[mr]? )?${M}${P}(?: wieder| ab)*|${M}${P} (?:trennen|entfernen|abmelden))$`,'iu'),trenne);
 zuerst(/^(?:welches (?:postfach|mail-?konto|e-?mail-?konto) (?:ist (?:gerade )?verbunden|liest du(?: mit)?|kennst du|hast du)|(?:ist|hast du) (?:mein|ein) postfach (?:schon )?(?:verbunden)?)$/iu,()=>postPc?`Verbunden ist ${postPc}.`:'Noch keines. Sag „Verbinde mein Postfach“, dann lese ich deine Mails auf Zuruf.');
 zuerst(/^(?:bitte )?(?:verbinde?|kopple?|richte?|binde?) (?:dich )?(?:bitte )?(?:mit |an )?(?:mein\p{L}* )?(?:outlook|hotmail|microsoft)(?:[- ](?:postfach|mails?|konto))?(?: (?:an|ein))?$|^(?:mein\p{L}* )?(?:outlook|hotmail)(?:[- ](?:postfach|mails?|konto))? (?:verbinden|einrichten)$/iu,()=>'Bei Outlook geht nur der Kalender: Microsoft lässt Programme nicht mehr mit Kennwort an die Mails. Gmail, GMX, WEB.DE, iCloud und die meisten anderen gehen.');
 beimStart(()=>SAGEN.splice(-1,0,['Postfach am PC',['Verbinde mein Postfach','Habe ich neue Mails?','Schreib eine Mail an …','Trenne mein Postfach']]))}
