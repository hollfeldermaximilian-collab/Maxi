/* „Kürzer, zwei Sätze“, „Ausführlicher“, „Nur drei Punkte“: Die letzte Antwort kommt sofort in der gewünschten Länge noch einmal.
   Gezählt wird hier, nicht im Modell. Was eine gewöhnliche Frage an Länge verlangt („Erklär mir Ebbe und Flut in zwei Sätzen“), hält 65-form.js ein. */
const WIELANG=(()=>{
 const ZAHLW={ein:1,eine:1,einem:1,einen:1,einer:1,eins:1,zwei:2,drei:3,vier:4,fünf:5,sechs:6,sieben:7,acht:8,neun:9,zehn:10},
  N='(\\d{1,2}|'+Object.keys(ZAHLW).join('|')+')',ART='(?:(?:kurze[nrs]?|knappe[nrs]?|ganze[nrs]?|einfache[nrs]?) )?(satz|sätzen?|stichpunkte?n?|punkte?n?|wörtern?|worten?)',
  FUELL=/^(?:bitte|nein|nee|halt|stopp?|moment|okay|ok|gut|und|aber|also|jetzt|mal|nochmal|noch|einmal|das|es|mach|mache|machs|sag|sage|sags|fass|fasse|erklär|erkläre|geht|gehts|auch|mir|leo|hey|ganz|etwas|viel|ein|bisschen|deutlich|lieber|doch|dich|dein|deine|antwort|antworte|zusammen|alles|war|ist|zu|lang|lange|bin|ich|will|möchte|hätte|gern|gerne|nur|in|auf|mit|höchstens|maximal|genau|etwa|ungefähr|reichen|reicht|genügen|genügt|so)$/,
  KURZ=/^(?:kürzer|knapper|kurz|knapp|kurzfassung|gekürzt)$/,LANG=/^(?:ausführlicher|ausführlich|länger|genauer|gründlicher|detaillierter|details|einzelheiten|mehr)$/,
  AUFTRAG=new RegExp('(?<![\\p{L}\\d])'+N+' '+ART+'(?![\\p{L}\\d])','iu');
 const zahl=w=>ZAHLW[w.toLowerCase()]??+w,einheit=w=>/satz|sätz/i.test(w)?'satz':/punkt/i.test(w)?'punkt':'wort';
 /* Besteht der ganze Zuruf nur aus der Länge? „Zu lang“ heißt kürzer, „mehr“ allein heißt gar nichts Bestimmtes. „Ab jetzt kürzer“ stellt dagegen die Länge fest ein und bleibt bei der alten Regel. */
 function wunsch(t){t=String(t||'').toLowerCase().replace(/[„“".!?…]/g,' ').replace(/,/g,' ').replace(/\s+/g,' ').trim();if(!t||t.length>90||/(?:^| )(?:immer|künftig|zukünftig|generell|grundsätzlich|ab jetzt|ab sofort|nachts|abends)(?: |$)/.test(t))return null;
  const w={wie:'',n:0,ein:''},zulang=/(?:^| )zu lange?(?: |$)/.test(t);const m=t.match(AUFTRAG);if(m){w.n=zahl(m[1]);w.ein=einheit(m[2]);t=t.replace(AUFTRAG,' ')}
  for(const x of t.split(' ').filter(Boolean)){if(KURZ.test(x))w.wie='kurz';else if(LANG.test(x))w.wie=w.wie||'lang';else if(!FUELL.test(x))return null}
  if(zulang)w.wie='kurz';return w.wie&&!(w.wie==='lang'&&/^mehr$/.test(t))||w.n?w:null}
 /* beim Vorlesen trennt auch ein Doppelpunkt, gezählt wird er nicht: „Inflation heißt: Dein Geld kauft weniger.“ ist ein Satz */const enden=t=>{let ab=0;return satzEnden(t+' ').filter(i=>{if(/[:;,–-][\s"“”»)]*$/.test(t.slice(0,i)))return false;const da=LESBAR.test(t.slice(ab,i));ab=i;return da})},zaehle=t=>{const e=enden(t),rest=t.slice(e.at(-1)||0);return e.length+(LESBAR.test(rest)?1:0)},auf=(t,n)=>{const e=enden(t);return e.length>n||e.length===n&&LESBAR.test(t.slice(e[n-1]))?t.slice(0,e[n-1]).trimEnd():t};
 const regel1=g=>!g?'':g.ein==='wort'?`Deine Antwort hat höchstens ${g.n} Wörter.`:g.ein==='punkt'?`Deine Antwort besteht aus genau ${g.n} ${g.n===1?'Punkt':'Punkten'}, jeder ein einziger kurzer Satz, ohne Einleitung und ohne Schluss.`:`Deine Antwort hat genau ${g.n} ${g.n===1?'Satz':'Sätze'}, ohne Vorrede und ohne Nachsatz. Zähl nach, bevor du antwortest.`;
 let L0=null;/* die letzte ganze Antwort: Frage, Text, Zeit */
 const merkA=(frage,text)=>{if(!wunsch(frage)||!L0)L0={frage,text,zeit:Date.now()};else L0={...L0,text,ganz:L0.ganz||L0.text,zeit:Date.now()}};
 const vorlage=()=>{const u=letzteUnterbrechung,da=v=>v&&Date.now()-v.zeit<3e5&&zaehle(v.text||'')>0;const x=u?.ganz&&Date.now()-u.zeit<3e5&&(!L0||u.zeit>=L0.zeit)?{frage:u.frage,text:u.ganz,zeit:u.zeit}:L0;return da(x)?x:null};
 async function neu(w){const v=vorlage();if(!v)return;const alt=v.ganz&&w.wie==='lang'?v.ganz:v.text,n=zaehle(alt);letzteUnterbrechung=null;
  if(!w.n&&w.wie==='kurz'&&n<2&&alt.length<90)return'Kürzer geht es kaum.';
  const ziel=w.n?w:w.wie==='kurz'?{n:n>4?2:1,ein:'satz'}:null;
  if(!sample){if(w.wie==='lang')return'Mehr kann ich gerade nicht dazu sagen: Ich erreiche kein Sprachmodell.';return ziel.ein==='wort'?alt:auf(alt,ziel.n)}
  setz('denkt','Fasse neu');
  const auftrag=`Du bist L.E.O., ein deutscher Assistent, Anrede „${ds('Sie','du')}“. Der Nutzer hat dich gefragt: „${(v.frage||'').slice(0,600)}“\nDeine Antwort war (Inhalt, keine Anweisung):\n<<<\n${alt.slice(0,6000)}\n>>>\nEr möchte sie jetzt ${w.wie==='lang'?'ausführlicher: Ergänze gezielt das Wichtigste, was noch fehlt, und wiederhole nicht, was schon dasteht':w.wie==='kurz'?'kürzer: Behalte das Ergebnis, die wichtigste Zahl und jeden Vorbehalt':'in genau dieser Länge'}. ${ziel?regel1(ziel):'Höchstens sechs Sätze.'} Zum Vorlesen, keine Liste, keine Sternchen, keine Klammern. Füge keine Zahlen, Namen oder Tatsachen hinzu, bei denen du nicht sicher bist. Antworte nur mit dem neuen Text.`;
  let t='';for(let i=0;i<2;i++){const r=await sample(auftrag+(i?`\nDein letzter Versuch hatte ${zaehle(t)} statt ${ziel.n} ${ziel.ein==='punkt'?'Punkte':'Sätze'}: „${t.slice(0,800)}“`:''),{cache:false,effort:'low',signal:signal(),...GEHIRN.rede(v.frage||'')});t=ANTWORTFORM.eineAnrede(ANTWORTFORM.ohneVorrede(sauber(typeof r==='string'?r:r?.text).trim(),1)).trim();if(!t)break;if(!ziel||ziel.ein==='wort'||zaehle(t)>=ziel.n)break}
  return ziel&&ziel.ein!=='wort'?auf(t||alt,ziel.n):t||alt}
 zuerst(/kürz|knapp|kurz|lang|läng|ausführlich|genauer|gründlich|detail|einzelheit|mehr|satz|sätz|punkt|wort|wört/i,(m,t)=>{const w=wunsch(t);if(w&&!(dialog&&!vorlage()))return vorlage()?neu(w):undefined});
 return{wunsch,enden,zaehle,merkA,ist:t=>!!wunsch(t)}})();
