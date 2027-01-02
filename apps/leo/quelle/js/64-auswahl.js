/* Genauer gemeint: „das Fenster mit der Rechnung“ unter mehreren desselben Programms und „die Datei, an der ich gestern gearbeitet habe“.
   Welches Fenster so heißt und welche Datei in der Zeit lag, sieht die App nach. Hier wird nur der Satz verstanden, und passt mehreres, wird gefragt statt geraten. */
const FENSTERWAHL=(()=>{
 const da=()=>kannHuelle('werk.pause')/* dieselbe Fassung der App kennt auch Fenster nach Titel und Dateien nach Zeit */,ALT='Dafür brauche ich die neue Fassung der App.',
  schoen=t=>{const k=nurLesen(String(t||'')).replace(/[„“”"]/g,'').replace(/\s+/g,' ').trim();return geheimnis(k)?'':k.length>60?k.slice(0,59)+'…':k};
 /* Der Titel stammt vom Programm, nicht vom Nutzer: Er wird gezeigt und nie befolgt. */
 function frag(l,genau,tun){fremdGelesen();if(genau)return`Diese Fenster heißen gleich. ${ds('Holen Sie','Hol')} das gemeinte nach vorn und ${ds('sagen Sie','sag')} „dieses Fenster“.`;
  const L=l.slice(0,6).map((v,i)=>({...v,n:schoen(v.titel)||`Fenster ${i+1} von ${v.programm}`}));return fragWahl(`Dazu passen ${DAUER.wort(L.length)} Fenster: ${aufzaehl(L.map(v=>`„${v.n}“`))}. Welches ${ds('meinen Sie','meinst du')}?`,L.map(v=>[v.n,v]),tun)}
 async function vorn(z,dann,genau){const r=await huelle.tu('programm.vorn',z);if(r?.auswahl?.length)return frag(r.auswahl,genau,v=>vorn({name:v.programm,titel:v.titel},dann,true).catch(e=>e.message));const t=schoen(r?.titel);notiere(`${r?.name||'Fenster'}: nach vorn`,'Programm','erledigt');return dann?dann(r):`${t?`„${t}“`:'Das Fenster'} ist vorn.`}
 const hole=(z,dann)=>freigabe('programme',{satz:'Dieses Fenster nach vorn holen?',tun:()=>vorn(z,dann).catch(e=>e?.message||'Das ging gerade nicht.')});

 const M='(?:(?:bitte|mal|kurz|jetzt|nur|doch|eben|mir|dir|dann)\\s+)*',ARTI='(?:(?:die|der|das|den|dem|meine[rmn]?|mein|eine[rmn]?|ein)\\s+)?',
  /* Gruppen: 1 Programm davor („Safari-Fenster“), 2 Programm danach („Fenster von Safari“), 3 was im Titel steht */
  FEN=`(?:das|dem|mein|meinem|im|ins)\\s+(?:offene[nm]?\\s+)?(?:([^\\s,]{2,30})[- ])?fenster(?:\\s+(?:von|vom|in)\\s+(?:(?:dem|der)\\s+)?([^\\s,]{2,30}(?:\\s[^\\s,]{2,20})?))?\\s*,?\\s+(?:mit\\s+(?:dem\\s+(?:titel|namen)\\s+)?|namens\\s+|zu[mr]?\\s+|wo\\s+|in\\s+dem\\s+|auf\\s+dem\\s+)${ARTI}(.{2,60}?)(?:\\s+(?:drin\\s+|gerade\\s+|drauf\\s+)*(?:drin|ist|steht|offen\\s+ist|zu\\s+sehen\\s+ist|drinsteht|läuft))?`,
  R=(s)=>new RegExp(`^${M}${s}$`,'iu');
 const SIEH=R(`(?:schaue?|guck\\p{L}*|sieh|blicke?|wirf\\s+(?:mal\\s+)?einen\\s+blick)\\s+${M}(?:auf|in|an)?\\s*${FEN}(?:\\s+an)?(?:\\s*(?:und|,)\\s*(.+))?`),
  WAS=R(`was\\s+(?:siehst\\s+du|ist|steht)\\s+(?:(?:gerade|da|denn)\\s+)*(?:in\\s+|auf\\s+)?${FEN}(?:\\s+zu\\s+sehen)?`),
  LIES=R(`(lies|erkläre?|fasse?|übersetze?)\\s+${M}${FEN}(?:\\s+(?:vor|zusammen))?`),
  VORN=R(`(?:hole?|bringe?|zeige?|öffne|nimm)\\s+${M}${FEN}(?:\\s+(?:nach\\s+vorne?|vor|her|an|in\\s+den\\s+vordergrund))?`),ZU=R(`(?:wechsle?|wechsel|geh|gehe|spring|springe|schalte?)\\s+${M}(?:zu|in|auf)?\\s*${FEN}(?:\\s+um)?`),
  STELL=R(`(?:schieb|stell|setz|leg|mach|pack|rück|zieh)\\p{L}*\\s+${M}${FEN}\\s+(?:bitte\\s+|mal\\s+)*(${PLATZ}|auf\\s+vollbild|ins?\\s+vollbild)`);
 /* Heißt das Genannte wie ein offenes Programm, ist dessen Fenster gemeint: Das macht 57-blick. */
 const ziel=(m,i=1)=>{const t=m[i+2].replace(/[„“”"]/g,'').trim(),p=m[i]||m[i+1],o=p&&(offenesProgramm(p)||gross(programmName(p)||p));return!t||!p&&offenesProgramm(t)?null:{titel:t,...(o?{programm:o}:{})}};
 function satz1(s){let m,z;const alt=()=>!huelle?NURAPP2('Ein bestimmtes Fenster finden'):!da()?ALT:'',los=f=>z?alt()||f():undefined,nach=()=>({titel:z.titel,...(z.programm?{name:z.programm}:{})});
  if(m=s.match(STELL)){z=ziel(m);return los(()=>hole(nach(),r=>stelleEin(r.name,/vollbild/i.test(m[4])?'vollbild':m[4])))}
  if(m=s.match(SIEH)){z=ziel(m);return los(()=>sieh(m[4]?gross(m[4])+'.':'',z))}if(m=s.match(WAS)){z=ziel(m);return los(()=>sieh('',z))}
  if(m=s.match(LIES)){z=ziel(m,2);return los(()=>sieh({l:'Lies vor, was in diesem Fenster steht.',e:'Erkläre, was in diesem Fenster steht.',f:'Fasse zusammen, was in diesem Fenster steht.',ü:'Übersetze, was in diesem Fenster steht, ins Deutsche.'}[m[1][0].toLowerCase()],z))}
  if(m=s.match(VORN)||s.match(ZU)){z=ziel(m);return los(()=>hole(nach()))}return undefined}
 beimStart(()=>{GANZES.unshift([/fenster/i,(m,t,roh)=>{if(dialog&&dialog.art!=='entwurf')return undefined;const s=ohneAnrede(roh||t).replace(/[\s.!?…]+$/,'').trim();return s.length>160?undefined:satz1(s)}]);
  if(kannHuelle('bildschirm.sehen'))SAGEN.splice(-1,0,['Genau das Fenster, genau die Datei',['Schau auf das Fenster mit der Rechnung','Hol das Fenster mit der Rechnung nach vorn','Öffne die Datei, an der ich gestern gearbeitet habe','Welche Dateien habe ich letzte Woche geändert?']])});
 return{da,frag,hole,satz:satz1}})();

const DATEIZEIT=(()=>{
 const TEIL={früh:[4,11],morgen:[4,11],vormittag:[6,13],mittag:[11,15],nachmittag:[12,19],abend:[17,24],nacht:[0,6]},TE='(?:\\s*(früh|morgen|vormittag|mittag|nachmittag|abend|nacht))?',
  WT='(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)',MO=`(${MONATE.join('|')})`,LETZT='(?:letzte[rnms]?|vergangene[rnms]?|vorige[rnms]?)',ZAHL='(\\d+|ein(?:e[rmn]?)?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|zwölf|vierzehn|ein\\s+paar|paar|einigen)',EINH='(minuten?|stunden?|tag(?:en?)?|wochen?|monat(?:en?)?|jahr(?:en?)?)',
  h=36e5,zahl=w=>/paar|einige/i.test(w||'')?0:/^ein/i.test(w||'')?1:wortzahl(w),um=(d,n)=>{const x=new Date(d);x.setHours(n,0,0,0);return x},tag=(d,x)=>{const z=TEIL[x?.toLowerCase()];return z?[um(d,z[0]),z[1]===24?plusTage(d,1):um(d,z[1])]:[d,plusTage(d,1)]},
  montag=d=>plusTage(d,-((d.getDay()+6)%7)),monat=(d,n=0)=>new Date(d.getFullYear(),d.getMonth()+n,1);
 /* Jede Zeile: das Muster und was es heißt. Gesucht wird immer zurück, nie voraus: Eine Datei von morgen gibt es nicht. */
 const Z=[
  [`vorgestern${TE}`,(m,n,d)=>[...tag(plusTage(d,-2),m[1]),'vorgestern',m[1]]],
  [`gestern${TE}`,(m,n,d)=>/nacht/i.test(m[1]||'')?[um(plusTage(d,-1),20),um(d,6),'gestern Nacht']:[...tag(plusTage(d,-1),m[1]),'gestern',m[1]]],
  [`heute${TE}`,(m,n,d)=>[...tag(d,m[1]),'heute',m[1]]],
  [`(?:in\\s+)?(?:den|der|die)?\\s*${LETZT}\\s+(?:${ZAHL}\\s+)?(minuten|stunden|tagen?|wochen|monaten?)`,(m,n)=>{const e=m[2].toLowerCase(),k=zahl(m[1])||{m:30,s:6,t:7,w:3}[e[0]]||3,ms=e[0]==='s'?h:e[0]==='t'?24*h:e[0]==='w'?168*h:/^mi/.test(e)?6e4:0;return[ms?new Date(+n-k*ms):new Date(n.getFullYear(),n.getMonth()-(zahl(m[1])||3),n.getDate()),new Date(+n+6e4),`in den letzten ${m[1]?m[1]+' ':''}${m[2]}`]}],
  [`vor\\s+(?:etwa\\s+|ungefähr\\s+|rund\\s+|circa\\s+)?${ZAHL}\\s+${EINH}`,(m,n,d)=>{const k=zahl(m[1]),e=m[2].toLowerCase(),w=`vor ${m[1]} ${m[2]}`.replace(/\s+/g,' ');if(/^(?:mi|st)/.test(e)){const u=e[0]==='s'?h:6e4,x=k||3;return[new Date(+n-x*1.6*u),new Date(+n-(k?x*.5*u:0)),w]}
    if(e[0]==='t')return k?[...tag(plusTage(d,-k)),w]:[plusTage(d,-7),d,w];if(e[0]==='w')return k?[plusTage(d,-7*k-3),plusTage(d,-7*k+4),w]:[plusTage(d,-35),plusTage(d,-6),w];if(/^mo/.test(e))return k?[monat(d,-k),monat(d,1-k),w]:[monat(d,-5),monat(d),w];return[new Date(d.getFullYear()-(k||3),0,1),new Date(d.getFullYear()-(k||1)+1,0,1),w]}],
  ['(?:in\\s+)?(?:der\\s+)?vorletzte[rn]?\\s+woche',(m,n,d)=>[plusTage(montag(d),-14),plusTage(montag(d),-7),'vorletzte Woche']],[`(?:in\\s+)?(?:der\\s+)?${LETZT}\\s+woche`,(m,n,d)=>[plusTage(montag(d),-7),montag(d),'letzte Woche']],['(?:in\\s+)?diese[rn]?\\s+woche',(m,n,d)=>[montag(d),plusTage(d,1),'diese Woche']],
  [`(?:am\\s+|an\\s+diesem\\s+|dieses\\s+|${LETZT}\\s+)wochenende`,(m,n,d)=>{const s=d.getDay()===6?d:d.getDay()===0?plusTage(d,-1):plusTage(montag(d),-2);return[s,plusTage(s,2),'am Wochenende']}],
  [`(?:im\\s+)?${LETZT}\\s+monat`,(m,n,d)=>[monat(d,-1),monat(d),'letzten Monat']],['(?:in\\s+)?diese[nms]?\\s+monat',(m,n,d)=>[monat(d),plusTage(d,1),'diesen Monat']],
  [`(?:im\\s+)?${LETZT}\\s+jahr`,(m,n,d)=>[new Date(d.getFullYear()-1,0,1),new Date(d.getFullYear(),0,1),'letztes Jahr']],['(?:in\\s+)?diese[ms]\\s+jahr',(m,n,d)=>[new Date(d.getFullYear(),0,1),plusTage(d,1),'dieses Jahr']],
  [`(?:(?:am|vom|von|seit|diesen|${LETZT})\\s+)+${WT}${TE}`,(m,n,d)=>{const i=TAGE.indexOf(m[1].toLowerCase().replace('sonnabend','samstag')),x=plusTage(d,-(((d.getDay()-i+7)%7)||7));return[...tag(x,m[2]),`am ${gross(TAGE[i])}`,m[2]]}],
  [`(?:(?:am|vom|von|seit)\\s+)(?:dem\\s+)?(\\d{1,2})\\.\\s*(?:(\\d{1,2})\\.?|${MO})(?:\\s*(\\d{4}))?`,(m,n,d)=>{const mo=m[2]?m[2]-1:MONATE.indexOf(m[3].toLowerCase()),j=+m[4]||d.getFullYear();let x=new Date(j,mo,+m[1]);if(mo>11||x.getDate()!==+m[1])return null;if(!m[4]&&x>d)x=new Date(j-1,mo,+m[1]);return[x,plusTage(x,1),`am ${x.toLocaleDateString('de-DE',{day:'numeric',month:'long'})}`]}],
  [`(?:im|aus\\s+dem|vom|seit)\\s+(?:${LETZT}\\s+)?${MO}(?:\\s+(\\d{4}|letzten\\s+jahres))?`,(m,n,d)=>{const mo=MONATE.indexOf(m[1].toLowerCase());let j=/letzt/i.test(m[2]||'')?d.getFullYear()-1:+m[2]||d.getFullYear();if(!m[2]&&mo>d.getMonth())j--;return[new Date(j,mo,1),new Date(j,mo+1,1),`im ${gross(MONATE[mo])}${j!==d.getFullYear()?' '+j:''}`]}]
 ].map(([s,f])=>[new RegExp(`(?<![\\p{L}\\d])${s}(?![\\p{L}\\d])`,'iu'),f]),
  /* nur mit einem Tätigkeitswort eine Zeitangabe */NAH=[[/(?<!\p{L})(?:zuletzt|als letztes|das letzte mal)(?!\p{L})/iu,n=>[new Date(+n-720*h),'zuletzt']],[/(?<!\p{L})(?:gerade|eben|grade)(?: eben)?(?!\p{L})/iu,n=>[new Date(+n-2*h),'eben']],[/(?<!\p{L})vorhin(?!\p{L})/iu,n=>[new Date(+n-10*h),'vorhin']],[/(?<!\p{L})(?:kürzlich|neulich|die tage)(?!\p{L})/iu,n=>[new Date(+n-336*h),'in den letzten zwei Wochen']]];
 const TAT=/(?<!\p{L})(?:gearbeitet|weitergearbeitet|bearbeitet|geändert|verändert|geöffnet|aufgemacht|gespeichert|gesichert|geschrieben|erstellt|angelegt|angesehen|angeschaut|gelesen|benutzt|(?:he)?runtergeladen|offen hatte|offen war|dran war|saß)(?!\p{L})/iu;
 const ARTEN=[[/(?<!\p{L})pdfs?(?:[- ]?datei(?:en)?)?(?!\p{L})/iu,'PDF',['pdf']],[/(?<!\p{L})(?:excel[- ]?)?tabellen?(?!\p{L})|(?<!\p{L})excel(?:[- ]?(?:datei(?:en)?|listen?))?(?!\p{L})/iu,'Tabelle',['xlsx','numbers','csv','xls','ods','xlsm']],[/(?<!\p{L})(?:präsentation(?:en)?|powerpoints?|keynotes?|folien)(?!\p{L})/iu,'Präsentation',['pptx','key','odp','ppt']],[/(?<!\p{L})word(?:[- ]?(?:datei(?:en)?|dokumente?))?(?!\p{L})/iu,'Word-Datei',['docx','doc','dotx']],[/(?<!\p{L})(?:bilde?r?|fotos?|screenshots?|bildschirmfotos?)(?!\p{L})/iu,'Bilddatei',['png','jpg','heic','jpeg','webp','gif','tiff','tif','psd']],[/(?<!\p{L})(?:videos?|filme?)(?!\p{L})/iu,'Videodatei',['mp4','mov','m4v','mkv','avi']]];
 const FUELL=/(?<!\p{L})(?:(?:an|in|mit|bei)?\s*(?:der|dem|denen|die|das|welcher|welchem|welche|was|woran)\s+ich|habe?\s+ich|hab\s+ich|habe?|hatte|war|bin|noch|schon|mal|bitte|wieder|daran|dran|datei(?:en)?|dokumente?n?|dinger?|sachen?|alles|von|vom|aus|seit|am|im|die|das|der|den|dem|meine[rmn]?|mein|eine[rmn]?|ein|namens|und|an|in|auf|es)(?!\p{L})/giu;
 /* Die Zeit aus dem Satz und was danach noch gesucht ist. null: Es ist von keiner Zeit die Rede. */
 function lies(roh,n=new Date()){const t=String(roh||'').replace(/[„“”"!?…]/g,'').replace(/[.,]+(?=\s|$)/g,(x,i,s)=>/\d/.test(s[i-1]||'')&&x[0]==='.'?'.':' ').replace(/\s+/g,' ').trim(),tat=TAT.test(t),d=tagNull(n);let z=null,m;
  for(const[re,f]of Z)if(m=t.match(re)){const r=f(m,n,d);if(!r)continue;z={von:r[0],bis:r[1],wort:r[3]?`${r[2]} ${/^(?:früh)$/i.test(r[3])?'früh':gross(r[3].toLowerCase())}`:r[2],i:m.index,l:m[0].length};break}
  if(!z&&tat)for(const[re,f]of NAH)if(m=t.match(re)){const[von,wort]=f(n);z={von,bis:new Date(+n+6e4),wort,neuestes:wort==='zuletzt',i:m.index,l:m[0].length};break}
  if(!z)return null;if(/(?<!\p{L})seit(?: dem| der)?\s*$/iu.test(t.slice(0,z.i))||/^seit\s/i.test(m[0])){z.bis=new Date(+n+6e4);z.wort='seit '+z.wort.replace(/^(?:am|im) /,'')}
  let rest=t.slice(0,z.i)+' '+t.slice(z.i+z.l);const a=ARTEN.find(v=>v[0].test(rest));if(a){z.art={name:a[1],enden:a[2]};rest=rest.replace(a[0],' ')}
  z.rest=rest.replace(new RegExp(TAT.source,'giu'),' ').replace(FUELL,' ').replace(/[,;:]/g,' ').replace(/\s+/g,' ').trim();z.tat=tat;delete z.i;delete z.l;return z}

 const ende=p=>String(p||'').split('.').at(-1).toLowerCase();
 /* l: Treffer, die neuesten zuerst. z: die Zeit, nach der gesucht wurde, sonst null. */
 async function suche(q,n){const z=lies(q,n),nurName=async()=>({l:await huelle.tu('datei.suchen',{frage:q})||[],z:null});if(!z)return nurName();if(!FENSTERWAHL.da()){if(z.rest&&!z.tat)return nurName();throw Error('Dateien nach der Zeit suchen kann erst die neue Fassung der App.')}
  const ruf=async frage=>await huelle.tu('datei.suchen',{...(frage?{frage}:{}),von:z.von.toISOString(),bis:z.bis.toISOString()})||[];let l=await ruf(z.rest);
  if(z.art){const passt=v=>z.art.enden.includes(ende(v.name));l=l.filter(passt);/* Mehr als zwanzig nennt die App nicht: Dann fragt er noch einmal genau nach der Art. */if(!l.length)l=[...new Map((await Promise.all(z.art.enden.slice(0,3).map(e=>ruf(`${z.rest} ${e}`.trim())))).flat().filter(passt).map(v=>[v.pfad,v])).values()]}
  l=[...l].sort((a,b)=>new Date(b.geaendert)-new Date(a.geaendert));/* „Bericht von gestern“ kann auch ein Name sein */if(!l.length&&z.rest&&!z.tat)return nurName();return{l,z}}
 const ORT=p=>{const o=String(p||'').split(/[\\/]/).at(-2)||'';return ORTNAME[o]||(o?`im Ordner „${nurLesen(o).slice(0,40)}“`:'')},WIE=WIN?'geändert':'geändert oder geöffnet'/* wann eine Datei nur geöffnet war, weiß der PC nicht */,wann=(v,z)=>{const d=new Date(v.geaendert);/* nur geöffnet und nicht geändert: Dann sagt die Änderungszeit nichts über diesen Tag */return isNaN(d)||z&&(d<z.von||d>=z.bis)?'':`${tagHer(d)} um ${uhr(d)} Uhr`};
 function sage({l,z},auf,{oeffne}={}){const was=z.art?.name||'Datei';if(!l.length)return z.rest?`Zu „${z.rest}“ finde ich ${z.wort} keine ${was}, die ${WIE} wurde.`:`${gross(z.wort)} wurde hier keine ${was} ${WIE}, soweit ich sehe.`;
  const L=l.slice(0,8),n=v=>`„${nurLesen(v.name)}“`;if(oeffne&&(L.length===1||z.neuestes))return auf(L[0]);
  if(L.length===1)return fragJa(`${gross(z.wort)} war es ${n(L[0])}, ${[ORT(L[0].pfad),wann(L[0],z)&&`zuletzt ${wann(L[0],z)}`].filter(Boolean).join(', ')}. Soll ich ${/pdf/i.test(was)?'es':'sie'} öffnen?`,()=>auf(L[0]),'Gut.');
  return fragWahl(`${gross(z.wort)} ${l.length>8?'waren es viele, die neuesten sind':`waren es ${DAUER.wort(L.length)}`}: ${aufzaehl(L.slice(0,4).map(n))}${L.length>4&&l.length<=8?' und weitere':''}. Welche soll ich öffnen?`,L.map(v=>[v.name,v]),auf)}

 const DING=/(?<!\p{L})(?:datei(?:en)?|dokumente?n?|pdfs?|(?:excel[- ]?)?tabellen?|excel|word|präsentation(?:en)?|powerpoint|keynote)(?!\p{L})/iu,DING2=/(?<!\p{L})(?:bild(?:er)?|fotos?|screenshots?|videos?|folien|sachen?|dinge?r?|alles|texte?)(?!\p{L})/iu,
  TU=/^(?:(?:bitte|kannst du|könntest du|mal)\s+)*(öffne|öffnen|zeige?|hole?|finde|suche?|gib|bringe?|mach)\s+(?:(?:mir|bitte|mal|noch ?mal|wieder|jetzt)\s+)*(?=\S)(.+?)(?:\s+(?:bitte|heraus|raus|her))*$/iu,
  FRAG=/^(?:an |in |mit )?(?:welche[nrms]?|was)\s+(.*?)\s*(?:habe|hab|hatte) ich\s+(.+)$/iu,WO=/^(?:wo (?:ist|liegt|finde ich|sind|liegen)|wie (?:heißt|hieß|heißen))\s+(.+)$/iu;
 function satz2(s){let m;/* „Öffne … und trag die Zahlen von gestern ein“ ist ein Auftrag und kein Dateiname */if(teilBitten(s).length>1)return undefined;const z=lies(s);if(!z)return undefined;const ding=DING.test(s),auch=ding||DING2.test(s)&&z.tat||/(?<!\p{L})(?:woran|an (?:der|dem)|was) ich(?!\p{L})/iu.test(s)&&z.tat;
  if(m=s.match(TU)){if(!auch||/^mach/i.test(m[1])&&!/\sauf$/i.test(m[2]))return undefined;return dateiSuchen(m[2].replace(/\s+auf$/i,''),{oeffne:!/^(?:such|find)/i.test(m[1])})}
  if(m=s.match(WO))return auch?dateiSuchen(m[1]):undefined;
  if(m=s.match(FRAG)){/* „Was habe ich gestern gemacht?“ meint den Tag und nicht die Dateien */if(!huelle||!ding&&(z.neuestes||!/(?<!\p{L})(?:bearbeitet|geändert|geöffnet|gespeichert|(?:he)?runtergeladen)(?!\p{L})/iu.test(s)))return undefined;return dateiSuchen(`${m[1]} ${m[2]}`)}return undefined}
 beimStart(()=>GANZES.unshift([/gestern|heute|vor(?:hin|ig|letzt|\s)|letzt|vergangen|diese|woche|monat|jahr|tag|mittwoch|sonnabend|eben|grade|kürzlich|neulich|vom|seit|im\s/i,(m,t,roh)=>{if(dialog&&dialog.art!=='entwurf')return undefined;const s=ohneAnrede(roh||t).replace(/[\s.!?…]+$/,'').trim();return s.length>180?undefined:ehrlich(()=>satz2(s))()}]));
 return{lies,suche,sage,satz:satz2}})();
