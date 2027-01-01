/* ================= Erlaubnisse des Systems ================= */
/* Bildschirmaufnahme und Bedienungshilfen kann nur der Nutzer einschalten. Fehlt eine, sagt L.E.O. es einmal, öffnet die richtige Seite, sieht selbst nach und macht danach mit dem Auftrag weiter, ohne dass er ihn wiederholen muss.
   RECHT.stand() → {bedienung,bildschirm}, je erlaubt | offen | abgelehnt | veraltet (Schalter steht noch für die vorige Fassung) | neustart (gilt erst nach einem Neustart)
   RECHT.warteAuf(arten) öffnet die Seiten und wartet stumm: 'erlaubt' | 'neustart' | 'aus' | 'zeit'. Für die Einrichtung.
   RECHT.hole(arten,{auftrag,weiter}) dasselbe mit Satz, und danach geht es weiter. */
const RECHT=(()=>{
 const REIHE=['bedienung','bildschirm'],ZWECK={bedienung:'Maus und Tastatur zu bedienen',bildschirm:'den Bildschirm zu sehen'},ORT={bedienung:'Bedienungshilfen',bildschirm:'Bildschirmaufnahme'},TAKT=1200,FRIST=3e5,FRISCH=6e5;
 let W=null,gesagt=0;const still=()=>{},tu=(n,a)=>kannHuelle(n)?huelle.tu(n,a):Promise.resolve(null),zweck=f=>aufzaehl(f.map(a=>ZWECK[a]));
 async function stand(){if(kannHuelle('recht.stand')){const s=await huelle.tu('recht.stand').catch(()=>null);if(s)return s}const s=await tu('steuern.stand').catch(()=>null);return{bedienung:s?.bedienung?'erlaubt':'offen',bildschirm:s?.bildschirm?'erlaubt':'offen'}}
 const fehlend=(s,arten)=>REIHE.filter(a=>arten.includes(a)&&s[a]!=='erlaubt');
 /* Erst der eigene Eintrag in der Liste, dann die Seite, auf der er steht. Einschalten kann ihn nur er. */
 async function oeffne(art,s){try{if(s==='veraltet')await tu('recht.neu',{art});if(s!=='abgelehnt')await tu('freigabe.frage',{art});await tu('freigabe.oeffne',{art})}catch(e){console.error(e)}}
 function aus(){const w=W;if(!w)return false;W=null;w.fertig('aus');return true}
 function warteAuf(arten,{sag=still}={}){aus();return new Promise(ja=>{const w=W={arten:[].concat(arten),beginn:Date.now(),jetzt:'',fertig:r=>{if(W===w)W=null;ja(r)}};
  (async()=>{while(W===w){const s=await stand();if(W!==w)return;const f=fehlend(s,w.arten);if(!f.length)return w.fertig('erlaubt');if(s[f[0]]==='neustart')return w.fertig('neustart');
    if(Date.now()-w.beginn>FRIST)return w.fertig('zeit');if(f[0]!==w.jetzt){if(w.jetzt)sag(f[0]);w.jetzt=f[0];await oeffne(f[0],s[f[0]])}await schlafe(TAKT)}})()})}
 /* Nicht hineinreden: Er soll erst ausgeredet haben, und was er inzwischen begonnen hat, geht vor. */
 const ruhig=async n=>{for(let i=0;i<600;i++){const redet=/^(?:spricht|denkt)$/.test(B.z)||dialog||einwurf||wasLaeuft();if(!redet||nr===n&&!dialog&&i>40)return;await schlafe(100)}};
 const merken=(v=null)=>leg('fortsetzen',v),vornName=async()=>(await tu('bildschirm.vorne').catch(()=>null))?.programm||'';
 /* Vor ihm liegen jetzt die Systemeinstellungen. Gemeint war das Programm davor. */
 const zurueckNach=async p=>{if(p&&!/^(?:L\.?E\.?O\.?|System.*|Einstellungen)$/i.test(p)){await tu('programm.oeffnen',{name:p}).catch(still);await schlafe(500)}};
 async function hole(arten,{auftrag='',weiter,nochmal}={}){arten=[].concat(arten);const s=await stand(),f=fehlend(s,arten);
  if(!f.length)return nochmal?`Das System lässt mich noch nicht ${arten.includes('bedienung')?'an andere Programme':'auf den Bildschirm sehen'}. ${ds('Starten Sie L.E.O. bitte einmal neu','Starte L.E.O. bitte einmal neu')}, dann gilt die Erlaubnis.`:weiter?weiter():'Das ist schon erlaubt.';
  if(WIN)return aufPC(arten,weiter);
  const n=nr,um=Date.now(),vorn=await vornName(),geheimer=!auftrag||geheimnis(auftrag),kurzes=um-gesagt<FRISCH&&s[f[0]]!=='veraltet';gesagt=um;
  /* macOS bietet beim Einschalten selbst „Beenden und neu öffnen“ an. Der Auftrag überlebt das, höchstens zehn Minuten lang. */
  if(f.includes('bildschirm')&&!geheimer)merken({satz:auftrag,zeit:um,arten,vorn});
  notiere(`Erlaubnis fehlt: ${aufzaehl(f.map(a=>ORT[a]))}`,'Freigabe','wartet auf den Nutzer','recht-'+um);
  if(s[f[0]]==='neustart'&&f.length===1)return neuStart('recht-'+um);
  setTimeout(()=>{if(nr!==n)return;warteAuf(arten,{sag:a=>antworte(`Danke. Jetzt fehlt noch der Schalter unter „${ORT[a]}“, die Seite ist offen.`)}).then(r=>danach1(r,{n,k:'recht-'+um,auftrag,weiter,vorn}))},500);
  tat({text:'Seite öffnen',zeichen:'schloss',klick:()=>tu('freigabe.oeffne',{art:W?.jetzt||f[0]}).catch(e=>toast(e.message))});
  return s[f[0]]==='veraltet'?`Meine Erlaubnis, ${zweck(f)}, galt nur für die vorige Fassung von mir. Ich habe den alten Eintrag entfernt und öffne die Systemeinstellungen bei „${ORT[f[0]]}“. ${ds('Schalten Sie L.E.O. dort noch einmal ein','Schalte L.E.O. dort noch einmal ein')}, dann mache ich von selbst weiter.`
   :kurzes?`Dafür fehlt noch der Schalter für L.E.O. unter „${ORT[f[0]]}“. Ich öffne die Seite und mache weiter, sobald er an ist.`
   :`Dafür brauche ich einmal ${ds('Ihre','deine')} Erlaubnis, ${zweck(f)}. Ich öffne die Systemeinstellungen bei „${ORT[f[0]]}“. ${ds('Schalten Sie dort L.E.O. ein','Schalte dort L.E.O. ein')}, dann mache ich von selbst weiter.`}
 async function danach1(r,o){if(r==='aus'||r==='zeit'){merken();notiere('Erlaubnis fehlt noch','Freigabe',r==='aus'?'angehalten':'liegen geblieben',o.k);return}
  if(r==='neustart'){const t=await neuStart(o.k);if(t)antworte(t);return}
  merken();notiere('Erlaubnis ist da','Freigabe','erledigt',o.k);tat();await ruhig(o.n);await zurueckNach(o.vorn);
  if(!o.weiter||!o.auftrag)return antworte(`Danke${E.anrede?', '+E.anrede:''}. Jetzt kann ich das.`);
  frage(o.auftrag,{f:()=>{satzJetzt=o.auftrag;strom?.zwischen(`Danke${E.anrede?', '+E.anrede:''}. Ich mache weiter.`);return o.weiter()}})}
 /* Höchstens einmal in zehn Minuten, damit daraus nie eine Schleife wird */
 async function neuStart(k){if(Date.now()-lies('neugestartet',0)<FRISCH||!kannHuelle('app.neustart')){merken();return`Die Erlaubnis ist da, gilt aber erst nach einem Neustart. ${ds('Beenden Sie L.E.O. bitte einmal und öffnen Sie es wieder.','Beende L.E.O. bitte einmal und öffne es wieder.')}`}
  leg('neugestartet',Date.now());notiere('Neustart, damit die Erlaubnis gilt','Freigabe','erledigt',k);setTimeout(()=>huelle.tu('app.neustart').catch(e=>{merken();toast(e.message)}),2600);return'Die Erlaubnis ist da. Damit sie gilt, starte ich mich kurz neu und mache dann weiter.'}
 async function aufPC(arten,weiter){if(!kannHuelle('steuern.erlauben'))return'Den Bildschirm darf ich hier noch nicht bedienen.';
  try{await huelle.tu('steuern.erlauben')}catch(e){return e?.code==='nicht_erlaubt'?'Gut, dann lasse ich es.':`Das ging nicht: ${e.message}`}
  const f=fehlend(await stand(),arten);return f.length?`Ohne ${ds('Ihre','deine')} Erlaubnis, ${zweck(f)}, geht das nicht.`:weiter?weiter():'Danke, jetzt kann ich das.'}
 /* mit(arten,auftrag,weiter): gleich weiter, wenn alles da ist. Auf dem PC fragt die App selbst nach. */
 async function pruef(arten,auftrag,weiter){const f=fehlend(await stand(),[].concat(arten));return f.length?hole(arten,{auftrag,weiter}):weiter()}
 const mit=(arten,auftrag,weiter)=>WIN||!kannHuelle('recht.stand')?weiter():pruef(arten,auftrag,weiter);

 /* Nach dem eigenen Neustart: den Auftrag genau so aufnehmen, wie er gesagt war. Ein Ja von vorher gilt nicht mehr, gefragt wird also neu. */
 beimStart(()=>{const f=lies('fortsetzen',null);if(!f)return;merken();if(!f.satz||Date.now()-f.zeit>FRISCH)return;
  (async()=>{for(let i=0;i<900&&(auftaktOffen()||B.z!=='ruhe'||dialog||wasLaeuft());i++)await schlafe(200);if(Date.now()-f.zeit>FRISCH*1.5||fehlend(await stand(),f.arten||[]).length)return;await schlafe(600);await zurueckNach(f.vorn);notiere('Nach dem Neustart weitergemacht','Freigabe','erledigt');frage(f.satz)})()});
 /* Bildschirm ansehen: erst die Erlaubnis, dann der Blick */
 const siehSonst=sieh;sieh=function(text,ziel={}){return!kannHuelle('bildschirm.sehen')||stufe('programme')==='nie'?siehSonst(text,ziel):mit(['bildschirm'],satzJetzt||text,()=>siehSonst(text,ziel))};
 zuerst(/^(?:(?:ach|nein|okay|ok|gut)[,\s]+)*(?:stopp?|halt|abbrechen|brich ab|vergiss (?:es|das)|lass (?:es|das|gut sein|mal)(?: (?:sein|bleiben))?|doch nicht|(?:ich )?mach(?:e)? (?:ich |das )*(?:später|nicht)|später|jetzt nicht)$/i,()=>aus()?'Gut, dann warte ich nicht länger darauf.':undefined);
 setTimeout(()=>{LEITSTAND.wege.push(()=>W?[{kopf:'Erlaubnis',text:`Schalter unter „${ORT[W.jetzt]||'Datenschutz'}“`,stand:ds('wartet auf Sie','wartet auf dich'),wie:'das Warten auf eine Erlaubnis',warte:true,halt:()=>aus()}]:[])},0);
 return{stand,hole,mit,warteAuf,aus,wartet:()=>!!W,ORT}})();
