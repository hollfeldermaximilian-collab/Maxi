/* L.E.O. behält den Überblick über sich selbst.
   BUCH      Aufgabenprotokoll, das einen Absturz übersteht: Was begonnen und nie beendet wurde, heißt beim nächsten Start „Ausgang unbekannt“, nie „erledigt“, und wird nie von selbst wiederholt.
              BUCH.beginne(was,art,{satz,fort}) → id · BUCH.stand(id,text) · BUCH.ende(id) · BUCH.begleite(was,art,f)
   LEITSTAND  „Was machst du gerade alles?“ und „Stoppe alles“ über jeden Weg, auf dem er arbeitet. LEITSTAND.lage() · LEITSTAND.wege.push(()=>[{…}]) für neue
   PLANER     Was von selbst wiederkommt: Routinen und Beobachtungen mit Nummer, Pause, letztem und nächstem Mal. */
const BUCH=(()=>{
 const{kurz,tagKurz}=DAUER,ICH=neueId(),L=new Map();let uhr1=0,rohr=null;
 const alle=()=>{const o=lies('offen',{});return o&&typeof o==='object'&&!Array.isArray(o)?o:{}},
  schreib=()=>{const o=alle();if(L.size)o[ICH]={z:Date.now(),L:Object.fromEntries(L)};else if(!o[ICH])return;else delete o[ICH];leg('offen',o)},
  rein=t=>geheimnis(String(t||''))?'etwas mit geheimen Angaben':kurz(gross(String(t||'').trim()),140);
 function beginne(was,art,o={}){const id=neueId();L.set(id,{was:rein(was),art,seit:Date.now(),...o});schreib();uhr1||=setInterval(()=>{if(L.size)schreib();else{clearInterval(uhr1);uhr1=0}},4e3);return id}
 const stand=(id,s)=>{const v=L.get(id);if(v&&v.stand!==s){v.stand=s;schreib()}},ende=id=>{if(L.delete(id))schreib()};
 /* f läuft wie sonst. Nur wenn es dauert, steht es so lange im Protokoll, auch der zweite Teil einer Antwort. */
 function begleite(was,art,f,o){const r=f(),mit=p=>{const id=beginne(was,art,o);return p.finally(()=>ende(id))};if(r?.then)return mit(r).then(x=>zwei(x));return zwei(r);
  function zwei(x){if(x&&typeof x==='object'&&typeof x.nach==='function'){const n=x.nach;return{...x,nach:sig=>{const p=n(sig);return p?.then?mit(p):p}}}return x}}

 /* ---- Alles, was nach außen geht, läuft durch die Freigabe: dort wird es begleitet. Der Bildschirm führt sein eigenes Buch (25-steuern). ---- */
 {const alt=freigabe,LEISE=/^(?:musik|steuern)$/;freigabe=function(art,o){if(LEISE.test(art)||typeof o?.tun!=='function')return alt(art,o);
   const s=String(satzJetzt||'').trim(),frage1=String(o.satz||'').split(/(?<=[.!?“])\s/)[0],kein=!s||JA.test(ohneAnrede(s))||s.split(' ').length<2,was=kein?frage1:ohneAnrede(s),tun=o.tun;return alt(art,{...o,tun:(...a)=>begleite(was,FREIGABEN[art]?.[0]||art,()=>tun(...a),/* nur der eine, ganze Satz ließe sich wiederholen */kein||geheimnis(s)||schlicht(laufend?.text||'')!==schlicht(s)?{}:{satz:kurz(ohneAnrede(s),300)})})}}

 /* ---- Der nächste Start: Wer steht noch da, obwohl ihn niemand mehr ausführt? ---- */
 const unklar=()=>lies('unklar',[]).filter(v=>Date.now()-v.bis<14*864e5),merke=l=>leg('unklar',l.slice(-12)),namen=l=>aufzaehl(l.slice(0,4).map(v=>`„${v.was}“${v.stand?`, bei ${v.stand}`:''}`))+(l.length>4?` und ${l.length-4} weitere`:'');
 function satz(l,vorn='Als ich zuletzt zuging, lief noch'){const U=l.filter(v=>!v.fort),F=l.filter(v=>v.fort),t=[];
  if(U.length)t.push(`${U.length>1?vorn.replace('lief','liefen'):vorn}: ${namen(U)}. Ob das noch durchging, weiß ich nicht. ${ds('Sehen Sie','Sieh')} bitte nach, von selbst wiederhole ich nichts.`);
  if(F.length)t.push(`${U.length?'Unterbrochen wurde außerdem':'Unterbrochen wurde beim letzten Mal'} ${aufzaehl(F.slice(0,3).map(v=>`„${v.was}“`))}. ${F.length>1?'Das geht':'Es geht'} auf Zuruf weiter.`);return t.join(' ')}
 const zeig=l=>tafel({titel:'Offen geblieben',zeichen:'uhr',zeilen:l.slice(0,8).map(v=>[v.fort?'Unterbrochen':'Ausgang unbekannt',`${v.was}, ${tagKurz(v.bis)}`]),knoepfe:[{text:'Geklärt',tu:()=>frage2('Das ist geklärt',geklaert)}]});
 const geklaert=()=>{const l=unklar();if(!l.length)return'Da steht nichts mehr offen.';l.forEach(v=>notiere(v.was,v.art,'vom Nutzer geklärt'));merke([]);seitenWeg();return'Gut, dann ist das vom Tisch.'};
 /* noch einmal nur auf ausdrücklichen Wunsch, und mit dem Hinweis, dass es doppelt sein könnte */
 function nochmal(l,r=''){/* „weiter“ meint das Unterbrochene, „noch einmal“ das Unklare */const weiter=/weiter/i.test(r),v=l.findLast(v=>!!v.fort===weiter)||l.at(-1);if(!v)return;if(v.fort==='folien')return FOLIEN.weiter();if(v.fort)return bord0(v.fort);if(!v.satz)return`Den genauen Wortlaut habe ich nicht mehr. ${ds('Sagen Sie','Sag')} es bitte noch einmal.`;
  return fragJa(`„${v.was}“ ist vielleicht schon geschehen. Trotzdem noch einmal?`,()=>{merke(unklar().filter(x=>x.id!==v.id));const r=bord0(v.satz);if(r==null){offenerRest=v.satz;return''}return r},'Gut, ich lasse es.')}
 const NOCH=/^(?:(?:ja|bitte|dann|ok(?:ay)?)[,\s]+)*(?:(?:mach|versuch|probier|wiederhol|starte?)\p{L}*(?: (?:es|das|bitte|den|die|damit))*(?: (?:noch ?mal|noch einmal|erneut|weiter|von vorn))?|noch ?mal|noch einmal|weiter)$/iu,FERTIG=/^(?:(?:ja|doch|ach|das|es)[,\s]+)*(?:(?:ist |hat |war )?(?:geklärt|erledigt|durch|angekommen|geklappt|durchgegangen|ging durch|alles gut)|hat geklappt|kam an)$/iu,
  haengt=l=>thema={zeit:Date.now(),direkt:true,f:r=>NOCH.test(r)?nochmal(l,r):FERTIG.test(r)?geklaert():undefined};
 function melde(T){const l=T.map(v=>({...v,id:neueId()}));merke([...unklar(),...l]);for(const v of l)notiere(v.was,v.art,v.fort?'unterbrochen':'Ausgang unbekannt');const s=satz(l);mitteile({id:'offen-'+l[0].id,text:s,quelle:'Offen geblieben',rang:2,still:true});
  const los=(n=0)=>{if(auftaktOffen()&&n<80)return void setTimeout(los,500,n+1);ansage(s,()=>{zeig(l);haengt(l)})};los()}
 function auskunft(){const l=unklar();if(!l.length)return'Davon weiß ich nichts. Was ich begonnen habe, habe ich auch zu Ende gebracht oder abgebrochen.';zeig(l);haengt(l);return satz(l,'Beim letzten Mal lief noch')}
 /* Andere offene Fenster melden sich auf Zuruf; wer schweigt und keinen Takt mehr zeigt, ist weg */
 function sieh(){const lebt=new Set([ICH]);try{rohr=new BroadcastChannel('leo-offen');rohr.onmessage=({data:d})=>{if(d?.wer)rohr.postMessage({da:ICH});else if(d?.da)lebt.add(d.da)}}catch{rohr=null}
  const vor=alle(),fremd=Object.keys(vor).filter(k=>k!==ICH);if(!fremd.length)return;const ruf=()=>rohr?.postMessage({wer:1}),pruef=(streng)=>{const o=alle(),T=[];let offen=false;for(const k of fremd){const v=o[k];if(!v)continue;if(lebt.has(k))continue;if(v.z!==vor[k].z){vor[k]=v;offen=true;continue}if(!rohr&&Date.now()-v.z<2e4||!streng){offen=true;continue}delete o[k];for(const x of Object.values(v.L||{}))T.push({...x,bis:v.z})}
   if(T.length){leg('offen',o);melde(T.sort((a,b)=>a.seit-b.seit))}if(offen)setTimeout(()=>pruef(true),rohr?5e3:21e3)};ruf();setTimeout(ruf,700);setTimeout(()=>pruef(!!rohr),1600)}
 beimStart(()=>setTimeout(sieh,300));
 return{beginne,stand,ende,begleite,unklar,auskunft,geklaert,laufend:()=>[...L.values()]}})();

