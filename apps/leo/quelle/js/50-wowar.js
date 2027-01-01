/* „Wo war ich?“ und „Mach da weiter, wo ich war“.
   In den Apps sieht er alle zwei Minuten nach, was offen ist, und behält davon nur, was der Kern der App freigibt (Arbeitsstand.cs, Arbeitsstand.swift): keine Bank, keine Kennwörter, keine privaten Fenster,
   bei Nachrichten und Browsern nur den Namen des Programms. Es liegt nur in der Ablage dieses Rechners, die Titel gehen auch nicht an Claude. Abschalten, ansehen und löschen: Einstellungen, „Daten“.
   Im Browser sieht er keine Programme und behauptet das auch nicht: Dort kommt der Stand aus Chat, Projekten und Aufgaben.
   WOWAR.nimm() einmal nachsehen · WOWAR.stand() die beiden Sätze · WOWAR.oeffne() wieder öffnen · WOWAR.sitzungen */
const WOWAR=(()=>{const{kurz}=DAUER,TAKT=12e4,LUECKE=45*6e4,SITZUNGEN=3,ZEILEN=20,AUF=8,da=()=>kannHuelle('arbeit.lesen'),an=()=>da()&&E.wowar!==false,sitzungen=da()?liste('arbeitsstand',()=>zeigE()):{items:[],loesche(){},setze(){},fertig:Promise.resolve()};
 const K=e=>[e.programm,e.datei||e.adresse||e.titel||''].join('|').toLowerCase(),alt=()=>[...sitzungen.items].sort((a,b)=>b.bis-a.bis),offen=s=>(s?.l||[]).filter(e=>e.offen);
 /* „Angebot.docx - Word“ heißt für den Menschen „Angebot“ */
 const sache=e=>{let t=String(e.titel||'').replace(/^[*●\s]+/,'');for(const s of t.split(/\s+[-–—|]\s+/).slice(1))if(schlicht(e.programm).includes(schlicht(s))||schlicht(s).includes(schlicht(e.programm)))t=t.replace(new RegExp('\\s+[-–—|]\\s+'+s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'.*$'),'');t=t.replace(/\.(?:docx?|xlsx?|pptx?|pages|numbers|key|pdf|txt|md|rtf|odt|ods)$/i,'').trim();return schlicht(t)===schlicht(e.programm)?'':kurz(t,60)},
  prog=e=>e.programm.replace(/^(?:Microsoft|Google|Adobe|Mozilla)\s+/i,'').replace(/\s+(?:for|für) .*$/i,''),nenne=e=>{const s=sache(e);return s?`${prog(e)} an „${s}“`:prog(e)},wannT=z=>{const n=inTagen(new Date(z));return n===0?`um ${uhr(new Date(z))}`:n===-1?`gestern um ${uhr(new Date(z))}`:n===-2?`vorgestern um ${uhr(new Date(z))}`:`am ${new Date(z).toLocaleDateString('de-DE',{day:'numeric',month:'long'})}`};

 let lauft=null;
 function nimm(){return lauft??=(async()=>{if(!an()||E.pause||B.gast)return null;await sitzungen.fertig;const r=await huelle.tu('arbeit.lesen').catch(()=>null);if(!r||!Array.isArray(r.eintraege)||!an()||B.gast)return null;
   const n=Date.now(),L=r.eintraege.filter(e=>e?.programm).slice(0,40),v=alt()[0],neu=!v||n-v.bis>LUECKE,s=neu?{id:'s'+n,von:n,bis:n,l:[]}:{...v,l:v.l.map(e=>({...e}))};if(!L.length)return neu?null:s;
   s.bis=n;s.l.forEach(e=>e.offen=false);for(const e of L){const k=K(e);let d=s.l.find(q=>K(q)===k);if(!d)s.l.push(d={programm:e.programm,titel:e.titel||'',datei:e.datei||'',adresse:e.adresse||'',vorn:0});d.titel=e.titel||d.titel;d.offen=true;d.z=n;if(e.vorn)d.vorn=n}
   /* Heißt ein Fenster jetzt anders, ist der alte Titel kein zweites Fenster */
   s.l=s.l.sort((a,b)=>b.vorn-a.vorn||b.offen-a.offen||b.z-a.z).slice(0,ZEILEN);sitzungen.setze(s);alt().slice(SITZUNGEN).forEach(q=>sitzungen.loesche(q.id));return s})().finally(()=>lauft=null)}
 /* Welcher Stand gemeint ist: Wer gerade erst wieder angefangen hat, meint das letzte Mal */
 const gemeint=()=>{const l=alt(),j=l[0];return!j?null:Date.now()-j.bis<LUECKE&&j.bis-j.von<10*6e4&&l[1]?l[1]:j},jetzt=()=>{const j=alt()[0];return j&&Date.now()-j.bis<LUECKE?j:null},
  fehlt=s=>{const j=jetzt(),o=new Set(offen(j).map(K)),P=new Set(offen(j).map(e=>e.programm));return offen(s).filter(e=>!o.has(K(e))&&(e.datei||e.adresse||!P.has(e.programm)))},wichtig=s=>[...s.l].filter(e=>e.vorn).sort((a,b)=>b.vorn-a.vorn);

 /* ---- ohne Programme: Chat, Projekte, Aufgaben ---- */
 const LEER=/^(?:hey|hallo|hi|moin|guten \p{L}+|danke\p{L}*|ja|nein|ok\p{L}*|stopp?|weiter|\(|\/|was (?:machst|läuft)|(?:leo[, ]+)?wo war|mach (?:da|dort) weiter|wie (?:spät|wird das wetter))/iu;
 function ausChat(ab=''){const z=[...chat.zeilen()].reverse().find(z=>z.i?.trim().length>7&&!LEER.test(z.i.trim())&&!geheimnis(z.i)),p=projekteL().filter(p=>p.schritt).sort((a,b)=>(b.zeit||0)-(a.zeit||0))[0],V=prioritaeten().filter(e=>!/ \([^)]*\)$/.test(e.text)),t=[];
  if(z)t.push(`Zuletzt ging es ${wannT(z.t)} um „${kurz(z.i.trim().replace(/[.!?]+$/,''),80)}“.`);
  if(p)t.push(`Im Projekt „${p.name}“ steht als Nächstes „${kurz(p.schritt.replace(/\.$/,''),70)}“ an.`);else if(V[0])t.push(`Als Nächstes steht „${kurz(V[0].text,70)}“ an${V[0].d?', '+sagTag(V[0].d):''}.`);
  return t.length?[ab,...t].filter(Boolean).join(' '):''}
 const NICHTS=()=>da()?an()?'Davon habe ich noch nichts gemerkt. Ich sehe alle zwei Minuten nach, was offen ist.':'Das Merken ist ausgeschaltet. „Merk dir, wo ich war“ schaltet es ein.':'Dazu finde ich hier noch nichts, weder im Chat noch bei Projekten und Aufgaben.';

 /* ---- der Stand in zwei Sätzen ---- */
 async function stand(){if(!da())return ausChat()||NICHTS();await sitzungen.fertig;if(an())await nimm();const s=gemeint();if(!s)return ausChat(an()?'':'')||NICHTS();
  const W=wichtig(s),a=W[0]||offen(s)[0],b=W.find(e=>e!==a&&sache(e)&&e.programm+sache(e)!==a?.programm+sache(a));if(!a)return ausChat()||NICHTS();const alt1=s!==jetzt()||Date.now()-s.bis>LUECKE,F=fehlt(s),S=`Zuletzt warst du ${alt1?wannT(s.bis)+' ':''}in ${nenne(a)}${b?`, davor in ${nenne(b)}`:''}.`;
  if(F.length)return fragJa(`${S} Soll ich ${F.length===1?`${kurzName(F[0])} wieder öffnen`:`das und was sonst offen war wieder öffnen`}?`,()=>oeffneL(F),'Gut, dann nicht.');
  const O=[...new Set(offen(s).filter(e=>e!==a&&e!==b).map(prog))].filter(n=>n!==prog(a)&&(!b||n!==prog(b))).slice(0,3);return`${S}${O.length?` Offen ${O.length>1?'sind':'ist'} außerdem ${aufzaehl(O)}.`:''}`}
 const kurzName=e=>sache(e)?`„${sache(e)}“`:prog(e);
 async function oeffneL(F){const l=[...F].sort((a,b)=>b.vorn-a.vorn).slice(0,AUF),gut=[],nein=[];/* von hinten, damit am Ende vorn liegt, woran er zuletzt saß */
  for(const e of l.slice().reverse()){try{await(e.datei?huelle.tu('datei.oeffnen',{pfad:e.datei}):e.adresse?huelle.tu('adresse.oeffnen',{url:e.adresse}):huelle.tu('programm.oeffnen',{name:e.programm}));gut.unshift(e)}catch{nein.unshift(e)}}
  if(gut.length)notiere('Wieder geöffnet: '+kurz(aufzaehl(gut.map(kurzName)),160),'Weiterarbeiten','geöffnet');const t=[];if(gut.length)t.push(`${aufzaehl([...gut.slice(0,3).map(kurzName),...(gut.length>3?[`${gut.length-3} weitere`]:[])])} ${gut.length>1?'sind':'ist'} wieder offen.`);if(nein.length)t.push(`Nicht öffnen konnte ich ${aufzaehl(nein.map(kurzName))}.`);if(F.length>AUF)t.push(`Mehr als ${AUF} auf einmal öffne ich nicht.`);return t.join(' ')}
 async function oeffne(){if(!da())return ausChat()||NICHTS();await sitzungen.fertig;if(an())await nimm();const s=gemeint();if(!s)return ausChat()||NICHTS();const F=fehlt(s),a=wichtig(s)[0],Z=a?` Zuletzt warst du in ${nenne(a)}.`:'';if(!F.length)return`Es ist noch alles offen.${Z}`;
  return freigabe('programme',{satz:`${zaehl(F.length,'Sache','Sachen')} wieder öffnen: ${aufzaehl(F.slice(0,5).map(kurzName))}?`,tun:async()=>{const t=await oeffneL(F);return/wieder offen/.test(t)?t+Z:t}})}

 /* ---- Schalter, ansehen, löschen ---- */
 function schalter(x){if(!da())return'Hier im Browser sehe ich keine Programme und merke mir auch keine. Das gibt es nur in der App auf dem Rechner.';E.wowar=x;sichere();zeigE();if(x){nimm();return`Gut. Ich merke mir auf diesem ${RECHNER}, was offen war.`}const n=sitzungen.items.length;return`Gut, das merke ich mir nicht mehr.${n?' Was schon da ist, bleibt, bis du „Vergiss, wo ich war“ sagst.':''}`}
 function vergiss(){if(!sitzungen.items.length)return'Dazu ist nichts gespeichert.';sitzungen.items.slice().forEach(s=>sitzungen.loesche(s.id));notiere('Gemerkte Programme und Fenster gelöscht','Löschen','erledigt');zeigE();return'Vergessen. '+(an()?'Ab jetzt merke ich mir wieder, was offen ist. „Merk dir nicht mehr, wo ich war“ schaltet das ab.':'Und das Merken bleibt aus.')}
 const zeile=e=>[prog(e),[sache(e),e.adresse&&(()=>{try{return new URL(e.adresse).hostname.replace(/^www\./,'')}catch{return''}})(),e.offen?'':'geschlossen'].filter(Boolean).join(', ')||'offen'];
 function zeig(){const l=alt();if(!l.length)return NICHTS();tafel({titel:'Was offen war',zeichen:'liste',zeilen:l[0].l.slice(0,9).map(zeile),stand:wannT(l[0].bis),knoepfe:[{text:'Vergessen',tu:()=>frage('Vergiss, wo ich war')}]});return`Gemerkt sind ${zaehl(l.reduce((a,s)=>a+s.l.length,0),'Fenster','Fenster')} aus ${l.length===1?'einer Sitzung':zaehl(l.length,'Sitzung','Sitzungen')}, nur auf diesem ${RECHNER}.`}
 function zeigE(){const s=$('e-wowar'),l=$('l-wowar');if(!s)return;s.checked=an();const S=alt();l.replaceChildren(...S.flatMap(q=>[el('small',{text:gross(wannT(q.bis))}),...q.l.slice(0,8).map(e=>el('span',{text:zeile(e).join(' · ')}))]));$('weg-wowar').hidden=!S.length;l.hidden=!S.length}
 document.head.append(el('style',{text:'#l-wowar{display:grid;gap:5px;padding:4px 18px 14px;font-size:14px;color:var(--ink)}#l-wowar span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#l-wowar small{margin-top:7px;color:var(--matt);font-size:13px}#l-wowar[hidden]{display:none}'}));
 beimStart(()=>{if(!da())return;const s=el('input',{id:'e-wowar',type:'checkbox',role:'switch',on:{change:()=>toast(schalter(s.checked))}});$('ortsatz').before(el('div',{class:'gruppe'},el('label',{},el('span',{},'Wo war ich?',el('small',{text:`merkt sich nur auf diesem ${RECHNER}, welche Programme und Dateien offen waren`})),s),el('div',{id:'l-wowar'}),el('button',{id:'weg-wowar',on:{click:()=>toast(vergiss())}},el('span',{},'Gemerktes löschen'))));zeigE();
  setTimeout(nimm,2e4);setInterval(nimm,TAKT);
  /* einmal sagen, dass er es tut, und wie man es abschaltet */
  if(an())mitteile({id:'wowar-an',text:`Ich merke mir auf diesem ${RECHNER}, woran du arbeitest, damit du „Wo war ich?“ fragen kannst. Abschalten: „Merk dir nicht mehr, wo ich war“.`,quelle:'L.E.O.',still:true,neu:false})});

 const A='(?:(?:und|so|also|sag mal|bitte)[, ]+)*';
 zuerst(new RegExp(`^${A}(?:wo war ich(?: (?:gerade|eben|zuletzt|vorhin|noch|noch mal|nochmal|stehen ?geblieben|dran|beim letzten mal|bei der arbeit))*|(?:wo|womit|woran) (?:habe|hab) ich (?:zuletzt|vorhin|gerade|gestern|das letzte mal|beim letzten mal) (?:gearbeitet|aufgehört|weitergemacht)|woran (?:war|saß) ich (?:zuletzt|gerade|vorhin|gestern|eben)(?: dran)?|(?:wo|womit) (?:habe|hab) ich aufgehört|was (?:habe|hab) ich (?:zuletzt|vorhin) (?:gemacht|bearbeitet))$`,'iu'),()=>stand());
 zuerst(new RegExp(`^${A}(?:(?:mach|lass uns|arbeite)\\p{L}* (?:mal |bitte )*(?:da|dort|genau da) weiter(?:machen)?,? wo ich (?:war|aufgehört habe?|stehen ?geblieben bin|zuletzt war)|(?:öffne|mach|hol|stell)\\p{L}* (?:bitte |mal )*(?:alles|die fenster|meine fenster|meine programme|meine arbeit)(?:,? (?:was|woran|die|an dem) (?:ich )?(?:zuletzt |vorhin |gestern )?(?:offen (?:war|waren|hatte)|gearbeitet habe?|war))? wieder(?: auf| her)?|(?:öffne|mach)\\p{L}* (?:bitte |mal )*(?:alles )?wieder(?: auf)?,? was (?:ich )?(?:zuletzt |vorhin |gestern )?offen (?:war|hatte)|stell\\p{L}* (?:meinen |den )(?:letzten )?arbeitsstand wieder her)$`,'iu'),()=>oeffne());
 zuerst(/^(?:vergiss|lösch\p{L}*),? (?:bitte,? )?(?:alles,? )?(?:(?:den |meinen )?(?:letzten )?arbeitsstand|wo ich (?:zuletzt )?(?:war|gearbeitet habe?)|was (?:ich )?offen (?:war|hatte))$/iu,()=>vergiss());
 zuerst(/^(?:bitte |ab jetzt )*(?:merke? dir (?:bitte |ab jetzt )*nicht mehr,? (?:wo ich (?:war|bin)|woran ich (?:arbeite|war)|was (?:ich )?offen (?:ist|war|habe|hatte))|hör auf,? (?:dir )?zu merken,? (?:wo ich (?:war|bin)|woran ich arbeite|was offen ist))$/iu,()=>schalter(false));
 zuerst(/^(?:bitte |ab jetzt )*merke? dir(?:,? (?:bitte|ab jetzt|wieder))*,? (?:wo ich (?:war|bin)|woran ich (?:arbeite|war)|was (?:ich )?offen (?:ist|war|habe))(?: wieder)?$/iu,()=>schalter(true));
 zuerst(/^(?:zeig\p{L}*(?: mir)?(?: bitte)?,? |was hast du dir (?:darüber |davon )?gemerkt,? )(?:was (?:alles )?(?:zuletzt )?offen war|wo ich war|woran ich (?:gearbeitet habe|war)|(?:den |meinen )arbeitsstand)$/iu,()=>da()?zeig():stand());
 beimStart(()=>SAGEN.splice(-1,0,['Weiterarbeiten',['Wo war ich?','Mach da weiter, wo ich war',...(da()?['Zeig mir, was offen war','Vergiss, wo ich war','Merk dir nicht mehr, wo ich war']:[])]]));
 return{nimm,stand,oeffne,schalter,vergiss,sitzungen,sache,get an(){return an()}}})();
