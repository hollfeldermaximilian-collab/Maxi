/* Die Felder links und rechts (Uhr und Wetter, Kalender, Mitteilungen, das Feld oben rechts, Chat, Rechner oder die nächsten Tage) bleiben stehen, auch wenn L.E.O. etwas erklärt. Weg gehen sie nur auf Zuruf:
   „Blende die Felder aus“, „Felder weg“, „Nur das Hologramm“, „Mach das Hologramm bildschirmfüllend“, auch im selben Satz wie der Wunsch („Erzähl mir was über …, ohne die Felder“).
   Dann gehen alle, nur die Uhr bleibt allein oben rechts stehen, und das Hologramm oder das Moodboard wächst in den freien Platz: zwischen oberem Rand und Knöpfen, nie über die Uhr. Maus, Tasten und Tipp holen nichts zurück.
   Zurück kommen sie mit „Felder wieder da“ oder sobald kein Hologramm mehr steht. Wer sie ohne Hologramm wegschickt, muss sie auch selbst zurückrufen.
   „Blende die Felder beim Erklären immer aus“ gilt auf Dauer (E.felderweg), „Lass die Felder beim Erklären stehen“ nimmt es zurück.
   FELDSICHT.weg(mit) · FELDSICHT.da() · FELDSICHT.aus · FELDSICHT.satz(text) → {weg,immer,voll} oder null · FELDSICHT.zerlege(text) → {rest,b} oder null */