/* ================= Leitstand ================= */
const LEITSTAND=(()=>{
 const{kurz,wort}=DAUER,name=(t,n=60)=>`„${kurz(String(t||'').replace(/[„“”]/g,''),n)}“`,satz1=t=>ohneAnrede(ohneRuf(String(t||'').trim())).replace(/[\s.,!?…]+$/,'').replace(/\s+/g,' ').trim(),ja=(re,k)=>re.test(k);
 const F='(?:(?:gerade|jetzt|denn|eigentlich|im moment|momentan|zurzeit|aktuell|alles|noch|so|grad|da)\\s*)*',
  FRAGE=new RegExp(`^(?:(?:und|sag mal|okay|also)[,\\s]+)*(?:(?:was|woran|an was) (?:machst|tust|arbeitest|erledigst|bearbeitest) du ${F}|was (?:läuft|laufen|passiert) (?=.*alles)${F}(?:bei dir|im hintergrund|nebenbei)?\\s*|was hast du ${F}(?:zu tun|in arbeit|am laufen)|(?:zeige?|nenne?|sag) (?:mir )?(?:mal |bitte )*(?:alle |deine |die )+(?:laufenden |offenen |aktuellen |aktiven )+(?:arbeiten|aufgaben|aufträge|vorgänge|sachen|dinge)(?: an)?|(?:welche|was für) (?:arbeiten|aufgaben|aufträge|vorgänge) (?:laufen|hast du) ${F}|(?:zeige?(?: mir)? )?(?:eine |die |deine )?übersicht(?: über)?(?: (?:alle|deine|die|laufende\\w*|offene\\w*))* ?(?:arbeiten|aufgaben|aufträge|vorgänge)|(?:bist du|hast du) ${F}(?:beschäftigt|viel zu tun)|was ist ${F}(?:in arbeit|in der warteschlange)|was wartet ${F}|(?:zeige?(?: mir)? )?(?:die |deine )?warteschlange)$`,'i'),
  /* ohne „alles“ meint die Frage ebenso gut ein Gespräch: Dann zählt sie nur, wenn wirklich etwas läuft */BLOSS=/^(?:(?:und|sag mal|okay|also)[,\s]+)*was (?:machst|tust) du (?!.*(?:alles|noch|im moment|momentan|zurzeit|aktuell))/i,
  STOPP1=/^(?:(?:bitte|leo|jetzt|sofort|okay|nein)[,\s]+)*(?:stopp?(?:e|en)?(?: (?:bitte|jetzt|sofort|mal))* (?:alles|alle (?:deine |laufenden )*(?:arbeiten|aufgaben|aufträge|vorgänge|sachen|abläufe))|not-?\s?aus|alles (?:stopp?(?:en)?|anhalten|abbrechen|aus|beenden)|halte? (?:bitte |sofort |jetzt )*alles an|(?:brich|breche?) (?:bitte |sofort |jetzt )*(?:alles|alle (?:deine |laufenden )*(?:arbeiten|aufgaben|aufträge|vorgänge)) ab|(?:beende?|unterbrich) (?:bitte |sofort |jetzt )*(?:alles|alle (?:deine |laufenden )*(?:arbeiten|aufgaben|aufträge|vorgänge))|(?:hör|höre) (?:bitte |sofort |jetzt )*mit allem auf|lass (?:sofort |jetzt )*alles (?:stehen|sein|liegen)(?: und liegen)?)(?:[,\s]+(?:bitte|jetzt|sofort|leo|was du (?:gerade )?(?:machst|tust)))*$/i;
 const istStopp=t=>ja(STOPP1,satz1(t)),istFrage=t=>ja(FRAGE,satz1(t));

 /* ---- Jeder Weg nennt sich selbst: kopf, text, stand (nur Tatsächliches), wie (im Satz), halt(), weiter() ---- */
 const wege=[
  ()=>{if(!STEUER.laeuft())return[];const L=STEUER.ziel();return[{kopf:'Bildschirm',text:L.auftrag,stand:L.getan.at(-1)?gross(L.getan.at(-1)):'sieht hin',wie:`am Bildschirm ${name(L.auftrag)}`,vorn:true,halt:()=>STEUER.stopp('stopp')}]},
  ()=>ZEIGEN.laeuft()?[{kopf:'Zeigen',text:`Ich zeige ${ds('Ihnen','dir')} etwas auf dem Bildschirm`,stand:'',wie:'das Zeigen auf dem Bildschirm',halt:()=>ZEIGEN.aus()}]:[],
  ()=>{const A=ABLAEUFE.laeuft,W=ABLAEUFE.wartet,o=[];if(A)o.push({kopf:'Ablauf',text:A.name,stand:`Schritt ${A.i} von ${A.n}`,wie:`der Ablauf ${name(A.name)}`,vorn:true,halt:()=>{ABLAEUFE.halt();haltV()}});if(W&&dialog===W.d)o.push({kopf:'Ablauf',text:W.A.name,stand:`wartet auf ${ds('Ihre','deine')} Antwort, Schritt ${W.i} von ${W.A.schritte.length}`,wie:`der Ablauf ${name(W.A.name)}`,halt:()=>ABLAEUFE.halt()});return o},
  ()=>FORSCHER.laeuft?(a=>a?[{kopf:'Recherche',text:a.frage,stand:a.runden?.length?`Runde ${a.runden.length}, ${zaehl(a.funde.length,'Fund','Funde')}`:'plant',wie:`die Recherche ${name(a.frage)}`,halt:()=>FORSCHER.abbrechen(),weiter:()=>FORSCHER.weiter(FORSCHER.akten.items.find(x=>x.id===a.id))}]:[])(FORSCHER.akten.items.find(a=>a.id===FORSCHER.laeuft.id)):[],
  ()=>UMGANG.laufendA().map(a=>({kopf:'Auftrag',text:a.text,stand:a.schritte.length?`${a.schritte.filter(s=>s.stand==='fertig').length} von ${a.schritte.length} Schritten`:'plant',wie:`der Auftrag ${name(a.text)}`,halt:()=>UMGANG.brichAb(a.id),weiter:()=>UMGANG.weiterA(UMGANG.auftraege.items.find(x=>x.id===a.id))})),
  ()=>HOLO.bau&&HOLO.baut?[{kopf:'Hologramm',text:HOLO.baut,stand:'formt sich',wie:`das Hologramm ${name(HOLO.baut)}`,halt:()=>{HOLO.bau?.abort();HOLO.bau=null;HOLO.baut='';if(HOLO.jetzt?.form==='wirbel')holoWeg()}}]:[],
  ()=>{const G=FUEHRUNG.jetzt;return G&&FUEHRUNG.steht()&&G.stand==='laeuft'?[{kopf:'Vorführung',text:G.thema,stand:'läuft',wie:`die Vorführung ${name(G.thema)}`,halt:()=>{G.stand='haelt';mundZu()}}]:[]},
  ()=>{const A=NACHRICHTEN.jetzt;return A?.stand==='laeuft'?[{kopf:'Nachrichten',text:'Schlagzeilen vorlesen',stand:'liest',wie:'das Vorlesen der Nachrichten',halt:()=>{A.stand='haelt'}}]:[]},
  ()=>{const l=HELFER.post?.l,z=HELFER.post?.zeit||0,rest=l?.filter(q=>!q.dran&&(/^(?:bereit|frage)$/.test(q.stand)||q.stand==='an'&&q.text)).length||0;return l&&rest&&dialog&&Date.now()-z<9e5?[{kopf:'Post',text:'Mails durchgehen',stand:`noch ${rest}, wartet auf ${ds('Ihre','deine')} Antwort`,wie:'das Durchgehen der Post',halt:()=>{HELFER.post=null}}]:[]},
  ()=>WERFER.clipLauf?[{kopf:'Aufnahme',text:'Clip vom Hologramm',stand:'nimmt auf',wie:'die Aufnahme',halt:()=>{const C=WERFER.clipLauf;if(C){C.weg=1;C.ende()}}}]:[],
  ()=>dolmetsch?[{kopf:'Dolmetscher',text:`Deutsch und ${SPRACHEN[dolmetsch.b]?.[0]||''}`,stand:'hört zu',wie:'der Dolmetscher',halt:()=>dolmetschAus()}]:[],
  ()=>DIKTIER.laeuft?[{kopf:'Diktat',text:'Ich tippe mit, in '+DIKTIER.stand.programm,stand:zaehl(DIKTIER.stand.zahl,'Wort','Wörter'),wie:'das Diktat',halt:()=>DIKTIER.schluss()}]:[],
  ()=>mitschrift&&!mitschrift.diktat?[{kopf:'Mitschrift',text:'Ich schreibe mit',stand:zaehl(mitschrift.teile.length,'Satz','Sätze'),wie:'die Mitschrift',/* das Gehörte bleibt, nur zusammengefasst wird es nicht von selbst */halt:()=>{const t=mitschrift?.teile.join('. ')||'';mitschrift=null;insel();if(t)gedaechtnis.setze({text:kurz('Mitschrift: '+t,1800),sicher:true,wie:'gesagt'})}}]:[],
  ()=>FOLIEN.laeuft?[{kopf:'Folien',text:FOLIEN.laeuft.titel||'Präsentation',stand:FOLIEN.laeuft.stand,wie:'die Folien',halt:()=>FOLIEN.halt(),weiter:()=>FOLIEN.weiter()}]:[],
  ()=>{const L=laufend;return wasLaeuft()&&L.text&&!imWerkzeug()&&!STEUER.laeuft()&&!ABLAEUFE.laeuft&&!istFrage(L.text)&&!istStopp(L.text)?[{kopf:'Antwort',text:L.text,stand:'denkt nach',wie:`die Antwort auf ${name(L.text)}`,vorn:true,halt:()=>haltV()}]:[]},
  ()=>dialog&&!/^(?:alarm)$/.test(dialog.art)&&!(ABLAEUFE.wartet&&dialog===ABLAEUFE.wartet.d)&&!HELFER.post?[{kopf:'Rückfrage',text:dialog.art==='entwurf'?'Ein Entwurf liegt bereit':dialog.frage||`Eine Frage an ${ds('Sie','dich')}`,stand:`wartet auf ${ds('Sie','dich')}`,wie:dialog.art==='entwurf'?'ein Entwurf':`eine Rückfrage an ${ds('Sie','dich')}`,warte:true,halt:()=>{dialog=null}}]:[],
  /* was später von selbst kommt */
  ()=>UMGANG.wartendA().map((a,i)=>({kopf:'Auftrag',text:a.text,stand:`wartet, ${i+1}. an der Reihe`,wie:`der Auftrag ${name(a.text)}`,warte:true,halt:()=>UMGANG.brichAb(a.id),weiter:()=>UMGANG.weiterA(UMGANG.auftraege.items.find(x=>x.id===a.id))})),
  ()=>FORSCHER.schlange().map(a=>({kopf:'Recherche',text:a.frage,stand:'wartet auf die laufende',wie:`die Recherche ${name(a.frage)}`,warte:true,halt:()=>FORSCHER.streiche(a),weiter:()=>FORSCHER.weiter(FORSCHER.akten.items.find(x=>x.id===a.id))})),
  ()=>WACHE.laeuft?[{kopf:'Beobachtung',text:WACHE.laeuft.text,stand:'sieht gerade nach',wie:`das Nachsehen zu ${name(WACHE.laeuft.text)}`,halt:()=>WACHE.halt()}]:[],
  ()=>PLANER.beob().map(w=>({kopf:'Beobachtung',text:w.text,stand:PLANER.wannB(w),still:'beobachtung'})),
  ()=>POSTWACHE.offen().map(w=>({kopf:'Postfach',text:POSTWACHE.text(w),stand:POSTWACHE.geseh(w),still:'postwache'})),
  ()=>POSTFACH.warten.items.filter(w=>!w.fertig).map(w=>({kopf:'Antwort',text:`von ${w.wer}`,stand:'Frist '+DAUER.tagKurz(w.bis),still:'antwort'})),
  ()=>PLANER.rout().map(r=>({kopf:'Routine',text:r.text,stand:PLANER.wannR(r),still:'routine'})),
  ()=>PREISE.wuensche.items.filter(w=>w.ziel&&!w.aus).map(w=>({kopf:'Preis',text:w.name||w.text||w.id,stand:'wird beobachtet',still:'preis'})),
  ()=>BOERSE.alarme.items.filter(a=>!a.aus).map(a=>({kopf:'Kursalarm',text:a.n||a.s,stand:'wird beobachtet',still:'kurs'})),
  ()=>PLANE().filter(r=>r.faellig>Date.now()).map(r=>({kopf:r.ruf?'Anruf':'Nachricht',text:r.text,stand:wannSatz(new Date(r.faellig)),still:'vorgemerkt'}))];
 function lage(){const l=wege.flatMap(f=>{try{return f()||[]}catch(e){console.error(e);return[]}});return{an:l.filter(v=>!v.warte&&!v.still),warte:l.filter(v=>v.warte),still:l.filter(v=>v.still)}}
 /* „zwei Aufträge im Hintergrund“ statt zweimal derselbe Satz */
 const MEHR={Auftrag:'Aufträge im Hintergrund',Recherche:'Recherchen'},reihe=l=>{const g={},o=[];for(const v of l)(g[v.kopf]??=[]).push(v);for(const[k,a]of Object.entries(g))o.push(a.length>1&&MEHR[k]?`${wort(a.length)} ${MEHR[k]}`:a.map(v=>v.wie));return o.flat()};
 const STILL={postwache:['eine Überwachung im Postfach','Überwachungen im Postfach'],antwort:['eine erwartete Antwort','erwartete Antworten'],beobachtung:['eine Beobachtung','Beobachtungen'],routine:['eine Routine','Routinen'],preis:['ein Preiswecker','Preiswecker'],kurs:['ein Kursalarm','Kursalarme'],vorgemerkt:['eine vorgemerkte Nachricht','vorgemerkte Nachrichten oder Anrufe']},
  stillSatz=l=>{const n={};for(const v of l)n[v.still]=(n[v.still]||0)+1;return aufzaehl(Object.entries(n).map(([k,z])=>z===1?STILL[k][0]:`${wort(z)} ${STILL[k][1]}`))};
 function satz(S){const t=[],A=reihe(S.an),W=reihe(S.warte);if(E.pause)t.push(`Alles ruht, bis ${ds('Sie','du')} „weiter“ ${ds('sagen','sagst')}.`);
  t.push(A.length?`${S.an.length>1?'Gerade laufen':'Gerade läuft'}: ${aufzaehl(A.slice(0,4))}${A.length>4?` und ${wort(A.length-4)} weitere`:''}.`:'Gerade arbeite ich an nichts.');if(W.length)t.push(`${S.warte.length>1?'Es warten':'Es wartet'} ${aufzaehl(W.slice(0,4))}.`);if(S.still.length&&!E.pause)t.push(`Von selbst ${S.still.length>1?'kommen':'kommt'} ${stillSatz(S.still)}.`);return t.join(' ')}
 const zeig=S=>{const z=v=>[v.kopf,`${kurz(v.text,60)}${v.stand?', '+v.stand:''}`],l=[...S.an,...S.warte,...S.still];if(!l.length)return;tafel({titel:'Woran ich arbeite',zeichen:'liste',zeilen:l.slice(0,9).map(z),knoepfe:S.an.length||S.warte.length?[{text:'Alles anhalten',tu:()=>frage('Stoppe alles')}]:null})};
 function auskunft(k,S=lage()){if(BLOSS.test(k)&&!S.an.length&&!S.warte.length)return;zeig(S);return satz(S)}
 /* Mitten in der Arbeit gefragt: antworten, ohne sie abzubrechen. true heißt, die Frage ist damit erledigt. */
 const vornLos=()=>wasLaeuft()||STEUER.laeuft()||!!ABLAEUFE.laeuft||!!(HOLO.bau&&HOLO.baut);
 function nebenbei(t){if(!istFrage(t)||!vornLos())return false;const S=lage();if(!S.an.length)return false;zeig(S);const s=satz(S);strom?.zwischen(s);$('ansage').textContent=s;if(stumm())toast(kurz(s,140));return true}

 /* ---- „Stoppe alles“ ---- */
 /* Kommt der Satz über das Gespräch, hat der Satzwechsel das Vorige schon abgebrochen. Ein weiteres halt() würde nur die eigene Antwort verschlucken: So blieb „Alles angehalten“ bisher stumm. */
 let vorher=null,gehalten=[];const imSatz=()=>imWerkzeug()||!!laufend&&laufend.nr===nr&&!laufend.fertig&&istStopp(laufend.text),haltV=()=>{if(!imSatz())halt()};
 notaus=function(){const S=vorher&&Date.now()-vorher.zeit<2500?vorher.S:lage();vorher=null;const aussen=BUCH.laufend().filter(v=>!v.fort&&!/^(?:Bildschirm|Ablauf)$/.test(v.art)),weg=[...S.an,...S.warte],nein=[];gehalten=weg.filter(v=>v.weiter);/* zuerst, damit nichts Wartendes nachrückt */E.pause=true;
  for(const v of weg)try{v.halt?.()}catch(e){console.error(e)}
  haltV();setzFrei(false);wachAus();alarmAus();sichere();/* nachsehen statt behaupten: Was jetzt noch läuft, hat nicht gehalten */const rest=lage();for(const v of[...rest.an,...rest.warte])nein.push(v);if(nein.length)gehalten=gehalten.filter(g=>!nein.some(n=>n.wie===g.wie));
  const gut=reihe(weg.filter(v=>!nein.some(n=>n.wie===v.wie))),t=[];seitenWeg();
  t.push(gut.length?`Angehalten: ${aufzaehl(gut.slice(0,5))}${gut.length>5?` und ${wort(gut.length-5)} weitere`:''}.`:'Es lief gerade nichts.');if(nein.length)t.push(`Nicht anhalten konnte ich ${aufzaehl(reihe(nein))}.`);
  if(aussen.length)t.push(`Schon unterwegs und nicht zurückzuholen: ${aufzaehl(aussen.slice(0,3).map(v=>name(v.was)))}.`);
  t.push(`${rest.still.length?`${gross(stillSatz(rest.still))} ${rest.still.length>1?'ruhen':'ruht'}`:'Auch Routinen und Beobachtungen ruhen'}, bis ${ds('Sie','du')} „weiter“ ${ds('sagen','sagst')}.`);
  const uhren=erinnerungen.items.filter(r=>/^(?:timer|wecker)$/.test(r.art)&&!r.pausiert&&r.faellig>Date.now());if(uhren.length)t.push(uhren.length>1?'Timer und Wecker laufen weiter.':`Der ${gross(uhren[0].art)} läuft weiter.`);
  notiere(gut.length?'Angehalten: '+kurz(aufzaehl(gut),180):'Nichts lief','Stopp','erledigt');zeigListen();return t.join(' ')};
 function fort(){weitermachen();const G=gehalten;gehalten=[];insel();if(!G.length)return'Es geht weiter.';return fragJa(`Es geht weiter. ${gross(aufzaehl(reihe(G)))} ${G.length>1?'habe ich angehalten. Auch die':'habe ich angehalten. Auch das'} wieder aufnehmen?`,()=>{const l=G.map(g=>{try{return g.weiter()}catch{return''}});return l.length>1?'Gut, ich mache dort weiter, wo ich war.':l[0]||'Gut, ich mache weiter.'},'Gut, das bleibt liegen.')}

 /* ---- „Mach erst … fertig“ ---- */
 const ERST=/^(?:mach|erledige?|bring|beende?)\p{L}* (?:bitte |mal )*(?:erst|zuerst|zunächst) (?:einmal |mal )?(?:den |die |das |mit dem |mit der )?(.*?)\s*(?:fertig|zu ende|weiter)?$/iu;
 function erst(k){const m=k.match(ERST);if(!m||!UMGANG.laufendA().length&&!UMGANG.wartendA().length)return;const q=m[1].replace(/^(?:auftrag|recherche|aufgabe)\s*(?:über|zu[mr]?|mit|von|nach)?\s*/iu,'').trim(),l=[...UMGANG.laufendA(),...UMGANG.wartendA()],z={ersten:0,erste:0,zweiten:1,zweite:1,dritten:2,dritte:2}[q.split(' ')[0].toLowerCase()],a=z!=null?l[z]:q?[...l].map(v=>[DAUER.gleich(v.text,q),v]).sort((x,y)=>y[0]-x[0]).filter(x=>x[0]>.4)[0]?.[1]:l.length===1?l[0]:null;
  if(!a)return/auftrag|recherche|aufgabe/iu.test(k)?fragWahl('Welchen zuerst?',l.map(v=>[kurz(v.text,60),v]),v=>UMGANG.zuerst(v)):undefined;return UMGANG.zuerst(a)}

 function satzVon(t,roh){const k=satz1(roh||t);if(istStopp(k))return notaus();if(istFrage(k))return auskunft(k);
  if(E.pause&&gehalten.length&&/^(?:fortsetzen|weiter|weitermachen|mach(?:e)? (?:bitte )?weiter|es geht weiter|alles weiter|alles fortsetzen)$/i.test(k))return fort();
  if(/^(?:was (?:lief|war|läuft) (?:beim letzten mal|zuletzt|vorhin|vor dem (?:neustart|absturz|schließen))(?: noch)?(?: offen)?|was ist (?:beim letzten mal |noch )*(?:offen geblieben|unklar|liegen ?geblieben|unterbrochen worden)|was hast du (?:beim letzten mal|zuletzt|vorhin) nicht (?:fertig|geschafft|zu ende)\p{L}*(?: \p{L}+)?|ist (?:beim letzten mal )?alles durchgegangen|wurdest du unterbrochen|bei was wurdest du unterbrochen)$/iu.test(k))return BUCH.auskunft();
  return erst(k)}
 GANZES.unshift([/^/,(m,t,roh)=>satzVon(t,roh)]);zuerst(/^/,(m,t)=>{const k=satz1(t);return istStopp(k)?notaus():istFrage(k)?auskunft(k):undefined});
 /* Vor dem Satzwechsel nachsehen: Danach wäre das Vordergründige schon weg, und er könnte nicht mehr sagen, was es war */
 {const alt=frage;frage=function(text,o={}){if(o.f||typeof text!=='string'||telefonat)return alt(text,o);if(istStopp(text)){vorher={zeit:Date.now(),S:lage()};return alt(text,dolmetsch?{...o,direkt:true}:o)}if(!dialog&&nebenbei(text))return Promise.resolve();return alt(text,o)}}
 /* Claude soll es auch wissen, wenn jemand anders fragt, als die Regeln es kennen */
 beimStart(()=>{const alt=HAKEN.zeilen;HAKEN.zeilen=()=>{const S=lage(),l=[...S.an.filter(v=>v.kopf!=='Antwort'),...S.warte.filter(v=>v.kopf!=='Rückfrage')];return alt()+(l.length?`\nWORAN DU GERADE ARBEITEST: ${l.slice(0,6).map(v=>`${v.kopf} „${kurz(v.text,70)}“ (${v.stand})`).join('; ')}. „Stoppe alles“ über befehl_ausfuehren hält alles an.`:'')}});
 beimStart(()=>SAGEN.splice(-1,0,['Überblick',['Was machst du gerade alles?','Stoppe alles','Mach erst den Auftrag fertig','Was ist beim letzten Mal offen geblieben?','Welche Routinen habe ich?','Pausiere Routine 1']]));
 return{lage,satz,zeig,wege,istStopp,istFrage,nebenbei,fort,get gehalten(){return gehalten}}})();

