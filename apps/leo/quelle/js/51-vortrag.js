/* Vortragstrainer: hört einem Vortrag zu, ohne dazwischenzureden, und sagt danach genau drei Punkte: Tempo, Füllwörter und Pausen. Ist die Kamera an, kommt statt der Pausen der Blickkontakt (die Pausen stehen dann beim Tempo).
   Zuhören läuft über die vorhandene Mitschrift (js/11-verstand.js), aber ohne Text auf der Seite, ohne Claude und ohne etwas zu behalten.
   VORTRAG.werte(worte,blick?)  reine Rechnung: worte [{w,zeit}] mit der Zeit, zu der sie ankamen → {n,wpm,fuell,pausen,punkte:[3 Sätze]} oder null, wenn es zu kurz war
   VORTRAG.blick()              sammelt Gesichter: nimm(kopf) je Bild, ende() → Anteil der Zeit mit dem Gesicht zur Kamera, oder null */
const VORTRAG=(()=>{const H=HAENDE,BUCHSTABE=62,PAUSE=900,mittel=L=>[...L].sort((a,b)=>a-b)[L.length>>1];
 /* ---- Rechnen ---- */
 const LAUTE=/^(?:ä+h*m*|ö+h*m*|e+h*m|h+m+|m+h+m*)$/,EINZELN=new Set(['halt','quasi','sozusagen','irgendwie','eigentlich','praktisch','gewissermaßen','irgendwo','basically','literally']),PAARE=/^(?:sag ich|ich sag|sage ich|ich sage)$/;
 function fuellwoerter(W){const z=new Map,da=w=>z.set(w,(z.get(w)||0)+1);W.forEach((x,i)=>{const w=schlicht(x.w);if(LAUTE.test(w))da('äh');else if(EINZELN.has(w))da(w);else if(w==='mal'&&i>1&&PAARE.test(schlicht(W[i-2].w)+' '+schlicht(W[i-1].w)))da('sag ich mal');/* „also“ und „genau“ nur gehäuft: einzeln sind es gewöhnliche Wörter */else if(w==='also'||w==='genau')da(w)});for(const w of['also','genau'])if((z.get(w)||0)<Math.max(3,W.length/60))z.delete(w);return[...z].sort((a,b)=>b[1]-a[1])}
 function werte(roh,blick=null){const W=roh.filter(x=>/[\p{L}\d]/u.test(x.w)).sort((a,b)=>a.zeit-b.zeit||a.nr-b.nr);if(W.length<40)return null;
  /* kamen Wörter gemeinsam an, liegen sie in Wirklichkeit hintereinander; kommt fast alles in großen Schüben, sind Pausen nicht zu messen */
  let schub=0;const L=W.map((x,i)=>{let rest=0,j=i+1;for(;j<W.length&&W[j].zeit-x.zeit<40;j++)rest+=W[j].w.length+1;if(j-i>6)schub++;return{l:x.w.length,zeit:x.zeit-rest*BUCHSTABE}}),messbar=schub<W.length*.3;
  const min=Math.max(.05,(L.at(-1).zeit-L[0].zeit+L[0].l*BUCHSTABE)/6e4),wpm=Math.round(W.length/min),P=[];if(messbar)for(let i=1;i<L.length;i++){const d=L[i].zeit-L[i].l*BUCHSTABE-L[i-1].zeit;if(d>PAUSE)P.push(d)}
  const F=fuellwoerter(W),f=F.reduce((a,b)=>a+b[1],0),jeMin=P.length/min,lang=P.filter(d=>d>4e3).length,zahl=(n,e,m)=>n===1?`ein ${e}`:`${n} ${m}`;
  const tempo=`${wpm} Wörter in der Minute, ${wpm>170?'zu schnell. Nimm dir mehr Zeit.':wpm>148?'ziemlich zügig. Etwas langsamer ist leichter zu verstehen.':wpm<85?'eher langsam. Ein wenig mehr Zug hält die Leute wach.':'dem kann man gut folgen.'}`;
  const fuell=!f?'Kein einziges Füllwort gehört.':`${gross(zahl(f,'Füllwort','Füllwörter'))}, ${F.length>1||F[0][1]>1?'am häufigsten ':''}„${F[0][0]}“${F[0][1]>1&&F.length>1?` (${F[0][1]}-mal)`:''}. ${f/min>4?'Lass stattdessen eine kurze Pause.':'Das fällt kaum auf.'}`;
  const paus=!messbar?'Pausen ließen sich diesmal nicht messen.':lang>1?`${lang} Lücken über vier Sekunden. Da hat dir wohl der Faden gefehlt.`:jeMin<1.5?`${P.length?zahl(P.length,'einzige Pause','Pausen').replace('ein ','Eine '):'Keine Pause'}. Halt nach jedem Gedanken kurz inne.`:`${P.length} Pausen, gut verteilt.`;
  const schau=blick==null?'':(blick>.75?'Dein Gesicht war fast durchgehend zur Kamera gedreht.':blick>.5?'Dein Gesicht war mehr als die Hälfte der Zeit zur Kamera gedreht. Da geht noch mehr.':blick>.2?'Dein Gesicht war weniger als die Hälfte der Zeit zur Kamera gedreht. Schau öfter her.':'Du hast fast immer zur Seite geschaut. Dreh dich öfter zur Kamera.')+' Blicke nach unten erkenne ich nicht.';
  return{n:W.length,min,wpm,fuell:F,fuellwoerter:f,pausen:messbar?P.length:null,lang,blick,punkte:schau?[messbar&&jeMin<1.5?`${tempo} Mach mehr Pausen.`:tempo,fuell,schau]:[tempo,fuell,paus]}}
 /* Gemessen wird, ob das Gesicht zur Seite gedreht ist: Nase gegen die Mitte der Augen, in Augenabständen. Die ersten Bilder geben die eigene gerade Haltung vor. Ein gesenkter Kopf verschiebt die Nase kaum, darüber sagt es nichts. */
 function blick(){let gerade=[],mitte=null,her=0,alle=0;return{nimm(k,seite=4/3){if(!k){if(mitte!=null)alle++;return null}if(!k.nase||k.augen?.length<2)return null;const[a,b]=k.augen,ab=Math.hypot((a[0]-b[0])*seite,a[1]-b[1]);if(ab<.012)return null;const q=(k.nase[0]-(a[0]+b[0])/2)*seite/ab;if(mitte==null){if(Math.abs(q)<.3)gerade.push(q);if(gerade.length>=8)mitte=mittel(gerade);return null}alle++;const da=Math.abs(q-mitte)<.3;if(da)her++;return da},ende:()=>alle>=30?her/alle:null}}

 /* ---- Zuhören ---- */
 const dran=()=>mitschrift?.vortrag?mitschrift:null;
 function hoer(a,o){const v=dran();if(!v)return;let k=v.quellen.indexOf(o);if(k<0)k=v.quellen.push(o)-1;const hoch=new Map;for(const x of a){v.W.set(`${k}.${x.i}.${x.k}`,{w:x.w,zeit:x.zeit,nr:k*1e8+x.i*1e4+x.k});hoch.set(x.i,Math.max(hoch.get(x.i)??-1,x.k))}
  /* wurde der Satz kürzer verstanden, fallen die überzähligen Wörter weg */for(const[i,m]of hoch)for(let n=m+1;v.W.delete(`${k}.${i}.${n}`);n++);}
 {const alt=hoerWorte;hoerWorte=(a,o)=>{try{if(a.length)hoer(a,o)}catch(e){console.warn('Vortrag: '+e.message)}return alt(a,o)}}
 const SCHLUSS=/(?:^|[\s,.])(?:(?:der |den |mein(?:en)? |die |meine )?(?:vortrag|präsentation|rede|referat|probe) (?:ist )?(?:beenden|beendet|zu ende|fertig|stopp|ende|vorbei)|(?:ich bin )(?:jetzt )?fertig(?: mit (?:dem|meinem) vortrag)?|(?:wie war (?:ich|das|mein vortrag))|auswerten)[.!?]?\s*$/i,GANZ=/^\s*(?:fertig|stopp?|ende|das war es|das wars|das war's)[.!]?\s*$/i,DANK=/(?:danke|dank)(?: euch| ihnen)? f(?:ür|uer) (?:eure|ihre|die|deine) aufmerksamkeit[.!]?\s*$/i;
 {const alt=mitGehoert;mitGehoert=t=>{const v=dran();if(!v)return alt(t);const m=t.match(SCHLUSS)||t.match(GANZ);if(m){/* der Schlusssatz gehört nicht zum Vortrag */let n=m[0].trim().split(/\s+/).length;const L=[...v.W].sort((a,b)=>b[1].nr-a[1].nr);for(const[k]of L.slice(0,n))v.W.delete(k)}if(m||DANK.test(t))fertig()}}
 {const alt=zeigMit;zeigMit=l=>dran()?undefined:alt(l)}
 {const alt=mitschriftAus;mitschriftAus=()=>dran()?fertig():alt()}
 async function starte(kamera){if(dran())return'Ich höre schon zu.';if(mitschrift)return'Gerade läuft eine Mitschrift. Beende sie zuerst.';if(!ohrDa())return'Zum Zuhören brauche ich das Mikrofon, und das ist in dieser Ansicht nicht frei.';let b=null,zusatz='';const warDa=!!H.kamera;
  if(kamera||warDa){const r=await H.an({kopf:1});if(r==='ok'){b=blick();H.AN.kopf=(k,t,s)=>b.nimm(k,s);zusatz=' Schau zu Beginn kurz in die Kamera.'}else zusatz=' Ohne Kamera, den Blickkontakt lasse ich weg.'}
  const v=mitschrift={vortrag:true,teile:[],seit:Date.now(),W:new Map,quellen:[],blick:b,frei};setzFrei(true);insel();return`Leg los, ich höre nur zu.${zusatz} Sag am Ende: Vortrag beenden.`}
 function ende(){const v=dran();if(!v)return null;mitschrift=null;H.AN.kopf=null;if(v.blick)H.aus('kopf');setzFrei(v.frei);insel();return v}
 function auswertung(){const v=ende();if(!v)return'';const r=werte([...v.W.values()],v.blick?.ende()??null);if(!r)return'Das war zu kurz für eine Auswertung. Sprich mindestens eine halbe Minute.';notiere('Vortrag geübt','Gehör',`${r.n} Wörter`);tafel({titel:'Dein Vortrag',zeichen:'notiz',punkte:r.punkte});return r.punkte.join(' ')}
 function fertig(){if(dran())frage2('Vortrag beenden',auswertung);return''}

 /* ---- Sätze ---- */
 const SACHE='(?:vortrag|präsentation|rede|referat|ansprache|pitch)',MEIN='(?:meine[nmr]? |mein |den |dem |die |der |das |eine[nmr]? |ein )?',MIT='(?: (mit (?:der )?(?:kamera|blickkontakt)))?',START=new RegExp(`^(?:${SACHE}s?-?(?:trainer|training|coach|probe)|(?:ich (?:will|möchte|muss|würde gern)(?: mit dir)? )?${MEIN}${SACHE}(?: mit dir)? (?:üben|proben|trainieren)|(?:übe?|probe?|trainiere?)(?: mit mir)? ${MEIN}${SACHE}|(?:hör|höre?)(?: dir| mir)?(?: bei)? ${MEIN}${SACHE}(?: an| zu)?|(?:hör|höre?) mir bei(?:m)? ${MEIN}${SACHE} zu)${MIT}(?: (?:an|starten|bitte))?$`,'u');
 function befehl(roh){if(typeof roh!=='string'||roh.length>90)return;const s=schlicht(roh).replace(/(?<!\p{L})(?:bitte|mal|jetzt|leo|doch|kurz)(?!\p{L})/gu,' ').replace(/\s+/g,' ').trim(),m=s.match(START);if(dran()&&(SCHLUSS.test(' '+s)||GANZ.test(s)))return auswertung();return m?starte(!!m[1]):undefined}
 {const vor=(m,t)=>befehl(t);REGELN.unshift([/^.{4,90}$/s,vor]);vornAn++}
 LEITSTAND.wege.push(()=>dran()?[{kopf:'Vortragstrainer',text:'hört zu',stand:`${dran().W.size} Wörter`,wie:'das Zuhören',halt:()=>{ende();return true}}]:[]);
 koennen({name:'vortrag_ueben',sagt:'Hört einem Vortrag, Referat oder einer Rede zu und nennt danach drei Punkte: Tempo, Füllwörter, Pausen oder Blickkontakt. Kamera nur, wenn ausdrücklich gewünscht.',felder:{kamera:{type:'boolean'}},pflicht:[],passt:/(?:vortrag|präsentation|referat|rede|pitch).*(?:üb|prob|train|hör)|(?:üb|prob|train|hör).*(?:vortrag|präsentation|referat|rede|pitch)/i,tu:i=>starte(i.kamera===true)});
 SAGEN.splice(-1,0,['Vortrag üben',['Hör dir meinen Vortrag an','Vortrag üben mit Kamera','Vortrag beenden']]);
 return{werte,blick,starte,fertig,ende,befehl,get lauf(){return dran()}}})();
Object.assign(HOLO.hilf,{VORTRAG});
