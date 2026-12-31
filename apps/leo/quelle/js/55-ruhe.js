/* Rücksicht: Läuft ein Programm im Vollbild, ein Gespräch, eine Vorführung oder ein Spiel, sagt L.E.O. von selbst nichts. Was in der Zeit kommt, steht bei den Mitteilungen und kommt danach in einem Satz.
   Wer ihn ruft, bekommt weiter eine Antwort. Wecker, Timer und gewünschte Erinnerungen klingeln und stehen da, nur gesprochen wird nicht. Nur in der Mac- und PC-App: lage.stand, Ereignis lage.neu (ABSPRACHEN.md).
   RUHE.still() · RUHE.grund() · RUHE.wartet · RUHE.lage, davon lebt auch das sparsame Hologramm */
const RUHE=(()=>{
 const da=()=>kannHuelle('lage.stand'),NACH=8e3,/* in dieser Reihenfolge zählt ein Grund: danach, weil, Name im Schalter */
  ART={gespraech:['Während deines Gesprächs','gerade ein anderes Programm das Mikrofon oder die Kamera benutzt','in Gesprächen'],termin:['Während deines Termins','gerade ein Termin läuft','in Terminen'],vorfuehrung:['Während der Vorführung','gerade eine Vorführung läuft','in Vorführungen'],spiel:['Während des Spiels','gerade ein Spiel läuft','beim Spielen'],vollbild:['Während des Vollbilds','gerade etwas im Vollbild läuft','im Vollbild']},RANG=Object.keys(ART),
  wort=n=>['','eine','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf'][n]||String(n),kuerze=(t,n)=>(t=t.replace(/\s+/g,' ').trim()).length>n?t.slice(0,n).replace(/\s+\S*$/,'')+' …':t;
 let L={},wg='',ab=0;const W=[];
 const spielt=()=>!!SPIELE.liste?.some(s=>s.laeuft),/* „Arbeit, 8 bis 16 Uhr“ ist keine Besprechung */termin=()=>belegt(jetzt(),new Date(+jetzt()+6e4)).some(b=>b.ende-b.d<=144e5),an=a=>!!a&&E.ruhe!==false&&!(E.ruheOhne||[]).includes(a);
 const grund=()=>{if(!da()||E.ruhe===false)return'';const x={gespraech:L.mikrofon||L.kamera,termin:an('termin')&&termin(),vorfuehrung:L.vorfuehrung,spiel:L.spiel||spielt(),vollbild:L.vollbild};return RANG.find(a=>x[a]&&an(a))||''};
 const still=()=>!!wg;
 /* Ein Bild lang ist oft kein Vollbild mehr, wo doch weitergespielt wird: Erst nach acht ruhigen Sekunden ist es vorbei. */
 function pruef(){const g=grund();if(g){ab=0;if(!an(wg)||RANG.indexOf(g)<RANG.indexOf(wg))wg=g;return}if(!wg)return;ab||=Date.now();if(Date.now()-ab>=(E.ruhe===false?0:NACH))ende()}
 const ohneP=t=>kuerze(String(t),110).replace(/[.\s]+$/,''),offen=()=>W.filter((w,i)=>(!w.id||mitteilungen.items.find(m=>m.id===w.id)?.neu)&&W.findIndex(v=>v.t===w.t)===i);
 const satz=(kopf,l)=>`${kopf} ${l.length>1?'kamen':'kam'}: ${l.slice(0,3).map(w=>ohneP(w.t)).join('; ')}${l.length>3?`; dazu ${l.length===4?'eine weitere Meldung':`${wort(l.length-3)} weitere Meldungen`}`:''}.`;
 function ende(){const kopf=ART[wg][0],l=offen();wg='';ab=0;W.length=0;if(!l.length)return ansagen();SEITE.hin?.('meldungen');ansage(satz(kopf,l),l.length===1?l[0].nach:null)}

 /* ---- Einhängen ---- */
 {const a=ansagen,h=TAGWERK.haelt,b=tagBeginnt;
  /* Im offenen Gespräch mit ihm darf er reden: Wer mit ihm spricht, hört ihm zu. */
  ansagen=function(){if(!still()||frei)return a();while(schlange.length){const[t,nach,wichtig]=schlange.shift();
   if(wichtig){toast(t);nach?.()}if(wichtig&&alarme.size||t.startsWith(gruss()+anrede()))continue;W.push({t,nach:wichtig?null:nach})}};
  TAGWERK.haelt=m=>{if(h(m))return true;if(!still()||m.rang===0||/^(?:Akku|Erinnerung)$/.test(m.quelle||'')||wuensche().some(r=>r.art==='vorrang'&&hatVorrang(r.wer,m.text)))return false;W.push({t:m.text,id:m.id});return true};
  tagBeginnt=function(o={}){return b({...o,leise:o?.leise||still()})}}
 {const z=HAKEN.zeilen;HAKEN.zeilen=()=>z()+(still()?`\nRÜCKSICHT: Von selbst sagst du gerade nichts, weil ${ART[wg][1]}. ${W.length?`${W.length} Meldungen warten. `:''}Der Nutzer hat dich trotzdem gerufen: Antworte kurz.`:'')}
 beimStart(()=>{if(!da())return;huelle.an('lage.neu',d=>{L=d||{};pruef()});huelle.an('spiele.laeuft',()=>setTimeout(pruef,0));huelle.tu('lage.stand').then(d=>{L=d||{};pruef()},()=>{});setInterval(pruef,2e3);
  const s=el('input',{id:'e-ruhe',type:'checkbox',role:'switch',on:{change:()=>toast(stelle(s.checked))}});$('ortsatz').before(el('div',{class:'gruppe'},el('label',{},el('span',{},'Rücksicht',el('small',{id:'t-ruhe'})),s)));zeigE();
  SAGEN.splice(-1,0,['Rücksicht',['Stör mich nicht, wenn ich spiele','Melde dich auch im Vollbild','Warum bist du so still?','Was hast du zurückgehalten?']])});

 /* ---- Schalter ---- */
 const wo=()=>aufzaehl(RANG.filter(an).map(a=>ART[a][2]));
 function zeigE(){const s=$('e-ruhe');if(!s)return;s.checked=E.ruhe!==false;$('t-ruhe').textContent=E.ruhe===false?'L.E.O. meldet sich jederzeit':`${gross(wo())} spricht L.E.O. nicht von selbst und holt es danach nach`}
 function stelle(soll,arten){if(!da())return NURAPP2('Mich von selbst zurückhalten');let o=new Set(E.ruhe===false&&soll?RANG:E.ruheOhne||[]);
  if(arten){for(const a of arten)soll?o.delete(a):o.add(a);if(soll)E.ruhe=true;if(o.size===RANG.length){o.clear();E.ruhe=false}}else{o.clear();E.ruhe=soll}
  E.ruheOhne=[...o];sichere();zeigE();pruef();notiere(`Rücksicht: ${E.ruhe===false?'aus':wo()}`,'Einstellungen','erledigt');
  return soll?`Gut. ${gross(aufzaehl((arten||RANG).map(a=>ART[a][2])))} halte ich mich zurück und sage dir danach, was kam.`:`Gut. ${arten?gross(aufzaehl(arten.map(a=>ART[a][2]))):'Auch im Vollbild und in Gesprächen'} melde ich mich ab jetzt wie sonst.`}
 const arten=t=>{const r=[];if(/besprech|gespräch|meeting|konferenz|telefonier|anruf|\bcalls?\b|mikro|kamera/i.test(t))r.push('gespraech','termin');if(/termin/i.test(t)&&!r.length)r.push('termin');if(/vorführ|präsent|vortrag|vortrage/i.test(t))r.push('vorfuehrung');if(/spiel|zock|gam(?:e|ing)/i.test(t))r.push('spiel');if(/vollbild|film|serie|video/i.test(t))r.push('vollbild');return r.length?r:null};
 const WO='(?:wenn|während|solange|bei|beim|im|in)\\b.*(?:spiel|zock|gam(?:e|ing)|vollbild|film|serie|video|besprech|gespräch|meeting|konferenz|telefonier|anruf|call|mikro|kamera|termin|vorführ|präsent|vortrag)\\S*.*',V='(?:(?:bitte|ab jetzt|künftig|leo)[,\\s]+)*';
 zuerst(new RegExp(`^${V}(?:halte? dich (?:von selbst |automatisch |bitte |immer )*zurück|(?:sei|bleib) (?:bitte |immer )*(?:still|ruhig|leise)|störe? mich (?:bitte )*nicht|(?:rede?|sprich|quatsch) (?:mir )?(?:bitte )*nicht(?: dazwischen)?|nicht stören),? (${WO})$`,'iu'),m=>stelle(true,arten(m[1])));
 zuerst(new RegExp(`^${V}(?:(?:melde? dich|rede?|sprich|störe? mich)(?: (?:bitte|ruhig|gern|ab jetzt|künftig|wieder))*(?: (?:auch|trotzdem))+|halte? dich (?:bitte )*nicht (?:mehr |länger )*zurück,?) (${WO})$`,'iu'),m=>stelle(false,arten(m[1])));
 zuerst(new RegExp(`^${V}(?:halte? dich (?:bitte )*nicht (?:mehr |länger )*zurück|du (?:musst|brauchst) dich nicht (?:mehr )?(?:zu )?zurück(?:zu)?halten)$`,'iu'),()=>stelle(false));
 zuerst(new RegExp(`^${V}halte? dich (?:wieder |von selbst )+zurück$`,'iu'),()=>stelle(true));
 zuerst(/^(?:warum|wieso|weshalb) (?:(?:bist|hältst|sagst|redest|sprichst|meldest) du)(?: (?:dich|denn|gerade|mir|so|eigentlich|heute))* (?:still|leise|ruhig|nichts|nicht|zurück)(?: mehr)?$|^hältst du dich(?: gerade| etwa)* zurück$/iu,()=>{if(!da())return;if(!still())return E.modus==='fokus'?'Weil der Fokus an ist. Dringendes sage ich trotzdem.':undefined;const n=offen().length;return`Weil ${ART[wg][1]}. ${n?`${n===1?'Eine Meldung wartet':`${gross(wort(n))} Meldungen warten`}.`:'Verpasst hast du bisher nichts.'}`});
 zuerst(/^(?:(?:was|welche meldungen) hast du(?: \S+){0,3} (?:zurückgehalten|aufgehoben|gesammelt)|was (?:wartet|liegt) an meldungen|was kam (?:in der zeit|inzwischen|währenddessen))$/iu,()=>{if(!da())return;const l=offen();W.length=0;return l.length?satz('Bis eben',l):'Zurückgehalten habe ich nichts.'});
 return{still,grund,stelle,pruef,get wartet(){return offen().map(w=>w.t)},get lage(){return{...L,spielt:spielt(),wegen:wg}}}})();