E.felderweg??=false;KONTOFELDER.push('felderweg');
const FELDSICHT=(()=>{const K=KERN,h=HOLO;let aus=false,allein=false,gesehen=false,seit=0,behalten=null,gelehrt=false,tippt=0,masse='';
 document.head.append(el('style',{text:`
.sk{transition:opacity .6s var(--k),transform .7s var(--k),flex-grow .6s var(--k)}#meldung{transition:left .6s var(--k)}
body[data-weit] .sk:not(.sk-voll){opacity:0;visibility:hidden;transform:scale(.985);transition:opacity .6s var(--k),transform .7s var(--k),visibility 0s .6s}
/* wer schreibt, sieht den Chat; ohne Stimme steht nur dort die Antwort */
body[data-weit]:is([data-tippt],[data-stumm]) .sk.sk-chat{opacity:1;visibility:visible;transform:none;transition:opacity .4s var(--k),transform .5s var(--k)}
/* die Meldung rückt schmal nach links oben, damit sie nicht vor dem Hologramm steht */@media(min-width:1000px){body[data-weit][data-ls] #meldung{width:300px;left:232px}body[data-weit][data-ls]:is([data-huelle=mac],[data-fenster=darwin]) #meldung{left:302px}}
@media(max-width:559px),(max-width:999px) and (min-height:561px){body[data-weit][data-ls]:not([data-form=klein]) #app{--sk:calc(100*var(--vh) - var(--oben) - var(--unten))}}
@media(min-width:560px) and (max-width:999px) and (max-height:560px){body[data-weit][data-ls] #meldung{width:min(300px,38vw);left:calc(64px + env(safe-area-inset-left,0px) + min(300px,38vw)/2)}}
@media(prefers-reduced-motion:reduce){.sk,#meldung{transition:none!important}body[data-weit] .sk{transform:none!important}}
`}));
 const steht=()=>(!!h.jetzt&&!!K.form||!!MOODBOARD.steht())&&B.form!=='klein',klar1=()=>steht()&&!!h.jetzt&&h.jetzt.form!=='wirbel',hochkant=()=>innerWidth<560||innerWidth<1000&&innerHeight>560;

 /* ---- Wie viel Raum die Form braucht: halbe Breite, nach oben, nach unten (in Vielfachen von K.r) ---- */
 let spannVon=null,spannT=0,spannW=null,spannK=0;
 function spann(){const o=h.jetzt;if(K.karte[0]>1.01||o?.karte)return{b:1.45,o:1,u:1,flach:true};const g=K.gewandelt||K.roh,/* Formen ohne eigene Punktwolke (Säulen, Kugel, Ziffern) stehen in K.ziel */O=g?.orte||K.ziel,st=g?.orte?3:4,kipp=K.zielNeig??h.neig??0,wen=g?.orte||o,alt=Date.now()-spannT;
  if(spannW&&(alt<400||spannVon===wen&&Math.abs(kipp-spannK)<.05&&(st<4||alt<1500)))return spannW;spannVon=wen;spannK=kipp;spannT=Date.now();
  const n=O.length/st,s=Math.max(1,Math.floor(n/5000)),H=g?.hell?.length===n?g.hell:null,L=[[],[],[]],c=Math.cos(kipp),e=Math.sin(kipp),/* was sich nicht drehen lässt, steht von vorn */starr=!!o?.starr,rund=!starr&&(!!g||o?.greif||o?.koerper);
  for(let i=0;i<n;i+=s){if(H&&H[i]<.05)continue;const x=O[i*st],y=O[i*st+1],z=O[i*st+2],q=Math.hypot(x,z);if(!(q<9))continue;let oben=-9,tief=-9;for(const t of rund?[q,0,-q]:[z]){const v=(c*y-e*t)*3.6/(3.6-Math.min(1.8,e*y+c*t));oben=Math.max(oben,v);tief=Math.max(tief,-v)}L[0].push(rund?q*1.03:(Math.abs(x)+(starr?.2*Math.abs(z):0))*3.6/(3.6-Math.min(1.8,z)));L[1].push(oben);L[2].push(tief)}
  if(L[0].length<40)return spannW={b:1.12,o:1.04,u:1.04};const[b,hoch,tief]=L.map(l=>l.sort((a,b)=>a-b)[Math.floor((l.length-1)*.996)]);return spannW={b:Math.max(.1,b)*1.03,o:Math.max(.05,hoch)*1.02,u:Math.max(.05,tief)*1.02}}

 /* ---- Der freie Platz ohne Felder. null: Alles bleibt wie mit Feldern. ---- */
 const lage=e=>e&&!e.hidden&&e.getClientRects().length?e.getBoundingClientRect():null;
 function platz(){if(!aus||!K.form||!seiteDa()||'q'in B||'w'in B||'wort'in B||document.querySelector('#log .karte,#tat .taste'))return null;
  const b=$('buehne'),W=$('app').offsetWidth,hoch=hochkant(),S=spann(),uhr=lage(document.querySelector('.s-uhr')),insel=lage($('insel')),zeile=$('ohrzeile'),schild=$('hschild');
  let unten=lage($('leiste'))?.top??innerHeight-20;if(zeile?.textContent.trim()&&lage(zeile))unten=Math.min(unten,lage(zeile).top);unten-=hoch?16:8;if(schild?.textContent.trim()&&!schild.classList.contains('mitte')&&lage(schild)&&+getComputedStyle(schild).opacity>.05)unten=Math.min(unten,lage(schild).top-6);
  let oben=hoch?(uhr?.bottom??56)+92:innerHeight<561?10:26;if(insel)oben=Math.max(oben,insel.bottom+8);
  /* steht doch ein Feld, weil er schreibt oder es sehen wollte, bleibt es frei */const feld=!hoch&&[...document.querySelectorAll('.sk-voll,body:is([data-tippt],[data-stumm]) .sk-chat')].map(lage).find(Boolean),rand=hoch?14:Math.max(W*.14,feld?Math.min(feld.right,W-feld.left)+18:0);
  const sohle=S.flach||h.jetzt?.rang/* unter den Säulen stehen ihre Namen */?1.1:Math.min(1.1,S.u+.13),fuss=S.flach?S.u:sohle+.17,sonst=Math.min(b.offsetWidth*.36,b.offsetHeight*.325,innerWidth<1800?250:340),passt=o=>Math.max(40,Math.min((unten-o)/(S.o+fuss),(W-2*rand)/2/S.b,hoch?1e9:sonst*(innerHeight<561?2.6:1.9))),mitte=(o,r)=>o+S.o*r+Math.max(0,unten-o-(S.o+fuss)*r)/2;
  let r=passt(oben),y=mitte(oben,r);const X=W/2+K.schub,meld=hoch?null:lage($('meldung'));/* Uhr und Meldung bleiben frei */for(const[e,stoert]of[[uhr,e=>X+S.b*r>e.left-14],[meld,e=>X-S.b*r<e.right+14&&X+S.b*r>e.left-14]])if(e&&stoert(e)&&y-S.o*r<e.bottom+8){oben=Math.max(oben,e.bottom+10);r=passt(oben);y=mitte(oben,r)}
  return{y,r,sohle,ring:Math.min(1,(W/2-5)/(1.03*r))}}
 function messen(){const P=platz(),A=K.platz;if(P&&A&&Math.abs(P.r-A.r)<A.r*.035&&Math.abs(P.y-A.y)<A.r*.03&&Math.abs(P.sohle-A.sohle)<.04)return;if(!P&&!A)return;K.platz=P;const m=(P?.r||0).toFixed();if(m!==masse){masse=m;K.masse();K.gl||!ruhig?K.male():zeichne()}}

 /* ---- Weg und wieder da ---- */
 function weg(o={}){allein=!o.gleich&&!steht();gesehen=steht();seit=Date.now();behalten=null;tippt=0;delete B.tippt;if(SEITE.offen)SEITE.gross(SEITE.offen);if(document.activeElement?.closest?.('.sk'))document.activeElement.blur();for(const e of document.querySelectorAll('.s-band,.spalte'))e.scrollTop=0;aus=true;B.weit='';SEITE.ort();messen();if(ruhig)zeichne();return true}
 function da(){if(!aus)return false;aus=allein=false;tippt=0;delete B.weit;delete B.tippt;SEITE.ort();SEITE.zeig();messen();if(ruhig)zeichne();return true}
 const ruft=()=>({zug,neu:!steht()});
 function takt(){const jetzt1=Date.now(),s=steht();
  if(stumm())B.stumm='';else delete B.stumm;
  /* „diesmal stehen lassen“ gilt, bis etwas Neues drankommt */if(behalten){if(s&&behalten.neu)behalten={zug,neu:false};else if(!behalten.neu&&zug!==behalten.zug&&h.jetzt?.form==='wirbel'||!s&&B.z==='ruhe'&&jetzt1-(behalten.ab??=jetzt1)>9e3)behalten=null;else if(s)behalten.ab=undefined}
  if(E.felderweg&&!aus&&!behalten&&klar1()&&SACHLICH.test(h.jetzt.form))weg();
  if(!aus)return;
  if(s){gesehen=true;allein=false;seit=jetzt1}else if(B.z!=='ruhe')seit=jetzt1;else if(!allein&&jetzt1-seit>(gesehen?2500:9e3))return void da();
  if(tippt){const c=SEITE.karten.chat.e;if(c.matches(':focus-within,:hover')&&(SEITE.feld.value||c.matches(':hover')||B.z!=='ruhe'||jetzt1-tippt<9e3)||SEITE.offen==='chat'||B.z!=='ruhe'){if(SEITE.feld.value||B.z!=='ruhe')tippt=jetzt1}else if(jetzt1-tippt>1500){tippt=0;delete B.tippt;if(c.contains(document.activeElement))document.activeElement.blur()}}
  messen()}
 setInterval(takt,250);addEventListener('resize',()=>{if(aus)messen()});
 /* der Knopf „Schreiben“ geht immer */{const alt=SEITE.schreib;SEITE.schreib=()=>{if(aus){B.tippt='';tippt=Date.now();void document.body.offsetWidth}alt();if(aus)messen()};SEITE.feld.addEventListener('input',()=>{if(tippt)tippt=Date.now()})}

 /* ---- Was gemeint ist. Jedes Wort muss passen, sonst geht der Satz an andere. ---- */
 const NAMEN='(?:chat|kalender|aufgaben|wetter|uhr|rechner|pc|mac|(?:die )?nächsten tage|mitteilungen|heute wichtig|(?:das )?feld oben rechts)',
  WEG=/^(?:aus|weg|raus|ohne|ausgeblendet|ausblende[nt]|ausblendest|wegblenden|wegmach(?:en|st)|ausmach(?:en|st)|ausschalten|abschalten|wegnehm(?:en|e)|wegnimmst|wegräum(?:en|st)|verschwinde[nt]?|versteck(?:e|en|st|t)?|verbirg|verbergen|entfern(?:e|en|st|t)?|beiseite|stören)$/,
  DA=/^(?:wieder|ein|an|da|her|hin|drin|zurück|sichtbar|einblende[nt]|einblendest|anzeig(?:en|st|t)|zeig(?:e|en|st|t)?|zurückhol(?:en|st|e)|zurückbringen|herhol(?:en|st)|hol(?:e|en|st)?|sehen|seh|stehen|stehenlassen|stehenbleiben|dalassen|anlassen|bleiben|behalt(?:e|en)?|brauch(?:e|en|st)?|anmachen|anschalten|einschalten)$/,
  NEIN=/^(?:nicht|kein|keine|nie|niemals)$/,IMMER=/^(?:immer|künftig|zukünftig|dauerhaft|grundsätzlich|standardmäßig|generell|jedesmal|nie|niemals|erkl)$/,
  FUELL=/^(?:bitte|mal|jetzt|doch|dann|einfach|kurz|schnell|eben|gerade|gleich|mir|uns|mich|alle|diese|die|der|das|den|dem|meine|deine|ganzen?|ganzer|anderen|übrigen|restlichen|ganz|komplett|auch|noch|mehr|endlich|hier|mit|sein|dabei|daneben|drumherum|ich|will|möchte|hätte|gern|gerne|dass|du|kannst|könntest|würdest|kann|könnte|man|soll|sollen|sollten|müssen|dürfen|können|sie|lieber|nur|so|wie|vorher|und|diesmal|heute|blende?|mach(?:e|st|en)?|nimm|lass|lasse|lassen|lässt|schalte?|räume?|tu|pack|fahr|klapp|bring|felder)$/;
 const norm=t=>{let s=ohneAnrede(String(t||'')).toLowerCase().replace(/[„“”",.;:!?…]/g,' ').replace(/\s+/g,' ').trim();const n=klar1()&&String(h.jetzt.daten?.name||'').toLowerCase().trim();if(n.length>2)s=s.replace(new RegExp('(?<!\\p{L})(?:(?:den|die|das|dem|der|einen?|dein\\p{L}*) )?'+n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?!\\p{L})','gu'),'hologramm');
  return s.replace(/(?<!\p{L})(?:an der seite|an den seiten|am rand|an den rändern|links und rechts|auf beiden seiten|außen ?(?:herum|rum)|auf dem bildschirm|vom bildschirm|auf der seite)(?!\p{L})/gu,' ')
   .replace(/(?<!\p{L})(?:immer )?(?:(?:beim|während des|bei) (?:erklären|erzählen|reden|sprechen|vorstellen|erklärungen)|(?:wenn|während|sobald|solange) du (?:mir |uns )?(?:gerade |mal )?(?:was |etwas |irgendwas |irgendetwas )?(?:erklärst|erzählst|vorstellst|zeigst|redest|sprichst)|(?:wenn|sobald|solange) (?:da |hier )?(?:ein|das|irgendein) hologramm (?:da )?(?:ist|steht|kommt|läuft|da ist|zu sehen ist)|bei (?:jedem |einem )?hologramm(?:en)?)(?!\p{L})/gu,' erkl ')
   .replace(/(?<!\p{L})(?:jedes mal|ab jetzt|ab sofort|von nun an|von jetzt an|in zukunft|für immer|ab heute)(?!\p{L})/gu,' immer ')
   .replace(new RegExp(`(?<!\\p{L})(?:(?:den |die |das )?${NAMEN} (?:und )?){2,}(?:den |die |das )?${NAMEN}(?!\\p{L})`,'gu'),' felder ')
   .replace(/(?<!\p{L})(?:seitenfelder|feldern|kästen|kästchen|kacheln|panels|boxen)(?!\p{L})/gu,'felder').replace(/\s+/g,' ').trim()};
 function deute(t){let s=norm(t);if(!s||s.length>150)return null;
  if(steht())s=s.replace(/(?<!\p{L})(?:alles (?:andere|übrige|drumherum|rundherum|drum ?rum|außer (?:das |dem )?hologramm)|(?:den|der) (?:ganzen? )?rest)(?!\p{L})/gu,'felder');
  const W=s.split(' ');
  if(W.includes('felder')){if(!W.every(w=>FUELL.test(w)||WEG.test(w)||DA.test(w)||NEIN.test(w)||IMMER.test(w)))return null;const a=W.some(w=>WEG.test(w)),b=W.some(w=>DA.test(w)),n=W.some(w=>NEIN.test(w));if(!a&&!b)return null;const fort=n?!a:a,diesmal=W.includes('diesmal');return{weg:fort,immer:!diesmal&&(W.some(w=>IMMER.test(w))||n&&a&&W.includes('mehr'))}}
  /* ohne das Wort „Felder“: nur, solange ein Hologramm steht. Steht ein Fenster davor, meint „es“ das Fenster, „das Hologramm“ aber weiter das Hologramm */
  if(!steht()||offenT()&&!/(?<!\p{L})hologramm(?!\p{L})/u.test(s))return null;
  s=s.replace(/(?<!\p{L})(?:bitte|mal|jetzt|doch|dann|einfach|kurz|schnell|eben|mir|uns|so|richtig|ganz|noch|lieber|gerne?)(?!\p{L})/gu,' ').replace(/(?<!\p{L})(?:bildschirmfüllend|vollbild ?modus|vollbildmodus|(?:den |dem )?(?:ganzen|gesamten|vollen|kompletten) bildschirm|volle größe|maximal(?:e größe)?|groß wie (?:möglich|es geht|geht))(?!\p{L})/gu,'vollbild').replace(/(?<!\p{L})(?:das|dein) (?=hologramm)/gu,'').replace(/\s+/g,' ').trim();
  const M='(?:mach|zeig|stell|leg|bring|schalt|setz|lass|ich will|ich möchte)e?',E1='(?:hologramm|es|ihn|sie|das)',X='(?: (?:sehen|haben|machen|zeigen|schalten|füllen|werden|ausfüllen|an|ein))?';
  if(new RegExp(`^(?:${M} )?(?:${E1} (?:soll )?)?(?:(?:im|in|auf|als|ins|aufs|über|den|dem|zum) )*vollbild${X}$`).test(s)||new RegExp(`^(?:${M} )?hologramm (?:groß|riesig|riesengroß)${X}$`).test(s))return{weg:true,voll:true};
  if(new RegExp(`^(?:${M} )?nur hologramm${X}$|^(?:${M} )?hologramm (?:allein|alleine)${X}$`).test(s))return{weg:true};
  if(aus&&/^vollbild (?:aus|beenden|weg|verlassen|zu)$|^(?:verlass|beend|schließ|mach)e? (?:das )?vollbild(?: aus| zu| weg)?$|^(?:(?:mach|stell)e? )?(?:hologramm|es|ihn|sie)(?: wieder)? (?:klein|normal|normale größe|normal groß)$|^(?:zurück )?(?:zur )?normalen? (?:ansicht|größe)$/.test(s))return{weg:false};
  return null}
 /* dieselbe Bitte als Teil eines größeren Wunsches: was übrig bleibt, geht seinen gewohnten Weg */
 const ANDERES=/(?<!\p{L})(?:fenster|video|film|youtube|spiel|programm|app|browser|foto|bild|kalender|chat|liste|aufgaben?|mitteilung\p{L}*|notiz\p{L}*|dokument|pdf|folien?|präsentation|schrift|musik|timer|uhr|nachrichten|schlagzeilen|wetter|termine?|kurs\p{L}*|diagramm|tabelle|mails?|post|einstellungen|feld)(?!\p{L})/iu,
  OHNE=/[,\s]+(?:(?:und|aber|dabei|bitte|dann|diesmal|nur|jetzt|mal)[,\s]+)*ohne (?:die|diese|meine|deine|alle|all die)\s+(?:anderen |ganzen )?(?:felder|kästen|kacheln)(?:[,\s]+(?:dabei|daneben|drumherum|bitte|an der seite))*(?=[\s.!?]*$)/iu,
  GANZGROSS=/(?<!\p{L})(?:ganz |richtig )?bildschirmfüllend(?:e[snrm]?)?(?!\p{L})|[,\s](?:im|als|in) vollbild(?=[\s.!?]*$)|[,\s](?:ganz|richtig|möglichst) groß(?=[\s.!?]*$)/iu;
 function zerlege(t){t=String(t||'').trim();if(t.length<12||t.length>230||!/feld|käst|kachel|bildschirm|vollbild|groß/i.test(t))return null;const gut=(r,b)=>{r=r.replace(/^[\s,.;]+|[\s,;]+$/g,'').replace(/\s{2,}/g,' ').replace(/\s+([.!?])$/,'$1');return b&&r.split(' ').length>1&&!deute(r)?{rest:r,b}:null};
  if(deute(t))return null;let m=t.match(OHNE);if(m)return gut(t.slice(0,m.index)+t.slice(m.index+m[0].length),{weg:true});
  for(const x of t.matchAll(/[,;.]?\s+(?:und|aber|dann|dabei)\s+(?:dann\s+|dabei\s+|bitte\s+)*|[,;.]\s+/giu)){const a=t.slice(0,x.index),c=t.slice(x.index+x[0].length);if(!/feld|käst|kachel/i.test(a+c))break;const bc=/feld|käst|kachel/i.test(c)&&deute(c);if(bc)return gut(a,bc);const ba=/feld|käst|kachel/i.test(a)&&deute(a);if(ba)return gut(c,ba)}
  if((m=t.match(GANZGROSS))&&/^(?:\S+\s+){0,3}?(?:zeig|bau|erstell|projizier|form|stell|erklär|erzähl)\p{L}*/iu.test(ohneAnrede(t))&&!ANDERES.test(t))return gut(t.slice(0,m.index)+' '+t.slice(m.index+m[0].length),{weg:true,voll:true});
  return null}

 /* ---- Ausführen ---- */
 /* der Satz galt dem, was zu sehen ist: Es bleibt stehen */const bleib=()=>{if(!h.jetzt)return;h.zug=zug;h.basis=h.davor;h.fest=true;h.sache={nr,form:h.jetzt.form};h.aktiv=Date.now();/* auch die Stichpunkte */if(WK.art)WK.zug=zug};
 const dauer=an=>{E.felderweg=!!an;sichere()};
 function tun(b){bleib();
  if(b.immer){dauer(b.weg);if(b.weg){behalten=null;if(klar1()&&!aus)weg()}else if(aus)da();return b.weg?'Gut. Beim Erklären blende ich die Felder ab jetzt aus.':'Gut. Die Felder bleiben beim Erklären stehen.'}
  if(b.voll&&offenT())fensterZu();
  if(b.weg){if(aus){if(SEITE.offen||tippt)weg();return b.voll?'Größer passt es nicht auf den Bildschirm.':'Sie sind schon weg.'}const s=steht();weg();if(b.voll)return'Jetzt hat es den ganzen Bildschirm.';if(s)return'Die Felder sind weg.';const t='Die Felder sind weg.'+(gelehrt?'':ds(' Mit „Felder wieder da“ holen Sie sie zurück.',' Mit „Felder wieder da“ holst du sie zurück.'));gelehrt=true;return t}
  if(!aus){behalten=ruft();return'Die Felder sind alle da.'}da();behalten=ruft();return'Da sind sie wieder.'}
 /* Teil eines größeren Wunsches: still erledigen */
 function still(b){if(b.immer)dauer(b.weg);if(b.weg){behalten=null;weg({gleich:true})}else{da();behalten=ruft()}}
 {const alt=versprecher;versprecher=t=>{try{const z=alt&&zerlege(t);if(z){still(z.b);t=z.rest}}catch(e){console.warn('Felder: '+e.message)}return alt(t)}}
 const WOHIN=/^(?:wo|warum|wieso|weshalb) sind (?:denn |eigentlich |jetzt )*(?:die |meine |alle )*(?:felder|kästen|kacheln)(?: (?:hin|weg|verschwunden|geblieben|jetzt|denn))*\??$/i;
 /* eine neue Bitte nimmt sonst Karte und Weltkugel weg */{const alt=holoBleibt;holoBleibt=(t,a)=>!!h.jetzt&&(!!deute(t)||aus&&WOHIN.test(ohneAnrede(String(t||''))))||alt(t,a)}
 GANZES.unshift([/^/,(m,t,roh)=>{if(dialog&&dialog.art!=='entwurf'||t.length>150)return;const s=ohneAnrede(roh||t);if(aus&&WOHIN.test(s)){bleib();da();behalten=ruft();return ds('Sie waren ausgeblendet','Du hattest sie ausgeblendet')+'. Da sind sie wieder.'}const b=deute(s);if(b)return tun(b);/* steht keines, gibt es nichts groß zu machen */return !steht()&&/^(?:(?:mach|zeig|stell)e? )?(?:bitte |mal )?(?:das |dein )?hologramm (?:bitte |mal |jetzt )?(?:bildschirmfüllend|im vollbild|ins vollbild|(?:ganz |richtig )?groß)(?: machen| zeigen)?$/i.test(s)?'Gerade steht keines da. '+ds('Sagen Sie','Sag')+' mir, was ich zeigen soll, dann füllt es den Bildschirm.':undefined}]);
 koennen({name:'felder',da:()=>seiteDa(),sagt:'Blendet die Felder der Seite (Uhr und Wetter, Kalender, Mitteilungen, Thema oben rechts, Chat, Rechner) aus oder ein. Ohne sie füllt das Hologramm den Bildschirm. Nur auf Wunsch. dauerhaft: gilt ab jetzt bei jeder Erklärung.',felder:{sichtbar:{type:'boolean'},dauerhaft:{type:'boolean'}},pflicht:['sichtbar'],passt:/(?<!\p{L})(?:felder|kästen|kacheln|vollbild|bildschirmfüllend)|(?:ganze[nrs]?|voller?) bildschirm|nur (?:noch )?das hologramm|hologramm.{0,20} groß(?!\p{L})/iu,tu:i=>tun({weg:!i.sichtbar,immer:!!i.dauerhaft})});
 SAGEN.splice(-1,0,['Felder und Hologramm',['Blende die Felder aus','Mach das Hologramm bildschirmfüllend','Felder wieder da','Erzähl mir was über den Mond, ohne die Felder','Blende die Felder beim Erklären immer aus','Lass die Felder beim Erklären stehen']]);
 return{weg,da,satz:deute,zerlege,messen,spann,get aus(){return aus},get allein(){return allein}}})();
Object.assign(HOLO.hilf,{FELDSICHT});
