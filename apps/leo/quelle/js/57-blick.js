/* Wohin L.E.O. sieht und wohin nie: „Schau auf den rechten Bildschirm“, „Schau auf das Excel-Fenster“, „Schau nie auf Discord“.
   Passwortprogramme, Banking und private Browserfenster deckt die App von selbst ab. Was der Nutzer sperrt, sieht L.E.O. weder an, noch bedient er es, noch merkt er es sich bei „Wo war ich?“.
   Die Sperren liegen in der App, nicht auf der Seite: blickschutz.stand, blickschutz.setze, bildschirm.sehen {schirm|fenster|programm} (ABSPRACHEN.md). */
const BLICK=(()=>{
 const da=()=>kannHuelle('blickschutz.stand'),alt=()=>huelle?'Dafür brauche ich die neue Fassung der App.':NURAPP(`${ds('Ihren','Deinen')} Bildschirm sehen`),
  WO={link:'links',recht:'rechts',mittler:'mitte',ober:'oben',unter:'unten',ander:'anderer',haupt:'haupt',erst:'1',zweit:'2',dritt:'3'},
  wo=t=>WO[Object.keys(WO).find(k=>t.toLowerCase().startsWith(k))],
  name=t=>t.replace(/^(?:(?:das|die|der|den|dem|mein\p{L}*|programm|app|fenster|von|vom|mit)\s+)+/iu,'').replace(/[-\s]+(?:app|programm)$/iu,'').trim(),
  schoen=t=>gross(name(t)),
  SCH="(?:schaue?|guck\\p{L}*|sieh|blicke?|wirf (?:mal )?einen blick)(?: dir)?(?: (?:mal|bitte|kurz|nur|doch|eben|jetzt))*",
  ART='(link\\p{L}*|recht\\p{L}*|mittler\\p{L}*|ober\\p{L}*|unter\\p{L}*|ander\\p{L}*|erst\\p{L}*|zweit\\p{L}*|dritt\\p{L}*)',
  SM='(?:bildschirm|display|monitor|screen)',UND='(?:\\s*(?:und|,)\\s*(.+))?',frag=t=>t?gross(t)+'.':'';
 const setze=async(was,an)=>{if(!da())return alt();const n=schoen(was);if(!n||/^(?:leo|l\.?e\.?o\.?|bildschirm|monitor|alles)$/i.test(n))return`Welches Programm ${ds('meinen Sie','meinst du')}?`;
  const r=await huelle.tu('blickschutz.setze',{programm:n,an});
  if(an){notiere(`Gesperrt für mich: ${n}`,'Blickschutz','erledigt');return r.neu===false?`${n} ist schon gesperrt.`:`Gut. ${r.laeuft?nurLesen(r.laeuft):n} sehe ich mir nicht mehr an, und ich bediene es auch nicht.${r.laeuft?'':' Gerade läuft allerdings kein Programm, das so heißt. Sobald eins so heißt, gilt es.'}`}
  if(r.neu===false)return`${n} ${ds('hatten Sie','hattest du')} nicht gesperrt.`;notiere(`Wieder frei für mich: ${n}`,'Blickschutz','erledigt');return`Gut. ${n} darf ich wieder sehen.`};
 const privat=async an=>{if(!da())return alt();if(an)return fragJa(`Private Browserfenster sind dann auf jedem Bild zu sehen, das ich von ${ds('Ihrem','deinem')} Bildschirm mache, und gehen mit an ${GEHIRN.bereit('openai')?'Claude oder OpenAI':'Claude'}. Wirklich?`,async()=>{await huelle.tu('blickschutz.setze',{privat:true});notiere('Private Fenster freigegeben','Blickschutz','erledigt');return'Gut. Private Fenster sehe ich ab jetzt mit an. Zurück geht es mit „Schau nie in private Fenster“.'},()=>'Gut, sie bleiben abgedeckt.');
  await huelle.tu('blickschutz.setze',{privat:false});notiere('Private Fenster abgedeckt','Blickschutz','erledigt');return'Gut. Private Fenster decke ich ab.'};
 const liste=async()=>{if(!da())return alt();const r=await huelle.tu('blickschutz.stand'),e=(r.eigene||[]).map(n=>nurLesen(String(n)));
  return`Nie zu sehen bekomme ich Passwortprogramme und Banking${r.privat?'':', dazu private Browserfenster, soweit der Browser sie so nennt'}. ${e.length?`Von ${ds('Ihnen','dir')} gesperrt ${e.length>1?'sind':'ist'} ${aufzaehl(e)}.`:`${ds('Sie','Du')} selbst ${ds('haben','hast')} nichts gesperrt.`}`};
 const F=(m,o)=>da()?sieh(frag(m),o):alt(),re=s=>new RegExp('^(?:(?:hey |ok )?leo[, ]+)?(?:bitte )?'+s+'(?: bitte)?$','iu');
 /* bestimmter Bildschirm */
 zuerst(re(`${SCH} (?:auf |an )?(?:den|meinen) ${ART} ${SM}(?: an)?${UND}`),ehrlich(m=>F(m[2],{schirm:wo(m[1])})));
 zuerst(re(`${SCH} (?:auf |an )?(?:den|meinen) haupt(?:bildschirm|monitor|display)(?: an)?${UND}`),ehrlich(m=>F(m[1],{schirm:'haupt'})));
 zuerst(re(`was (?:siehst du|ist|steht|läuft)(?: gerade| da| denn)* auf (?:dem|meinem) ${ART} ${SM}(?: zu sehen)?`),ehrlich(m=>F('',{schirm:wo(m[1])})));
 /* nur ein Fenster */
 zuerst(re(`${SCH} (?:auf |in |an )?(?:dieses|das|das vordere|das offene|mein) fenster(?: hier| an)?${UND}`),ehrlich(m=>F(m[1],{fenster:true})));
 zuerst(re(`${SCH} (?:auf |in |an )?(?:das|mein) (?:fenster (?:von|vom|mit) (?:dem |der |meinem |meiner )?([^,]{2,40}?)|([^,\\s]{2,30}(?: [^,\\s]{2,20})?)[- ]fenster)(?: an)?${UND}`),ehrlich(m=>/^(?:private|offene|vordere)s?$/i.test(m[1]||m[2])?undefined:F(m[3],{programm:name(m[1]||m[2])})));
 zuerst(re(`was (?:siehst du|ist|steht)(?: gerade| da| denn)* (?:in|im) (?:(?:dem )?fenster (?:von|vom) (?:dem |der )?(.{2,40}?)|(?:dem )?([^,\\s]{2,30}(?: [^,\\s]{2,20})?)[- ]fenster)(?: zu sehen)?`),ehrlich(m=>F('',{programm:name(m[1]||m[2])})));
 /* nie hinsehen, wieder hinsehen */
 const P='(?:in |auf )?(?:die |meine )?privaten? (?:browser)?fenster';
 zuerst(re(`(?:schaue?|guck\\p{L}*|sieh) (?:nie(?: wieder| mehr)?|nicht(?: mehr)?) ${P}|privaten? (?:browser)?fenster (?:(?:darfst|sollst) du nicht (?:mehr )?(?:sehen|ansehen|anschauen)|(?:wieder )?abdecken)|decke? (?:die )?privaten? (?:browser)?fenster (?:wieder )?ab`),ehrlich(()=>privat(false)));
 zuerst(re(`(?:du darfst (?:auch |wieder )?${P}(?: auch)? (?:sehen|ansehen|schauen|anschauen|gucken|sehen)|privaten? (?:browser)?fenster darfst du (?:auch |wieder )?(?:sehen|ansehen|anschauen))`),ehrlich(()=>privat(true)));
 zuerst(re(`(?:schaue?|guck\\p{L}*|blicke?) (?:nie(?: wieder| mehr)?|nicht mehr|niemals) (?:auf|in) (.{2,40}?)`),ehrlich(m=>setze(m[1],true)));
 zuerst(re(`sieh dir (.{2,40}?) (?:nie(?: wieder| mehr)?|nicht mehr|niemals) an`),ehrlich(m=>setze(m[1],true)));
 zuerst(re(`(.{2,40}?) (?:darfst|sollst) du (?:nie|nicht|niemals)(?: mehr)? (?:sehen|ansehen|anschauen|bedienen)`),ehrlich(m=>/^(?:das|es|mich|was|wie|warum|den bildschirm|meinen bildschirm)$/i.test(m[1])?undefined:setze(m[1],true)));
 zuerst(re(`(?:sperre?|verstecke?) (?:das programm |die app )?(.{2,40}?) (?:für dich|vor dir)`),ehrlich(m=>setze(m[1],true)));
 zuerst(re(`(?:(.{2,40}?) darfst du (?:jetzt |ab jetzt )?wieder (?:sehen|ansehen|anschauen|bedienen)|du darfst (?:jetzt )?wieder (?:auf|in) (.{2,40}?) (?:schauen|gucken|sehen)|(?:entsperre?) (.{2,40}?)(?: (?:wieder|für dich))*)`),ehrlich(m=>/^(?:das|es|alles)$/i.test(m[1]||m[2]||m[3])?undefined:setze(m[1]||m[2]||m[3],false)));
 zuerst(re('(?:(?:welche|was für) programme (?:darfst du nicht (?:sehen|ansehen)|siehst du nicht|sind (?:für dich |vor dir )gesperrt)|was (?:ist (?:für dich|vor dir) gesperrt|darfst du (?:auf dem bildschirm |bei mir )?nicht sehen|deckst du(?: auf dem bildschirm)? ab)|(?:zeige? mir )?(?:deinen |den )?blickschutz)'),ehrlich(liste));
 beimStart(()=>{if(kannHuelle('bildschirm.sehen'))SAGEN.splice(-1,0,['Hinsehen und wegsehen',['Schau auf den rechten Bildschirm','Schau auf das Excel-Fenster und fasse es zusammen','Schau nie auf Discord','Was deckst du ab?']])});
 return{setze,liste}})();
