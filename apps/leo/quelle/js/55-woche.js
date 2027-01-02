/* Wochenrückblick: „Wie war meine Woche?“, „Was habe ich letzte Woche geschafft?“
   Gezählt wird nur, was wirklich dasteht: Termine aus dem Kalender, abgehakte und liegen gebliebene Aufgaben, bestätigte Mails, Nachrichten und Anrufe aus dem Protokoll.
   Was sich nicht lesen ließ, wird genannt und nicht geschätzt. Bis jetzt heißt bis jetzt: Was diese Woche noch kommt, zählt nicht mit. */
{const{punkt}=DAUER,RE=s=>new RegExp(s,'iu'),
 zahl=(n,ein,viele)=>n===1?ein:`${['null','eins','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf'][n]||n} ${viele}`,LISTE=/^einkauf$|liste$/i,
 kurzT=d=>d.toLocaleDateString('de-DE',{day:'numeric',month:'long'}),WANN='(diese[rn]?|letzten?|letzter|vergangenen?|vergangener|vorigen?|voriger|vorletzten?|vorletzter)';
 /* Montag bis Sonntag; am Montag selbst ist mit „meine Woche“ die vergangene gemeint, denn die neue hat kaum begonnen */
 function spanne(w='',n=jetzt()){const h=tagNull(n),mo=plusTage(h,-((h.getDay()+6)%7)),vor=/vorletzt/i.test(w)?2:/letzt|vergangen|vorig/i.test(w)?1:/^diese/i.test(w)?0:h.getDay()===1?1:0;
  if(/sieben|7/.test(w))return{von:plusTage(h,-6),bis:new Date(+n+1),name:'Die letzten sieben Tage',laeuft:true};
  return vor?{von:plusTage(mo,-7*vor),bis:plusTage(mo,7-7*vor),name:vor>1?'Vorletzte Woche':'Letzte Woche',laeuft:false}:{von:mo,bis:new Date(+n+1),name:'Diese Woche',laeuft:true}}
 const imTag=(f,von,bis)=>{const d=tagAus(f.datum);return d&&d>=von&&d<bis?d:null};
 async function sammle(s){const{von,bis}=s,F=[];await Promise.all([aufgaben.fertig,fristen.fertig,protokoll.fertig]);
  let T=fristen.items.filter(f=>f.art==='Termin').map(f=>({f,d:imTag(f,von,bis)})).filter(x=>x.d).map(({f,d})=>({titel:nameVon(f),d,ganz:!/T/.test(f.datum),id:f.extern?.id||''})),fremd=null;
  if(await kalBereit()&&kalWeg())try{fremd=await kalLesen(von,bis);fremdGelesen()}catch(e){F.push('Den Kalender konnte ich gerade nicht lesen, gezählt sind nur die Termine, die bei mir stehen.')}else F.push('Ein Kalender ist nicht verbunden, gezählt sind nur die Termine, die bei mir stehen.');
  if(fremd)T=[...fremd.filter(t=>t.d>=von&&t.d<bis),...T.filter(t=>!fremd.some(x=>t.id&&x.id===t.id||Math.abs(x.d-t.d)<6e4&&fastGleich(x.titel,t.titel)))];
  T.sort((a,b)=>a.d-b.d);const in_=t=>+t>=+von&&+t<+bis,P=protokoll.zeilen().filter(z=>in_(z.t)&&z.x),SICHER=/^(?:gesendet|bestätigt|gestartet|erledigt)/,weg=(...a)=>P.filter(z=>a.includes(z.a)&&SICHER.test(z.s||''));
  return{T,fertig:aufgaben.items.filter(a=>+a.erledigt>1e12&&in_(a.erledigt)&&!LISTE.test(a.projekt||'')).sort((a,b)=>a.erledigt-b.erledigt),
   liegt:offene().filter(a=>{const d=tagAus(a.frist);return d&&in_(d)&&tagNull(d)<tagNull(jetzt())&&!LISTE.test(a.projekt||'')}).sort((a,b)=>a.frist.localeCompare(b.frist)),
   mails:weg('E-Mail'),nachr:weg('Nachricht'),anrufe:weg('Anruf','Telefonat'),offen:P.filter(z=>/^(?:E-Mail|Nachricht|Anruf|Telefonat|Kalender)$/.test(z.a||'')&&/nicht bestätigt/.test(z.s||'')),F}}
 /* der vollste Tag, aber nur, wenn es wirklich einen gibt */
 function voll(T){const m=new Map;for(const t of T){const k=iso(t.d);m.set(k,(m.get(k)||0)+1)}const l=[...m].sort((a,b)=>b[1]-a[1]);return l[0]?.[1]>2&&l[0][1]>(l[1]?.[1]||0)?[tagAus(l[0][0]),l[0][1]]:null}
 async function rueckblick(w=''){const s=spanne(w),L=await sammle(s),{T,fertig,liegt,mails,nachr,anrufe,offen,F}=L,S=[],bisT=s.laeuft?jetzt():plusTage(s.bis,-1);
  /* zuerst, was herausragt: einmalige Termine vor der wöchentlichen Reihe, jeder Name einmal */
  const namen=[...new Map([...T].sort((a,b)=>!!a.serie-!!b.serie||a.d-b.d).map(t=>[t.titel.toLowerCase(),t.titel])).values()],v=voll(T);
  if(T.length)S.push(`${s.name} ${s.laeuft?'waren es bisher':'waren es'} ${zahl(T.length,'ein Termin','Termine')}${namen.length?`${namen.length>2?', darunter':':'} ${aufzaehl(namen.slice(0,2))}`:''}.${v?` Am vollsten war der ${v[0].toLocaleDateString('de-DE',{weekday:'long'})} mit ${zahl(v[1],'einem','Terminen')}.`:''}`);
  const vorn=S.length?'':`${s.name}: `;
  if(fertig.length)S.push(`${vorn}Erledigt ${ds('haben Sie','hast du')} ${zahl(fertig.length,'eine Aufgabe','Aufgaben')}: ${aufzaehl(fertig.slice(-3).map(a=>a.text))}${fertig.length>3?' waren die letzten':''}.`);
  if(liegt.length)S.push(`Liegen geblieben ${liegt.length===1?'ist':'sind'} ${aufzaehl(liegt.slice(0,3).map(a=>a.text))}${liegt.length>3?` und ${liegt.length-3===1?'eine weitere':zahl(liegt.length-3,'','weitere')}`:''}.`);
  const raus=[mails.length&&zahl(mails.length,'eine Mail','Mails'),nachr.length&&zahl(nachr.length,'eine Nachricht','Nachrichten'),anrufe.length&&zahl(anrufe.length,'ein Anruf','Anrufe')].filter(Boolean);
  if(raus.length)S.push(`Über mich ${raus.length===1&&/^eine? /.test(raus[0])?'ging':'gingen'} ${aufzaehl(raus)} hinaus.`);if(offen.length)S.push(`Bei ${offen.length===1?'einer Sache':zahl(offen.length,'','Sachen')} fehlt die Bestätigung.`);
  const leer=!T.length&&!fertig.length&&!liegt.length&&!raus.length&&!offen.length;if(leer)S.push(`${s.name} steht nichts bei mir: kein Termin, nichts abgehakt, nichts verschickt.`);S.push(...F);
  if(!leer)SZENE.tafel({titel:`${kurzT(s.von)} bis ${kurzT(bisT)}`,zeichen:'kalender',punkte:[['Termine',T.length?`${T.length}: ${namen.slice(0,6).join(', ')}${namen.length>6?' …':''}`:'keine'],['Erledigt',fertig.length?`${fertig.length}: ${fertig.slice(-6).map(a=>a.text).join(', ')}`:'nichts abgehakt'],...(liegt.length?[['Liegen geblieben',liegt.slice(0,6).map(a=>`${a.text} (${kurzT(tagAus(a.frist))})`).join(', ')]]:[]),...(raus.length?[['Hinausgegangen',raus.map(x=>x.replace(/^eine? /,'1 ')).join(', ')]]:[]),...(offen.length?[['Ohne Bestätigung',offen.slice(-4).map(z=>z.x).join(', ')]]:[])].map(z=>z.join(': ')),stand:`Aus Kalender, Aufgaben und Protokoll${F.length?'. '+punkt(F[0]):''}`});
  return S.join(' ')}
 const A=RE(`^(?:(?:bitte|zeige?|gib|mach\\p{L}*|sage?|erstelle?|lies)(?: mir)?(?: bitte)? )?(?:(?:der|den|die|einen|eine|meinen?|meine) )?(?:kurzen? )?wochen(?:rückblick|rückschau|bilanz|abschluss|zusammenfassung)(?: (?:für|von|über|zu) (?:die |der )?${WANN} woche)?(?: bitte| an| vor)?$`),
  B=RE(`^(?:(?:bitte|zeige?|gib|mach\\p{L}*)(?: mir)?(?: bitte)? )?(?:(?:der|den|einen|mein|meinen) )?(?:rückblick|rückschau|bilanz|zusammenfassung) (?:auf |für |über |der |von )?(?:die |der |meine[r]? )*(?:${WANN} )?woche$`),
  C=RE(`^wie (?:war|lief|ist)(?: denn| eigentlich)?(?: (?:die|meine|unsere))?(?: ${WANN})? woche(?: so| denn| bisher)*(?: gelaufen| gewesen)?$`),
  D=RE(`^was (?:habe? ich|haben wir)(?: denn| alles| so)*(?: in)?(?: der| dieser)?(?: ${WANN} woche| (?:in )?(?:den )?letzten (sieben|7) tagen?)(?: denn| alles| so| schon| bisher)* (?:geschafft|erledigt|gemacht|erreicht|getan)$`),
  F0=RE(`^fass(?:e)?(?: mir)?(?: bitte)? (?:(?:die|meine) )?(?:${WANN} )?woche(?: für mich)?(?: bitte| kurz)? zusammen$`);
 const deute=t=>{const m=t.match(A)||t.match(B)||t.match(C)||t.match(D)||t.match(F0);return m?m[1]||m[2]||'':null};
 GANZES.unshift([/woche|sieben tag|7 tag/i,(m,t)=>{const w=deute(t);return w==null?undefined:ehrlich(()=>rueckblick(w))()}]);
 koennen({name:'wochenrueckblick',alltag:true,passt:/woche|rückblick|bilanz/iu,sagt:'Rückblick auf eine Woche aus Kalender, Aufgaben und Protokoll: Termine, Erledigtes, Liegengebliebenes, Hinausgegangenes. Nur echte Zahlen.',felder:{woche:{type:'string',enum:['diese','letzte','vorletzte']}},pflicht:[],tu:i=>rueckblick(String(i.woche||''))});
 beimStart(()=>SAGEN.splice(-1,0,['Wochenrückblick',['Wie war meine Woche?','Was habe ich letzte Woche geschafft?','Wochenrückblick']]));}
