/* Diktat in ein fremdes Textfeld: L.E.O. hört durchgehend zu und tippt Satz für Satz dorthin, wo die Schreibmarke steht. Nur in der eigenen App.
   Gesammelt wird über die Mitschrift (mitschrift.diktat), damit das Mikrofon offen bleibt; getippt wird mit steuern.tu, also mit denselben Sperren wie jedes Bedienen: keine Kennwörter, keine gesperrten Programme, Zeilenumbruch nur in mehrzeiligen Feldern und nie in einem Messenger.
   Das Diktat gehört zu dem Programm, in dem es begann. Liegt ein anderes vorn, wartet der Text, statt woanders zu landen. Greift der Nutzer ein, wartet es auch und schreibt danach genau dort weiter.
   Zurückgenommen wird nur, was nachweislich unmittelbar vor der Schreibmarke steht. */
const DIKTIER=(()=>{let L=null;
 const ENDE=/^(?:(?:so|und|okay|ja|leo)[,\s]+)*(?:diktat (?:beenden|beendet|ende|stopp?|stoppen|aus|fertig|abbrechen)|(?:beende?|stoppe?|schließe?)(?: bitte)? (?:das |mein )?diktat|ende (?:des |vom )?diktate?s?|fertig diktiert|h[öo]re? auf (?:zu (?:tippen|schreiben)|mit(?:zu)?schreiben)|stopp?)$/i,ENDEHINTEN=/[\s,.;]+(?:leo[,\s]+)?diktat (?:beenden|beendet|ende|stopp?|stoppen|aus)[.!]?$/i,
  WEG=/^(?:(?:nein|ach|bitte|leo)[,\s]+)*(?:(?:lösche?|streiche?|entferne?|nimm)(?: bitte)? (?:das|den|die)(?: letzten?(?: (?:satz|teil|stück|abschnitt))?)?(?: (?:wieder|bitte))*(?: (?:weg|raus|zurück|löschen))?|(?:den |das )?letzten? (?:satz|teil|stück|abschnitt) (?:löschen|weg|streichen|zurück)|(?:mach(?:e)? das )?rückgängig(?: machen)?)$/i,WORTWEG=/^(?:(?:lösche?|streiche?|entferne?|nimm) )?das letzte wort(?: (?:weg|raus|löschen|streichen|zurück))?$/i,
  STATT=/^(?:korrektur|ersetze? (?:das(?: letzte)?|den (?:letzten )?satz) (?:durch|mit))[:,]?\s+(.+)$/is,WOERTLICH=/^wörtlich[:,]?\s+(.+)$/is;
 const Z='(?<!\\p{L})',A='(?!\\p{L})',ART='(?<!(?:^|\\s)(?:ein|einen|einem|der|den|dem|des|das|kein|keinen|dieser|diesen|dieses|jeder|jeden|jedes|am|im|zum|vom|ans|pro)\\s)',
  /* gesprochene Zeichen. „Punkt“ und „Komma“ bleiben Wörter, wo ein Artikel davorsteht oder eine Zahl folgt */
  ZEICHEN=[['(?:neuer? absatz|absatz)','\n\n'],['(?:neue zeile|nächste zeile|zeilenumbruch)','\n'],['fragezeichen','?'],['ausrufe?zeichen','!'],['doppelpunkt',':'],['(?:strichpunkt|semikolon)',';'],['(?:drei punkte|auslassungspunkte)','…'],['gedankenstrich',' –'],['punkt(?!\\s+(?:\\d|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn))','.'],['komma(?!\\s*\\d)',',']].map(([w,z])=>[new RegExp(`\\s*${ART}${Z}${w}${A}`,'giu'),z]),
  AUFZU=[[/(?<!\p{L})klammer auf(?!\p{L})\s*/giu,'('],[/\s*(?<!\p{L})klammer zu(?!\p{L})/giu,')'],[/(?<!\p{L})(?:anführungszeichen (?:auf|unten)|zitat (?:auf|anfang))(?!\p{L})\s*/giu,'„'],[/\s*(?<!\p{L})(?:anführungszeichen (?:zu|oben)|zitat (?:zu|ende))(?!\p{L})/giu,'“'],[/\s*(?<!\p{L})bindestrich(?!\p{L})\s*/giu,'-']];
 function zeichen(t){let s=' '+String(t).replace(/\s+/g,' ').trim();const vor=s;for(const[re,z]of ZEICHEN)s=s.replace(re,z);for(const[re,z]of AUFZU)s=s.replace(re,z);
  /* Hat die Erkennung selbst noch einen Punkt gesetzt, gilt das gesprochene Zeichen */
  if(s!==vor)s=s.replace(/([,;:.!?…])(?:\s*[.,])+(?=\s|$)/g,'$1').replace(/[ \t]*\n[ \t.,]*/g,'\n').replace(/([.!?…]\s+|\n)(\p{Ll})/gu,(m,a,b)=>a+b.toUpperCase());return{t:s.replace(/^ +| +$/g,''),gesagt:s!==vor}}
 /* Nach einem unfertigen Satz geht es klein weiter; die Erkennung schreibt jeden Anfang groß */
 const KLEIN=new Set('und oder aber denn sondern weil dass wenn als ob damit der die das den dem des ein eine einen einem einer ich du er es wir man mit ohne für von zu zum zur in im an am auf aus bei nach vor über unter ist sind war hat haben wird werden kann noch auch nur schon sehr nicht so dann also'.split(' ')),
  OFFEN=/(?<!\p{L})(?:und|oder|aber|denn|sondern|weil|dass|wenn|als|ob|der|die|den|dem|des|ein|eine|einen|einem|einer|ohne|für|von|zum|zur|im|am)$/iu;
 function setzSatz(roh,letztes){let{t,gesagt}=zeichen(roh);if(gesagt)L.sagt=true;if(!t)return'';const anfang=!letztes||/[.!?…\n]\s*$/.test(letztes);
  if(anfang)t=t.replace(/^([„("\n]*)(\p{Ll})/u,(m,a,b)=>a+b.toUpperCase());else{const w=t.match(/^\p{L}+/u)?.[0]||'';if(KLEIN.has(w.toLowerCase()))t=w.toLowerCase()+t.slice(w.length)}
  /* Setzt niemand Satzzeichen, weder er noch die Erkennung, steht am Ende eines ganzen Satzes ein Punkt */
  if(!L.sagt&&!/[.,;:!?…\n)“-]$/.test(t)&&t.split(' ').length>3&&!OFFEN.test(t))t+='.';
  return(letztes&&!/[\s(„]$/.test(letztes)&&!/^[\s.,;:!?…)“]/.test(t)?' ':'')+t}
 const wo=()=>L.programm||'dem Programm',zeig=t=>MODUS.setze('',t||`Diktat in ${wo()}`),woerter=t=>String(t).split(/\s+/).filter(w=>/[\p{L}\d]/u.test(w)).length;
 async function mitHand(f){const r=await huelle.tu('steuern.sehen',{neu:true,bild:false});try{return await f({elemente:[],...r})}finally{if(r?.sitzung)huelle.tu('steuern.ende',{sitzung:r.sitzung}).catch(()=>{})}}
 const feld=b=>b.elemente.find(e=>e.fokus&&(e.geheim||STEUER.FELDER.includes(e.rolle)));
 /* Eine Stelle nach der anderen. Was gerade nicht hineinkann, bleibt vorn in der Reihe. */
 function reihe(){if(!L||L.dran)return;const l=L;l.dran=true;(async()=>{while(l.warten.length&&(L===l||l.schluss)){const x=l.warten[0];let r;try{r=x.weg?await zurueck(l,x):await schreib(l,x)}catch(e){r=fehlt(l,e)}
   if(r==='warte'){if(l.schluss&&++l.runden>12)break;await schlafe(l.schluss?250:700);continue}l.runden=0;l.warten.shift();if(r==='aus'){l.aus=true;break}}})().finally(()=>{l.dran=false;l.leer?.()})}
 const hinweis=(l,k,t)=>{if(l.sagte===k)return;l.sagte=k;zeig(t)};
 function fehlt(l,e){if(e?.code==='pausiert'||/^Einen Schritt nach dem anderen/.test(e?.message||''))return'warte';if(e?.code==='abgebrochen'){l.esc=true;return'aus'}
  if(e?.code==='nicht_da'&&/Textfeld|vorn/.test(e.message)){hinweis(l,'feld',`${ds('Klicken Sie','Klick')} in ${wo()} wieder in das Textfeld, dann schreibe ich weiter.`);return'warte'}l.fehler=e?.message||'Das Tippen ging gerade nicht.';hinweis(l,'fehler',l.fehler);return'aus'}
 const passt=(l,b)=>{if(b.gesperrt){l.fehler=b.gesperrt;return'aus'}if(b.programm!==l.programm){hinweis(l,'weg',`Ich warte, bis ${l.programm} wieder vorn ist.`);return'warte'}const f=feld(b);if(f?.geheim){hinweis(l,'geheim','In ein Kennwortfeld tippe ich nicht.');return'warte'}return''};
 const schreib=(l,x)=>mitHand(async b=>{const p=passt(l,b);if(p)return p;x.text??=setzSatz(x.roh,l.letztes??feld(b)?.wert??'');if(!x.text)return;zeig(x.text.trim().slice(-70));
  const r=await huelle.tu('steuern.tu',{sitzung:b.sitzung,tun:'tippen',text:x.text,halb:true,...(b.blick!=null?{blick:b.blick}:{})});if(r?.stand==='frage'){l.fehler=`${wo()} verlangt dafür ein Ja. Hier diktiere ich lieber nicht.`;return'aus'}
  const g=r?.getippt??x.text;if(g){l.letztes=g;x.da=(x.da||'')+g;l.zahl+=woerter(g)}if(r?.stand==='halb'){x.text=x.text.slice(g.length);return x.text?'warte':fertigX(l,x)}
  r?.steht===true?l.belegt++:l.offen++;/* Der Zeilenumbruch hätte dort abgeschickt */if(/\n/.test(x.text)&&!/\n/.test(g))hinweis(l,'zeile','Neue Zeilen lasse ich hier weg, sie könnten absenden.');else l.sagte='';fertigX(l,x)});
 function fertigX(l,x){l.stuecke.push(x.da);if(l.stuecke.length>60)l.stuecke.shift();blatt();zeig()}
 const zurueck=(l,x)=>{const s=l.stuecke.at(-1);if(!s){zeig('Da ist nichts mehr zum Löschen');return}const w=x.wort&&s.match(/\s*\S+\s*$/)?.[0]||s,rest=s.slice(0,s.length-w.length);
  return mitHand(async b=>{const p=passt(l,b);if(p)return p;try{await huelle.tu('steuern.tu',{sitzung:b.sitzung,tun:'tippen',text:'',zurueck:w,halb:true,...(b.blick!=null?{blick:b.blick}:{})})}catch(e){if(e?.code!=='nicht_da'||/Textfeld|liegt/.test(e.message))throw e;l.warten=l.warten.filter(y=>y===x||y.von!==x);hinweis(l,'loesch',e.message);return}
   l.zahl-=woerter(w);l.stuecke.pop();if(rest)l.stuecke.push(rest);l.letztes=rest||l.stuecke.at(-1)||(feld(b)?.wert||'').slice(0,-w.length);blatt();zeig('Gelöscht')})};
 /* Alles Gesagte kommt hier an, noch vor jedem Befehl */
 function hoer(t){live='';t=String(t||'').trim();const k=t.replace(/[\s.,!?…]+$/,'');if(!k||!L)return;if(ENDE.test(k))return schluss();const hinten=t.match(ENDEHINTEN);if(hinten)t=t.slice(0,hinten.index).trim();let m;
  if(WEG.test(k))L.warten.push({weg:1});else if(WORTWEG.test(k))L.warten.push({weg:1,wort:1});else if(m=t.match(STATT)){const w={weg:1};L.warten.push(w,{roh:m[1],von:w})}
  else if(geheimnis(t)){hinweis(L,'g'+Date.now(),'Kennwörter und Kontonummern tippe ich nicht.');notiere('Beim Diktat etwas Vertrauliches ausgelassen','Bildschirm','abgelehnt')}
  else{m=t.match(WOERTLICH);L.warten.push(m?{roh:m[1],text:(L.letztes&&!/\s$/.test(L.letztes)?' ':'')+m[1]}:{roh:t});blatt()}
  reihe();if(hinten)schluss()}
 function zu(l){L=null;if(mitschrift?.diktat)mitschrift=null;setzFrei(false);insel();MODUS.setze('gespraech');MODUS.arbeite(false);l.ab?.()}
 function schluss(){const l=L;if(!l||l.schluss)return'';l.schluss=true;l.runden=0;if(mitschrift?.diktat)mitschrift=null;insel();frage2('Diktat beenden',async()=>{if(l.dran)await new Promise(ja=>{l.leer=ja});return bericht(l)});return''}
 function bericht(l){zu(l);const rest=l.warten.filter(x=>!x.weg).map(x=>x.text??setzRest(x.roh)).join('').trim(),n=l.zahl;notiere(`Diktat in ${l.programm}: ${n} ${n===1?'Wort':'Wörter'}`,'Bildschirm',l.offen&&!l.belegt?'übergeben, nicht bestätigt':'erledigt');
  let t=n?`${n===1?'Ein Wort steht':`${n} Wörter stehen`} in ${l.programm}.`:'Getippt habe ich nichts.';if(n&&l.offen&&!l.belegt)t=`${n===1?'Ein Wort':n+' Wörter'} in ${l.programm} getippt. Nachlesen konnte ich es dort nicht, ${ds('sehen Sie','sieh')} kurz hin.`;if(l.fehler)t+=' '+l.fehler;
  if(rest){const k=()=>huelle.tu('zwischenablage.schreiben',{text:rest}).then(()=>toast('Kopiert'),e=>toast(e.message));tat({text:'Rest kopieren',zeichen:'akte',klick:k});t+=` Ein Stück fehlt noch, ${ds('Sie können','du kannst')} es kopieren.`}return t}
 /* In der Mitte steht, was wirklich getippt ist, dahinter blasser Vorlauf: was wartet oder gerade gesprochen wird */
 function blatt(vor=''){if(!L)return;if(B.s!=='gespraech'||!zug?.mit){neuerZug('');zug.mit=true}const da=L.stuecke.join('').slice(-240).replace(/^\S*\s/,x=>L.stuecke.join('').length>240?'':x),rest=L.warten.filter(x=>!x.weg).map(x=>x.text??setzRest(x.roh)).join('');zug.u.setz((da+rest+(vor?' '+zeichen(vor).t:'')).trim());zug.u.alles();buehneM.scrollTop=1e6}
 const setzRest=t=>' '+zeichen(t).t;
 const start=()=>{if(L)return`Ich tippe schon mit, in ${wo()}.`;if(!STEUER.da())return STEUER.kannNicht();if(!ohrDa())return'Zum Diktieren brauche ich das Mikrofon, und das ist gerade nicht frei.';
  return freigabe('steuern',{satz:`Soll ich das, was ${ds('Sie sagen','du sagst')}, in das offene Programm tippen?`,tun:async()=>{const s=await huelle.tu('steuern.stand');if(!s?.bedienung)return STEUER.fehlt({...s,bedienung:false,weiter:()=>start()});
   const b=await mitHand(async b=>b);if(b.gesperrt)return b.gesperrt;const f=feld(b);if(f?.geheim)return`Das ist ein Kennwortfeld. Dort ${ds('tippen Sie','tippst du')} bitte selbst.`;if(!f&&b.elemente.length)return`In ${b.programm||'dem Programm'} ist gerade kein Textfeld aktiv. ${ds('Klicken Sie','Klick')} hinein und ${ds('sagen Sie','sag')} es noch einmal.`;
   const l=L={programm:b.programm,warten:[],stuecke:[],letztes:null,zahl:0,offen:0,belegt:0,runden:0};mitschrift={teile:[],zeiten:[],seit:Date.now(),diktat:true};zuhoerenAn();insel();MODUS.setze('handeln',`Diktat in ${wo()}`);MODUS.arbeite(true);
   l.ab=huelle.an('steuern.halt',d=>{if(d?.grund==='esc'&&L===l)schluss()});return`Ich tippe in ${wo()} mit. Am Ende: „Diktat beenden“.`}})};
 {const h=mitGehoert,a=mitschriftAus,z=zeigMit;zeigMit=function(v){return mitschrift?.diktat?blatt(v):z(v)};mitGehoert=function(t){return mitschrift?.diktat?hoer(t):h(t)};mitschriftAus=function(){return L?schluss():a()}}
 const H='(?:(?:bitte|mal|jetzt|kurz|leo|okay|ich (?:will|möchte|würde gerne?)|lass mich|kannst du)[,\\s]+)*',START=new RegExp(`^${H}(?:ich diktiere(?: (?:jetzt|mal|hier|dir|kurz|was|etwas|direkt|rein|hinein))*|(?:dir )?(?:(?:hier|dort|da|jetzt|mal|kurz|was|etwas|einen text|direkt)\\s+)*(?:(?:rein|hinein)\\s*)?diktieren|(?:starte?|beginne?|mach)\\s+${H}(?:ein |das |mein )?diktat|diktat(?: (?:starten|beginnen|anfangen|an|los))?|(?:tippe?|schreibe?)\\s+${H}(?:(?:hier|dort|da|einfach|alles)\\s+)*(?:(?:mit|auf|rein|hinein|hin)[,\\s]+)?(?:alles[,\\s]+)?was ich (?:sage|diktiere|spreche)|(?:hier|dort) mittippen|tippe? ${H}mit)$`,'i');
 /* Im Browser bleibt „Diktat“ die Mitschrift wie bisher; dort gibt es kein fremdes Feld */
 GANZES.unshift([/^/,(m,t,roh)=>{if(dialog||t.length>90)return;const s=ohneAnrede(roh||t).replace(/[.!?]+$/,'').trim();return START.test(s)&&(STEUER.da()||/was ich|mittippen|^tipp/i.test(s))?start():undefined}]);
 beimStart(()=>{const alt=frage;frage=function(text,o={}){if(L&&!L.schluss&&!o.f&&!bildDatei&&String(text||'').trim()){hoer(text);return Promise.resolve()}return alt(text,o)};
  if(STEUER.da())SAGEN.splice(-1,0,['Diktieren',['Diktat starten','Neue Zeile','Lösch den letzten Satz','Diktat beenden']])});
 koennen({name:'diktat',alltag:true,da:()=>STEUER.da(),passt:/diktier|diktat|mittipp|mitschreib|tipp/iu,sagt:'Tippt ab jetzt fortlaufend mit, was der Nutzer sagt, in das Textfeld des offenen Programms. Nur auf ausdrücklichen Wunsch.',felder:{},pflicht:[],tu:start});
 return{start,schluss,zeichen,get laeuft(){return!!L},get stand(){return L}}})();
