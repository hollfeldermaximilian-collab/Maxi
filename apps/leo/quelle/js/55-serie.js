/* Serientermine: Wer einen Termin ändert oder löscht, der sich wiederholt, wird gefragt, was gemeint ist: nur dieser eine oder die ganze Serie. Nie still nur der eine.
   Steht es schon im Satz („die ganze Serie“, „nur diesmal“, „ab jetzt immer“), entfällt die Frage. Danach wird im Kalender nachgesehen, ob es wirklich so steht.
   Google Kalender: Eine Serie wird über ihre eigene Kennung geändert oder gelöscht. Die Wiederholungsregel gibt der Zugang nicht heraus, deshalb geht dort die Uhrzeit, aber weder ein neuer Wochentag noch „ab hier“.
   Mac: kalender.aendern und kalender.loeschen nehmen umfang: diesen, ab, alle.
   SERIE.ist(e), SERIE.streiche(e), SERIE.verlege(e,d), SERIE.nenne(e,titel), SERIE.buendel(l) */
const SERIE=(()=>{const L='(?<!\\p{L})',R='(?!\\p{L})',re=(s,f='iu')=>new RegExp(`${L}(?:${s})${R}`,f),wo=t=>KALWO[t.weg],q=s=>`„${s}“`,wann=e=>e.zeit?wannSatz(e.d):amTag(e.d);
 /* was sich ändern lässt und zu einer Serie gehört; Outlook und Apple im Netz sind nur lesbar und sagen das selbst */
 const ist=e=>!!e?.fremd?.serie&&(e.fremd.weg==='app'||e.fremd.weg==='google');
 /* ---- Umfang aus Worten: „eins“, „ab“, „alle“ oder nichts ---- */
 const GANZ='(?:die |der |den |meine? |unsere? )?(?:ganze|gesamte|komplette|vollständige)[nr]? (?:termin)?(?:serie|reihe)',AB='ab (?:jetzt|sofort|diesem|dem|da|hier|dann)(?: (?:termin|tag|mal|immer|an))*|(?:alle )?(?:(?:zu)?künftigen?|folgenden?|weiteren)',
  ALLE='alle|allen|sämtliche|immer|dauerhaft|für immer|komplett|jede[ns]? (?:woche|tag|monat|mal|(?:mon|diens|donners|frei|sams|sonn)tag|mittwoch)',EINS='nur|bloß|diesmal|dieses (?:eine )?mal|ausnahmsweise|einmalig|nur einmal|(?:diesen|den|das|dieses|die|diese) eine[nr]?(?: termin)?|einzeln|einzelnen?';
 function umfang(s){let t=' '+String(s||'').toLowerCase().replace(/[.!?,]+/g,' ').replace(/\s+/g,' ')+' ';t=t.replace(/ nicht (?:nur (?:diese[nrs]?|den|das|die)(?: eine[nrs]?)?|(?:die )?(?:ganze|gesamte|komplette) (?:serie|reihe)|alle|die serie|einzeln)(?= )/g,a=>/nur|einzeln/.test(a)?' alle':' nur');
  if(re(GANZ).test(t)||/ die (?:serie|reihe) /.test(t)&&!/ (?:nur|bloß) /.test(t))return'alle';if(re('nur|bloß').test(t))return'eins';if(re(AB).test(t))return'ab';if(re(ALLE).test(t))return'alle';return re(EINS).test(t)?'eins':''}
 /* als Antwort auf die Rückfrage genügt auch „den“, „diesen“ oder „die Serie“ */
 const antwort=s=>umfang(s)||(/(?<!\p{L})(?:serie|reihe|ganze?)(?!\p{L})/iu.test(s)?'alle':/^(?:den|das|die|diese[nrs]?|der|einen?)?(?: (?:termin|eine[nr]?|da))*$|(?<!\p{L})(?:heute|morgen|diese[nrs]?)(?!\p{L})/iu.test(String(s).trim())?'eins':'');
 const ohne=s=>String(s).replace(re(`${GANZ}(?: (?:von|vom|mit|für|namens|der|des|mit dem namen))?`,'giu'),' ').replace(re('alle (?:termine|treffen) (?:der serie|vom|von|mit|für|beim?)','giu'),' ').replace(re(`${AB}|${ALLE}|nur einmal|${EINS}`,'giu'),' ').replace(/\s+/g,' ').trim();
 /* ---- Fragen ---- */
 /* die Antwort auf „nur diesen oder alle?“ ist schon das Ja; Freigabe, Protokoll und Codewort laufen trotzdem mit */
 function gleich(art,o){const s=freigabe(art,o),d=dialog;if(d?.art==='ja'&&d.frage===s){dialog=null;return d.ja()}return s}
 function waehle(e,was,frage,dann){const t=e.fremd,u=umfang(laufend?.text??satzJetzt),ab=t.weg==='app';if(u&&!(u==='ab'&&!ab)&&!(u==='eins'&&t.nurGanz))return dann(u,false);
  if(t.nurGanz)return dann('alle',false);const o=(n,k)=>[n,k,{test:x=>antwort(x)===k}],vor=u==='ab'?`Ab einem bestimmten Tag kann ich eine Serie ${wo(t)} nicht ${was}. `:'';
  return vor+fragWahl(`${vor?'':`${q(e.text)} ${wann(e)} gehört zu einer Serie ${wo(t)}. `}${frage}`,[o('Nur diesen','eins'),...(ab?[o('Diesen und alle danach','ab')]:[]),o('Ganze Serie','alle')],k=>dann(k,true))}
 const sperre=art=>stufe(art)==='nie'?NEIN_STUFE(art):'',WIE={ab:'diese und alle danach',alle:'die ganze Serie'};
 function streiche(e){const t=e.fremd,ab=t.weg==='app';return sperre('loeschen')||waehle(e,'löschen',`Nur diesen Termin löschen${ab?', diesen und alle danach':''} oder die ganze Serie, auch die vergangenen?`,(u,gefragt)=>{
  if(u==='eins')return(gefragt?gleich:freigabe)('loeschen',{satz:`Nur ${q(e.text)} ${wann(e)} ${wo(t)} löschen? Die übrigen Termine der Serie bleiben.`,tun:async()=>{const r=await kalTat(e.text,'gelöscht',()=>kalLoeschen(t),wo(t));return/gelöscht\.$/.test(r)?r+' Die übrigen der Serie bleiben.':r}});
  return freigabe('loeschen',{satz:u==='ab'?`${q(e.text)} ${wann(e)} und alle danach ${wo(t)} wirklich löschen? Zurückholen kann ich sie nicht.`:`${t.nurGanz?'An einen einzelnen Termin komme ich hier nicht heran, nur an die ganze Serie. ':''}Die ganze Serie ${q(e.text)} ${wo(t)} wirklich löschen, auch die vergangenen Termine? Zurückholen kann ich sie nicht.`,tun:async()=>{const r=await kalTat(`${e.text}, ${WIE[u]}`,'gelöscht',()=>loesche(t,u),wo(t));return/gelöscht\.$/.test(r)?`${gross(wo(t))} gelöscht, ${WIE[u]}.`:r}})})}
 function verlege(e,d){const t=e.fremd,ab=t.weg==='app',tag=iso(d)!==iso(e.d),neu=tag?wannSatz(d):`um ${uhrS(d)}`;return sperre('kalender')||waehle(e,'verschieben',`Nur diesen Termin auf ${wannSatz(d)} verschieben${ab?', diesen und alle danach':''} oder die ganze Serie?`,(u,gefragt)=>{
  const p=u==='eins'&&e.zeit?einwand(e.text,d,(e.ende-e.d)/6e4,e.v.id):null,nurEinen=()=>gleich('kalender',{satz:`Nur ${q(e.text)} ${wann(e)} auf ${wannSatz(d)} verschieben?`,tun:async()=>{const r=await kalTat(e.text,'verschoben',()=>kalAendern(t,{d}),wo(t));return/verschoben\.$/.test(r)?`${r} Nur dieser eine, jetzt ${wannSatz(d)}.${p?p.text:''}${tag?feierSatz(d):''}`:r}});
  if(u==='eins')return p&&!gefragt?freigabe('kalender',{satz:`Nur ${q(e.text)} ${wann(e)} auf ${wannSatz(d)} verschieben?${p.text}`,tun:async()=>{const r=await kalTat(e.text,'verschoben',()=>kalAendern(t,{d}),wo(t));return/verschoben\.$/.test(r)?`${r} Nur dieser eine, jetzt ${wannSatz(d)}.`:r}}):nurEinen();
  /* ohne die Wiederholungsregel bliebe der alte Wochentag stehen und es käme ein einzelner neuer dazu */
  if(!ab&&(tag||t.ganz))return`Bei einer ganzen Serie ${wo(t)} kann ich nur die Uhrzeit ändern, den Tag nicht: Die Wiederholungsregel gibt mir der Zugang nicht. ${t.nurGanz?'Das geht nur dort selbst.':fragJa(`Soll ich nur diesen einen auf ${wannSatz(d)} verschieben?`,nurEinen,'Gut, die Serie bleibt, wie sie ist.')}`;
  return(gefragt?gleich:freigabe)('kalender',{satz:`${u==='ab'?`${q(e.text)} ${wann(e)} und alle danach`:`Die ganze Serie ${q(e.text)}`} ${wo(t)} auf ${neu} verschieben?`,tun:async()=>{const r=await kalTat(`${e.text}, ${WIE[u]}`,'verschoben',()=>aendere(t,u,{d}),wo(t));return/verschoben\.$/.test(r)?`${gross(wo(t))} verschoben, ${WIE[u]}, ${tag?`ab ${wannSatz(d).replace(/^am /,'')}`:`jeweils um ${uhrS(d)}`}.`:r}})})}
 function nenne(e,titel){const t=e.fremd,ab=t.weg==='app';return sperre('kalender')||waehle(e,'umbenennen',`Nur diesen Termin in ${q(titel)} umbenennen${ab?', diesen und alle danach':''} oder die ganze Serie?`,(u,gefragt)=>(gefragt?gleich:freigabe)('kalender',{satz:`${u==='eins'?`Nur ${q(e.text)} ${wann(e)}`:u==='ab'?`${q(e.text)} ${wann(e)} und alle danach`:`Die ganze Serie ${q(e.text)}`} in ${q(titel)} umbenennen?`,tun:async()=>{const r=await kalTat(u==='eins'?e.text:`${e.text}, ${WIE[u]}`,'geändert',()=>u==='eins'?kalAendern(t,{titel}):aendere(t,u,{titel}),wo(t));return/geändert\.$/.test(r)?`${gross(wo(t))} geändert, ${u==='eins'?'nur dieser eine':WIE[u]}.`:r}}))}

 /* ---- Schreiben ---- */
 /* Beginn des allerersten Termins: Nur von dort aus lässt sich eine Google-Serie ändern, ohne dass frühere Termine wegfallen. Bei einzelnen Terminen steht der ursprüngliche Zeitpunkt in der Kennung. */
 const ursprung=x=>{const m=/_(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(x.id);return m?new Date(Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5],+m[6])):x.d};
 async function anfang(t){const k=await kalId();if(await schema(GK,'get_event')){const x=termineAus((await ruf(GK,'get_event',{id:t.serie,kalender:k},['id'])).alle).find(x=>x.id===t.serie);if(x)return x.d}
  const lies=async(von,bis)=>{const r=(await ruf(GK,'list_events',{von,bis,suche:t.titel,anzahl:250,zone:ZONE,kalender:k},['von','bis'])).alle,l=termineAus(r),mitte=new Date((+von+ +bis)/2);return(l.length>=250||/"next_?page_?token":"[^"]/i.test(JSON.stringify(r)))&&bis-von>864e6?[...await lies(von,mitte),...await lies(mitte,bis)]:l};
  let A=null;for(let i=0;;i++){const bis=plusTage(tagNull(t.d),1-i*370),l=(await lies(plusTage(bis,-372),bis)).filter(x=>x.serie===t.serie);if(!l.length)return A;if(i>14)throw Error('Den Anfang der Serie finde ich nicht, und ohne ihn fielen frühere Termine weg. Geändert habe ich nichts.');for(const x of l){const d=ursprung(x);if(!A||d<A)A=d}}}
 const fort=t=>{kalStand++;fremdT=fremdT.filter(x=>x.serie!==t.serie);zeigAlles();kalLaden(true)};
 /* zurücklesen, zweimal, wenn der Dienst noch nicht so weit ist. passt(l): ja, nein */
 async function probe(t,von,passt){for(let i=0;i<2;i++){const l=await kalLesen(von,plusTage(von,45),t.weg).catch(()=>null);if(l&&passt(l))return true;if(i)return false;await schlafe(700)}}
 async function loesche(t,u){if(t.weg==='app')await huelle.tu('kalender.loeschen',{id:t.id,umfang:u});else await ruf(GK,'delete_event',{id:t.serie,kalender:await kalId()},['id']);
  const ab=u==='ab',ok=await probe(t,plusTage(tagNull(t.d),ab?0:-20),l=>!l.some(x=>x.serie===t.serie&&(!ab||x.d>=t.d)));if(ok&&!ab)fort(t);else kalLaden(true);return ok}
 async function aendere(t,u,{d,titel}){const neu=d||t.d,lang=t.ende-t.d,name=titel||t.titel;
  if(t.weg==='app')await huelle.tu('kalender.aendern',{id:t.id,umfang:u,...(titel?{titel}:{}),...(d?{beginn:isoZ(neu),ende:isoZ(new Date(+neu+lang)),ganztaegig:!!t.ganz}:{})});
  else{const k=await kalId();if(!d)await ruf(GK,'update_event',{id:t.serie,titel,kalender:k},['id','titel']);
   else{const a=await anfang(t);if(!a)throw Error('Den Anfang der Serie finde ich nicht. Geändert habe ich nichts.');const n=new Date(a);n.setHours(d.getHours(),d.getMinutes(),0,0);await ruf(GK,'update_event',{id:t.serie,titel:name,von:n,bis:new Date(+n+lang),zone:ZONE,kalender:k},['id','von'])}}
  /* der gewählte und die nächsten Termine der Serie müssen alle den neuen Stand haben */
  const ok=await probe(t,tagNull(neu),l=>{const S=l.filter(x=>x.serie&&x.titel===name&&x.d>=neu&&(x.serie===t.serie||+x.d===+neu||t.weg==='app'));return S.some(x=>+x.d===+neu)&&S.every(x=>t.ganz||x.d.getHours()===neu.getHours()&&x.d.getMinutes()===neu.getMinutes())&&!(d&&+d!==+t.d&&l.some(x=>x.serie===t.serie&&+x.d===+t.d))});kalLaden(true);return ok}

 /* ---- Anschluss ---- */
 /* acht Trainings einer Serie sind eine Sache: gemeint ist der nächste Termin */
 function buendel(l){const G=new Map,o=[],j=+jetzt();for(const e of l){const s=e.fremd?.serie;if(!s){o.push(e);continue}const i=G.get(s);if(i===undefined){G.set(s,o.length);o.push(e)}else{const a=o[i],f=x=>+(x.ende||x.d)>=j;if(f(e)&&(!f(a)||e.d<a.d)||!f(a)&&!f(e)&&e.d>a.d)o[i]=e}}return o}
 /* „Lösche die ganze Serie Training“, „Verschiebe das Training ab jetzt immer auf 19 Uhr“: den Umfang herausnehmen, der Rest ist der gewohnte Satz */
 zuerst(/^(?:bitte )?(?:lösche?|streiche?|entferne?|storniere?|cancel\p{L}*|sage?|verschiebe?|verlege?|schiebe?|lege?|ändere?)\s+(.+)$/iu,(m,t,roh)=>{if(!umfang(t))return undefined;const k=ohne(roh||t),n=worte(datumAus(ohne(m[1]).replace(/\s+(?:ab|weg|raus|auf .+|um .+)$/i,'')).rest||'');if(k===(roh||t)||!n.length||!fremdT.some(x=>x.serie&&treffer([x],n.join(' '),y=>y.titel).length))return undefined;return bord1(klar(k),k)??undefined});
 SAGEN.splice(-1,0,['Serientermine',['Sag das Training am Montag ab','Lösche die ganze Serie Training','Verschiebe das Training ab jetzt immer auf 19 Uhr']]);
 return{ist,streiche,verlege,nenne,buendel,umfang}})();