/* ================= Planer: was von selbst wiederkommt ================= */
const PLANER=(()=>{
 const{kurz,wort,tagKurz,gleich}=DAUER,name=t=>`„${kurz(t,60)}“`,rtag=r=>`${RTAGE[r.tage]||'Täglich'} um ${r.zeit}`;
 /* Die Nummer bleibt, solange es den Eintrag gibt, und wird erst danach neu vergeben */
 const zaehle=l=>{const b=new Set();for(const v of l.items)if(v.nr&&!b.has(v.nr))b.add(v.nr);const da=new Set();for(const v of[...l.items]){if(v.nr&&!da.has(v.nr)){da.add(v.nr);continue}let n=1;while(b.has(n))n++;b.add(n);da.add(n);l.setze({...v,nr:n})}return[...l.items].sort((a,c)=>(a.nr||0)-(c.nr||0))};
 const rout=()=>zaehle(routinen),beob=()=>zaehle(WACHE.wachen).filter(w=>!w.aus);
 function dran(r){for(let i=0;i<9;i++){const d=tagAus(iso(plusTage(tagNull(),i))+'T'+r.zeit);if(+d>Date.now()&&passtTag(r.tage,d)&&!(i===0&&r.zuletzt===iso(jetzt())))return d}return null}
 const wannR=r=>{const d=dran(r);return[r.aus?'ruht':E.pause?'ruht mit allem':d?'nächstes Mal '+wannSatz(d):rtag(r),r.lief?'zuletzt '+tagKurz(r.lief):'',r.verpasst&&r.verpasst>(r.lief||0)?`${tagKurz(r.verpasst).split(' ')[0]} verpasst`:''].filter(Boolean).join(', ')},
  wannB=w=>w.ruht?'ruht':E.pause?'ruht mit allem':`sieht ${WACHE.taktT(WACHE.abstand(w))} nach${w.geprueft?', zuletzt '+tagKurz(w.geprueft):''}`;
 function zeig(){const R=rout(),W=beob();if(!R.length&&!W.length)return`Es kommt nichts von selbst wieder. ${ds('Sagen Sie','Sag')} zum Beispiel: „Jeden Morgen um sieben Lagebericht.“`;
  const eins=R.length===1&&!W.length?R[0]:null;tafel({titel:'Kommt von selbst',zeichen:'uhr',zeilen:[...R.map(r=>[`Routine ${r.nr}`,`${kurz(r.text,60)}, ${rtag(r).toLowerCase()}, ${wannR(r).replace(/(nächstes Mal \S+(?: \S+)?) um \d[\d:]*(?: Uhr)?(?: \d+)?/,'$1')}`]),...W.map(w=>[`Beobachtung ${w.nr}`,`${kurz(w.text,60)}, ${wannB(w)}`])].slice(0,10),knoepfe:eins?[{text:eins.aus?'Wieder an':'Pausieren',tu:()=>frage(`Routine ${eins.nr} ${eins.aus?'wieder an':'pausieren'}`)},{text:'Löschen',tu:()=>frage(`Lösche Routine ${eins.nr}`)}]:null});
  return[R.length?`${R.length===1?'Eine Routine':`${gross(wort(R.length))} Routinen`}: ${aufzaehl(R.slice(0,5).map(r=>`${R.length>1?`Nummer ${r.nr}, `:''}${r.text} ${rtag(r).toLowerCase()}${r.aus?', sie ruht':''}`))}.`:'',W.length?`${W.length===1?'Dazu eine Beobachtung':`Dazu ${wort(W.length)} Beobachtungen`}: ${aufzaehl(W.slice(0,4).map(w=>name(w.text)))}.`.replace(/^Dazu (.)/,(a,b)=>R.length?a:b.toUpperCase()):''].filter(Boolean).join(' ')}
 const ART='(routine|beobachtung|wiederholung|wiederkehrende\\w* (?:auftrag|aufgabe))',ZAHL={eins:1,zwei:2,drei:3,vier:4,fünf:5,sechs:6,sieben:7,acht:8,neun:9,zehn:10,erste:1,ersten:1,zweite:2,zweiten:2,dritte:3,dritten:3,vierte:4,vierten:4};
 function finde2(art,q){const B=/^beob/i.test(art),l=B?beob():rout();q=String(q||'').replace(/^(?:nummer|nr\.?|mit der nummer)\s*/i,'').replace(/[„“"]/g,'').trim();const n=/^\d+$/.test(q)?+q:ZAHL[q.toLowerCase()];if(n){const v=l.find(v=>v.nr===n);return v?{v,B}:{B,l}}
  if(!q||/^(?:die|diese|letzte)$/i.test(q))return l.length===1?{v:l[0],B}:{B,l,welche:l.length>1};const s=schlicht(q),v=l.find(v=>schlicht(v.text)===s)||l.find(v=>schlicht(v.text).includes(s)&&s.length>3)||l.map(v=>[gleich(v.text,q),v]).sort((a,b)=>b[0]-a[0]).filter(x=>x[0]>.6)[0]?.[1];return v?{v,B}:{B,l}}
 const setz=(B,v,o)=>(B?WACHE.wachen:routinen).setze({...v,...o}),wie=(B,v)=>`${B?'Beobachtung':'Routine'} ${v.nr}, ${name(v.text)}`;
 /* erst der Eintrag, dann die Tat; ohne eindeutigen Eintrag wird gefragt oder gesagt, was es gibt */
 function mit(art,q,f){const r=finde2(art,q);if(r.v)return f(r.v,r.B);if(!r.l.length)return`Es gibt keine ${r.B?'Beobachtung':'Routine'}.`;if(r.welche)return fragWahl(`Welche: ${aufzaehl(r.l.slice(0,5).map(v=>`Nummer ${v.nr}, ${kurz(v.text,40)}`))}?`,r.l.map(v=>[kurz(v.text,50),v,new RegExp(`^(?:nummer |die )?(?:${v.nr}|${Object.keys(ZAHL).filter(k=>ZAHL[k]===v.nr).join('|')||v.nr})$`,'i')]),v=>f(v,r.B));return`So eine ${r.B?'Beobachtung':'Routine'} finde ich nicht. Es gibt ${aufzaehl(r.l.slice(0,5).map(v=>`Nummer ${v.nr}, ${kurz(v.text,40)}`))}.`}
 const ruhe=(v,B)=>{if(B?v.ruht:v.aus)return`${gross(wie(B,v))} ruht schon.`;setz(B,v,B?{ruht:true}:{aus:true});notiere(v.text,B?'Beobachtung':'Routine','pausiert');zuletzt={zeit:Date.now(),rueck:()=>{setz(B,v,B?{ruht:false}:{aus:false});return'Läuft wieder.'}};return`${gross(wie(B,v))} ruht, bis ${ds('Sie','du')} sie wieder ${ds('einschalten','einschaltest')}.`},
  an=(v,B)=>{if(!(B?v.ruht:v.aus))return`${gross(wie(B,v))} läuft. ${gross(B?wannB(v):wannR(v))}.`;/* was in der Pause fällig war, holt sie nicht nach */const n={...v,...(B?{ruht:false}:{aus:false,...(v.zeit<uhr(jetzt())?{zuletzt:iso(jetzt())}:{})})};(B?WACHE.wachen:routinen).setze(n);notiere(v.text,B?'Beobachtung':'Routine','fortgesetzt');return`${gross(wie(B,v))} läuft wieder, ${B?wannB(n):wannR(n)}.`},
  weg=(v,B)=>{const l=B?WACHE.wachen:routinen;merkGeloescht(l,v);l.loesche(v.id);notiere(v.text,B?'Beobachtung':'Routine','gelöscht');seitenWeg();return`Gelöscht: ${wie(B,v)}.`};
 const RE=s=>new RegExp(`^(?:(?:bitte|und|okay|jetzt)[,\\s]+)*${s}$`,'i'),DIE='(?:die |meine |deine |den |der )?',Q='(?:\\s+(.+?))?';
 const LISTE=RE('(?:(?:welche|was für|zeige?(?: mir)?|nenne?(?: mir)?|meine|alle|deine|die|bitte)\\s+)*(?:routinen|wiederkehrende\\w* (?:aufträge|aufgaben|sachen|dinge|termine von dir)|wiederholungen|geplanten? aufträge)(?: (?:habe ich|hast du|laufen|gibt es|an|sind aktiv|kennst du|kommen von selbst))*|was (?:machst|tust|erledigst) du (?:alles )?(?:regelmäßig|von selbst|von allein|automatisch|jeden tag)(?: alles)?|was kommt (?:alles )?von selbst'),
  S=[[RE(`(?:pausiere?|unterbrich|deaktiviere?|halte?|stoppe?|setze?|schalte?|stelle?|lass) alle (?:meine |deine )?(routinen|beobachtungen)(?: (?:an|aus|ab|ruhen|pausieren))?`),m=>alleB(m[1],true)],
   [RE(`(?:aktiviere?|starte?|setze?|schalte?|lass) alle (?:meine |deine )?(routinen|beobachtungen)(?: wieder)?(?: (?:ein|fort|laufen|an))?`),m=>alleB(m[1],false)],
   [RE(`(?:pausiere?|unterbrich|deaktiviere?) ${DIE}${ART}${Q}`),m=>mit(m[1],m[2],ruhe)],
   [RE(`(?:aktiviere?|reaktiviere?) ${DIE}${ART}${Q}(?: wieder)?`),m=>mit(m[1],m[2],an)],
   [RE(`(?:setze?|schalte?|mach|stelle?|lass) ${DIE}${ART}${Q}\\s+(?:wieder )?(fort|ein|an|weiter|laufen|weiterlaufen)`),m=>mit(m[1],m[2]?.replace(/ wieder$/,''),an)],
   [RE(`(?:halte?|schalte?|stelle?|mach|lass) ${DIE}${ART}${Q}\\s+(?:an|aus|ab|ruhen|pausieren)`),m=>mit(m[1],m[2],ruhe)],
   [RE(`${DIE}${ART}${Q}\\s+(?:wieder )?(?:an|ein|aktivieren|fortsetzen|einschalten|weiter)`),m=>mit(m[1],m[2]?.replace(/ wieder$/,''),an)],
   [RE(`${DIE}${ART}${Q}\\s+(?:pausieren|pause|aus|ausschalten|anhalten|ruhen lassen)`),m=>mit(m[1],m[2],ruhe)],
   [RE(`(?:lösche?|streiche?|entferne?|vergiss|beende?|stoppe?) ${DIE}${ART}${Q}`),m=>/^(?:letzte|alle)/i.test(m[2]||'')||/^beob/i.test(m[1])&&!/\d|^(?:nummer|eins|zwei|drei|vier|fünf)/i.test(m[2]||'')&&m[2]?undefined:mit(m[1],m[2],weg)],
   [RE(`${DIE}${ART}${Q}\\s+(?:löschen|streichen|entfernen|beenden)`),m=>mit(m[1],m[2],weg)],
   [RE(`wann (?:läuft|kommt|ist|startet|war|lief) ${DIE}${ART}${Q}(?: (?:dran|das nächste mal|als nächstes|wieder|zuletzt|gelaufen))*`),m=>mit(m[1],(m[2]||'').replace(/\s*(?:dran|das nächste mal|als nächstes|wieder|zuletzt|gelaufen)$/i,''),(v,B)=>`${gross(wie(B,v))}: ${B?wannB(v):wannR(v)}.`)],
   [RE(`(?:führe?|starte?|mach|lass) ${DIE}(routine)${Q}\\s*(?:jetzt |sofort |einmal |mal )*(?:aus|durch|laufen)?(?: jetzt| sofort)?`),m=>mit(m[1],m[2]?.replace(/\s+(?:jetzt|sofort)$/i,''),v=>{routinen.setze({...v,lief:Date.now()});notiere(v.text,'Routine','von Hand gestartet');const L=HAKEN.lauf?.({art:'Routine',zu:v.id,name:v.text,erg:'von Hand gestartet'});if(FESTE.test(v.text))return festText(v.text);if(v.art)return`Das ist ${v.art==='wecker'?'ein Wecker':'eine Erinnerung'}: ${rtag(v).toLowerCase()} ${name(v.text)}.`;const r=bord0(v.text);if(r==null){L?.({erg:'von Hand gestartet, an Claude übergeben'});offenerRest=v.text;return''}L?.({antw:[r]});return r})]];
 function alleB(art,aus){const B=/^beob/i.test(art),l=(B?beob():rout()).filter(v=>!!(B?v.ruht:v.aus)!==aus);if(!l.length)return aus?'Da läuft keine.':'Sie laufen alle schon.';for(const v of l)aus?ruhe(v,B):an(v,B);zuletzt={zeit:Date.now(),rueck:()=>{for(const v of l)setz(B,v,B?{ruht:!aus}:{aus:!aus});return'Wieder wie vorher.'}};return`${l.length===1?`${gross(wie(B,l[0]))} ${aus?'ruht':'läuft wieder'}`:`${gross(wort(l.length))} ${B?'Beobachtungen':'Routinen'} ${aus?'ruhen':'laufen wieder'}`}.`}

 /* ---- Mitnehmen: das Gedächtnis zum Lesen, mit Herkunft und Datum ---- */
 function gedText(){const t=[`Was L.E.O. sich gemerkt hat, Stand ${lang(jetzt())}`,''];for(const[,n,l]of MERKEN.alles()){t.push(n.toUpperCase());for(const v of l)t.push(`- ${MERKEN.inAnrede(v)}${v.sicher===false?' (nur vermutet)':''}\n  ${herk(v)}${v.frueher?.length?`; früher: ${v.frueher.map(f=>f.wert||f.text||f).filter(x=>typeof x==='string').join(', ')}`:''}`);t.push('')}
  if(entscheidungen.items.length){t.push('ENTSCHEIDUNGEN');for(const v of entscheidungen.items)t.push(`- ${v.text}\n  ${new Date(v.zeit).toLocaleDateString('de-DE')}${v.grund?', weil '+v.grund:''}`);t.push('')}return t.join('\n').trim()+'\n'}
 const herk=v=>`${MERKEN.herkunft(v)}, ${new Date(v.zeit||v.geaendert||Date.now()).toLocaleDateString('de-DE')}${v.geaendert&&v.zeit&&iso(new Date(v.geaendert))!==iso(new Date(v.zeit))?`, geändert ${new Date(v.geaendert).toLocaleDateString('de-DE')}`:''}${v.bis?`, gilt bis ${BEFRISTET.sag(v.bis)}`:''}`;
 const NIMM='(?:exportiere?|sichere?|speichere?|gib(?: mir)?|lade?|zieh)',
  NEHMEN=RE(`${NIMM} (?:mir |bitte )*(?:(?:das |dein |mein |alles aus dem )(?:gedächtnis|gemerkte|wissen über mich)|alles,? was du (?:über mich |von mir )?(?:weißt|gemerkt hast|dir gemerkt hast))(?: (?:als|in eine[r]?|in|mit) (?:text|lesbare |datei|text-?datei|json|json-?datei))?(?: (?:heraus|runter|herunter))?|(?:gedächtnis|erinnerungen) (?:exportieren|sichern|als datei)`);
 function nehmen(k){const n=gedaechtnis.items.length;if(!n)return'Bislang habe ich mir nichts gemerkt, da gibt es nichts zu sichern.';const js=/json/i.test(k),tun=()=>sichereDatei(`leo-gedaechtnis-${iso(jetzt())}.${js?'json':'txt'}`,js?JSON.stringify({stand:new Date().toISOString(),eintraege:gedaechtnis.items,entscheidungen:entscheidungen.items},null,1):gedText());
  tat({text:ablage?'Gedächtnis sichern':'Gedächtnis kopieren',zeichen:'blatt',klick:tun});return`${n===1?'Ein Eintrag liegt':`${n} Einträge liegen`} bereit, mit Herkunft und Datum. Ein Klick ${ablage?'sichert die Datei':'kopiert sie'}.`}
 function satz(t,roh){const k=ohneAnrede(String(roh||t).trim()).replace(/[\s.,!?…]+$/,'').replace(/\s+/g,' ');if(LISTE.test(k))return zeig();if(NEHMEN.test(k))return nehmen(k);for(const[re,f]of S){const m=k.match(re);if(m){const r=f(m);if(r!==undefined)return r}}}
 GANZES.unshift([/^/,(m,t,roh)=>satz(t,roh)]);
 beimStart(()=>Promise.all([routinen.fertig,WACHE.wachen.fertig]).then(()=>{rout();beob()}));
 return{rout,beob,wannR,wannB,dran,zeig,satz,herk,gedText,finde:finde2}})();
