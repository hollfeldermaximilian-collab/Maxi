/* Kontakte und Nummern */
const norm=n=>{let d=String(n).replace(/[^\d+]/g,'').replace(/^00/,'+');if(/^0\d/.test(d))d='+49'+d.slice(1);return d};
const wa=n=>norm(n).replace('+',''),kurz=n=>norm(n).length<7;
/* zum Vorlesen in Zweiergruppen */
const sagNummer=n=>{let d=norm(n),v='';if(kurz(n))return d.split('').join(' ');if(d.startsWith('+49')){d='0'+d.slice(3)}else if(d.startsWith('+')){v='plus '+d.slice(1,3)+', ';d=d.slice(3)}const k=/^01[5-7]/.test(d)?4:Math.min(4,d.length>9?4:3),g=[d.slice(0,k)];for(let q=d.slice(k);q;){const n=q.length<5?q.length:q.length===8?4:3;g.push(q.slice(0,n));q=q.slice(n)}return v+g.map(x=>x.split('').join(' ')).join(', ')},zeigNummer=n=>sagNummer(n).replace(/^plus (\d\d), /,'+$1  ').replace(/(\d) (?=\d)/g,'$1').replace(/,/g,'').replace(/ {2}/,' ');
const GLEICH=[['papa','vater','vati','papi','dad','paps'],['mama','mutter','mutti','mami','mum'],['oma','großmutter','omi'],['opa','großvater','opi'],['bruder','bruderherz'],['schwester','schwesterherz'],['chef','chefin','boss']];
const NOTRUF={polizei:['Polizei','110'],feuerwehr:['Feuerwehr','112'],krankenwagen:['Rettungsdienst','112'],rettungsdienst:['Rettungsdienst','112'],notarzt:['Rettungsdienst','112'],notruf:['Notruf','112'],'ärztlichen bereitschaftsdienst':['Ärztlicher Bereitschaftsdienst','116117'],bereitschaftsdienst:['Ärztlicher Bereitschaftsdienst','116117'],telefonseelsorge:['Telefonseelsorge','08001110111'],sperrnotruf:['Sperr-Notruf','116116']};
/* bundesweite Nummern, die man unter vielen Namen kennt */
const NOTRUF2=[[/^(?:(?:kassen)?ärztlich\w*|zahn)?\s*(?:bereitschaftsdienst|notdienst)$/,'Ärztlicher Bereitschaftsdienst','116117'],[/^(?:kinder[- ]?(?:und jugend)?telefon|nummer gegen kummer|sorgentelefon)$/,'Nummer gegen Kummer','116111'],[/^(?:hilfetelefon|hilfetelefon gewalt gegen frauen|frauennotruf)$/,'Hilfetelefon Gewalt gegen Frauen','116016'],[/^(?:weißer? ring\w*|opfertelefon)$/,'Weißer Ring','116006'],[/^(?:karten?sperrung|sperrhotline|kartensperre)$/,'Sperr-Notruf','116116']];
const ohneArtikel=s=>String(s||'').trim().replace(/^(?:mein|meine|meinen|meiner|meinem|unser|unsere|unseren|den|die|der|das|dem|ein|eine|einen|einem|einer)\s+/i,'');
/* „onkel klaus“ getippt heißt Onkel Klaus */
const namen=s=>String(s||'').split(' ').map(w=>/^(?:von|vom|der|die|das|dem|den|und|aus|zu|van|de|bei)$/i.test(w)?w:gross(w)).join(' ');
const dativ=s=>s.replace(/\beine (?=Stunde|Minute|Sekunde|Woche)/g,'einer ').replace(/\bein (?=Tag|Monat|Jahr)/g,'einem ').replace(/\b(Tage|Monate|Jahre)\b/g,'$1n');
function finde(s){const q=ohneArtikel(String(s||'').toLowerCase());if(!q)return[];const fest=NOTRUF[q]||NOTRUF2.find(v=>v[0].test(q))?.slice(1);if(fest)return[{name:fest[0],nummer:fest[1],fest:1}];
 const g=GLEICH.find(a=>a.includes(q))||[q],n=k=>[k.name,...(k.spitz||'').split(',')].map(v=>v.trim().toLowerCase()).filter(Boolean);
 let e=alleKontakte().filter(k=>n(k).some(v=>g.includes(v)));if(e.length)return e;e=alleKontakte().filter(k=>n(k).some(v=>v.split(/[\s-]/).includes(q)||q.length>2&&v.startsWith(q)));if(e.length)return e;
 /* Hörfehler: Lisa, Liza, Lissa */
 return q.length>3?alleKontakte().filter(k=>n(k).some(v=>v.split(/[\s-]/).some(w=>w.length>3&&aehnlich(w,q)<=(q.length>6?2:1)))):[]}
function aehnlich(a,b){if(Math.abs(a.length-b.length)>2)return 9;let v=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){const n=[i];for(let j=1;j<=b.length;j++)n[j]=Math.min(v[j]+1,n[j-1]+1,v[j-1]+(a[i-1]===b[j-1]?0:1));v=n}return v[b.length]}

/* Fristen: ein Verzeichnis für alles mit Datum */
const ARTEN={Termin:1,Vertrag:30,Rechnung:5,Versicherung:45,Fahrzeug:30,Ausweis:60,Garantie:14,Rückgabe:4,Mitgliedschaft:30,Geburtstag:7,Abgabe:7,Wartung:14,Sonstiges:7};
const faellig=f=>{let d=tagAus(f.datum);if(d&&f.art==='Geburtstag'){const h=tagNull();d=new Date(h.getFullYear(),d.getMonth(),d.getDate());if(d<h)d.setFullYear(d.getFullYear()+1)}return d};
const fName=f=>f.art==='Geburtstag'&&!/geburtstag/i.test(f.name)?'Geburtstag von '+f.name:f.name;
/* bezahlt hat der Nutzer, Ion hakt nur ab. Die Meldungen dazu gehen mit. */
const rechnungAb=f=>{const k=f.id.replace(/[^\w-]/g,'-');merkGeloescht(fristen,f);fristen.loesche(f.id);mitteilungen.items.filter(v=>v.id.includes(k)).forEach(v=>mitteilungen.loesche(v.id));notiere(f.name,'Rechnung','als bezahlt vermerkt')};
const offeneRechnungen=()=>fristen.items.filter(f=>f.art==='Rechnung'&&tagAus(f.datum)).sort((a,b)=>a.datum<b.datum?-1:1);
const offene=p=>aufgaben.items.filter(a=>!a.erledigt&&(p==null||a.projekt===p));
/* alles mit Datum an einem Stück, von .. bis */
function eintraege(von,bis){const L=[];for(const f of fristen.items){const d=faellig(f);if(d&&d>=von&&d<bis)L.push({d,zeit:/T/.test(f.datum),text:fName(f),art:f.art,liste:fristen,v:f,...(f.dauer?{ende:new Date(+d+f.dauer*6e4)}:{})})}
 for(const a of offene()){const d=tagAus(a.frist);if(d&&d>=von&&d<bis)L.push({d,text:a.text,art:'Aufgabe',liste:aufgaben,v:a})}
 for(const r of erinnerungen.items){if(r.art==='timer'||r.pausiert)continue;const d=new Date(r.faellig);if(d>=von&&d<bis)L.push({d,zeit:true,text:r.text,art:r.art==='wecker'?'Wecker':'Erinnerung',liste:erinnerungen,v:r})}L.push(...fremdIn(von,bis));return L.sort((a,b)=>a.d-b.d)}
function lage(){const L=[],n=new Date();
 for(const e of fremdIn(tagNull(),plusTage(tagNull(),2))){const t=inTagen(e.d);if(!e.zeit||+e.d>=+n-36e5)L.push({...e,t,rang:t===0&&e.zeit?0:1})}
 for(const f of fristen.items){const d=faellig(f);if(!d||f.art==='Termin'&&+d<+n-36e5)continue;const t=inTagen(d),v=ARTEN[f.art]??7;if(t<=v&&(t>=0||!/Termin|Geburtstag/.test(f.art)))L.push({d,t,zeit:/T/.test(f.datum),text:fName(f),art:f.art,rang:t<0||f.art==='Termin'&&t===0?0:t<=2?1:2,liste:fristen,v:f})}
 for(const a of offene()){const d=tagAus(a.frist);if(!d)continue;const t=inTagen(d);if(t<=3)L.push({d,t,text:a.text,art:a.projekt||'Aufgabe',rang:t<0?0:t<=1?1:2,liste:aufgaben,v:a})}
 for(const r of erinnerungen.items)if(r.art!=='timer'&&r.faellig>+n&&inTagen(new Date(r.faellig))<=1)L.push({d:new Date(r.faellig),t:inTagen(new Date(r.faellig)),zeit:true,text:r.text,art:r.art==='wecker'?'Wecker':'Erinnerung',rang:1,liste:erinnerungen,v:r});
 return L.sort((a,b)=>a.d-b.d)}
const wann=e=>e.zeit?(e.t===0?'':sagTag(e.d)+', ')+uhrS(e.d):sagTag(e.d);
const mitZeit=e=>e.text+(e.zeit?` um ${uhrS(e.d)}`:'');
function lagebericht(abend){const L=lage(),h=L.filter(e=>e.t<=0),k=L.filter(e=>e.t>0),er=aufgaben.items.filter(a=>a.erledigt&&inTagen(new Date(a.erledigt))===0),s=[],J=jetzt();
 if(abend)s.push(er.length?`Heute erledigt: ${aufzaehl(er.map(a=>a.text))}.`:'Heute ist nichts als erledigt vermerkt.');else s.push(`Es ist ${J.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})}, ${uhrS(J)}.`);
 const f=feiertagAm(abend?plusTage(tagNull(),1):J);if(f)s.push(`${abend?'Morgen':'Heute'} ist ${FNAME(f)}.`);
 if(!abend)s.push(h.length?`Heute: ${aufzaehl(h.slice(0,5).map(e=>mitZeit(e)+(e.t<0?`, ${sagTag(e.d)}`:'')))}.`:'Für heute ist nichts eingetragen.');
 const m=k.filter(e=>!abend||e.t===1);if(m.length)s.push(`${abend?'Morgen':'Demnächst'}: ${aufzaehl(m.slice(0,4).map(e=>abend?mitZeit(e):e.text+' '+amTag(e.d)+(e.zeit?` um ${uhrS(e.d)}`:'')))}.`);
 const o=offene().filter(a=>!a.frist&&!/liste$|^einkauf$/i.test(a.projekt||'')).length;if(o)s.push(o===1?'Eine Aufgabe ist ohne Frist offen.':`${o} Aufgaben sind ohne Frist offen.`);
 const v=vorgaenge.items.filter(v=>v.status==='uebergeben').length;if(v)s.push(v===1?'Bei einem Vorgang steht das Ergebnis noch aus.':`Bei ${v} Vorgängen steht das Ergebnis noch aus.`);
 const n=mitteilungen.items.filter(m=>m.neu).length;if(n&&!abend)s.push(n===1?'Eine Mitteilung ist neu.':`${n} Mitteilungen sind neu.`);return s.join(' ')}
const FNAME=f=>({neujahr:'Neujahr','tag der arbeit':'Tag der Arbeit','tag der deutschen einheit':'Tag der Deutschen Einheit','erster weihnachtstag':'der erste Weihnachtstag','zweiter weihnachtstag':'der zweite Weihnachtstag','christi himmelfahrt':'Christi Himmelfahrt'}[f]||gross(f));
const wochenvorschau=(ab=0)=>{const v=plusTage(tagNull(),ab),L=eintraege(v,plusTage(v,7));if(!L.length)return`${ab?'Die nächste Woche':'Die kommenden sieben Tage'} ${ab?'ist':'sind'} frei von Einträgen.`;const t=new Map();for(const e of L){const k=gross(sagTag(e.d));t.set(k,[...(t.get(k)||[]),mitZeit(e)])}return[...t].map(([k,v])=>k+': '+aufzaehl(v)+'.').join(' ')};
const tagSatz=d=>{const v=tagNull(d),L=eintraege(v,plusTage(v,1)),n=gross(amTag(d)),f=feiertagAm(d);return(f?`${n} ist ${FNAME(f)}. `:'')+(L.length?`${f?'Eingetragen':n}: ${aufzaehl(L.map(mitZeit))}.`:`${f?'Eingetragen ist nichts.':n+' ist nichts eingetragen.'}`)};
const wichtigstes=()=>{const L=lage(),n=mitteilungen.items.filter(m=>m.neu).length;if(L[0]&&L[0].rang<2)return`${gross(wann(L[0]))}: ${L[0].text}.`;if(n)return n===1?'Eine neue Mitteilung.':`${n} neue Mitteilungen.`;return L[0]?`${gross(wann(L[0]))}: ${L[0].text}.`:''};
const anrede=()=>E.anrede&&!/klartext|rolle_aus/.test(E.modus)?`, ${E.anrede}`:'';
const gruss=()=>{const h=jetzt().getHours();return h<5?'Zu später Stunde':h<11?'Guten Morgen':h<18?'Guten Tag':'Guten Abend'};


/* Vorlieben: gelten beim Eintragen, Vorschlagen und Telefonieren. Nur ausdrücklich Gesagtes wirkt, Vermutetes nicht. */
const um=(d,h)=>{const x=tagNull(d);x.setMinutes(Math.round(h*60));return x},sagH=h=>uhrS(um(jetzt(),h)),hVon=d=>d.getHours()+d.getMinutes()/60,TTEIL=[['vormittag',6,12],['nachmittag',12,18],['mittag',12,14],['abend',18,24],['nacht',0,6],['früh',5,9]],TERMW=/(?<![\wäöüß])(?:termine?n?|treffen|besprechung\w*|meetings?|verabredung\w*)(?![\wäöüß])/;
const stundeAus=(s,spaet)=>{const t=alsZiffern(` ${s} `),m=t.match(/(halb )?\b(\d{1,2})(?:[:.](\d\d))?/);if(!m||+m[2]>24)return null;const h=+m[2]+(m[3]||0)/60-(m[1]?.5:0);return h<12&&(spaet||/abend|nachmittag/.test(t))?h+12:h};
/* „Keine Termine vor neun“, „Freitagnachmittag bleibt frei“, „15 Minuten Puffer“, „Familie hat Vorrang“ */
function wunschAus(roh){const t=roh.toLowerCase().replace(/[.!„“"]+/g,'').replace(/\s+/g,' ').trim(),nie=/(?<![\wäöüß])(?:kein\w*|nie|niemals|nicht|nichts)(?![\wäöüß])/.test(t),T=TERMW.test(t),U='((?:halb |viertel (?:vor|nach) )?\\S+)(?: uhr)?',L=[];let m,h;
 if(/^(?:was|wie|wann|wer|wo|warum|wieso|habe?|hab|hast|gibt|ist|sind|kann|darf|soll|ich habe?|ich hab|erinner\w*|streiche?|lösche?|sag|sage)\b|\b(?:diese[nrsm]?|nächste[nrsm]?|heute|gestern)\b|übermorgen|(?<!am )\bmorgen\b/.test(t))return null;
 if(m=t.match(/^(?:die |meine |mein |der )?(.+?) (?:hat|haben|geht|gehen|kommt|kommen|steht)(?: (?:bei mir|für mich|immer|stets|grundsätzlich))* (?:vorrang|vor|zuerst|an erster stelle|(?:oberste |höchste )?priorität)$/))return m[1].split(' ').length>3?null:[{art:'vorrang',wer:m[1]}];
 if(/puffer/.test(t)||T&&/\b(?:luft|abstand|pause)\b/.test(t)){const d=dauerAus(' '+t);if(d&&d.ms<=72e5)return[{art:'puffer',min:Math.round(d.ms/6e4)}]}
 const tage=[...t.matchAll(/(?:sonn|mon|diens|mittwoch|donners|frei|sams)(?:tag)?/g)].map(m=>TAGE.indexOf(m[0])).filter(i=>i>=0);if(/wochenende/.test(t))tage.push(6,0);if(/werktag|unter der woche/.test(t))tage.push(1,2,3,4,5);
 const teil=TTEIL.find(v=>t.includes(v[0])),halten=/\b(?:bleib\w*|halt\w*|lass\w*|immer|grundsätzlich|stets|soll\w*)\b.*\bfrei\b|\bfrei(?:halten|lassen|gehalten)\b/.test(t),sperre=nie&&T,nenn=(v,b)=>{const g=tage.length===2&&tage[0]===6?'Das Wochenende':tage.length===1?`Der ${gross(TAGE[tage[0]])}${teil?teil[0]:''}`:teil?`Der ${gross(teil[0])}`:'';return v==null?g||'Diese Zeit':`${g?g.replace(teil?.[0]||'\n','')+' ':'Die Zeit '}${b>=24?'ab '+sagH(v):`von ${sagH(v).replace(' Uhr','')} bis ${sagH(b)}`}`};
 if((sperre||halten||/mittagspause/.test(t))&&(m=t.match(new RegExp(`(?:zwischen|von) ${U} (?:und|bis) ${U}`)))){const a=stundeAus(m[1]),b=stundeAus(m[2]);if(a!=null&&b!=null){const e=b<=a?b+12:b;return[{art:'frei',tage,von:a,bis:e,name:nenn(a,e)}]}}
 if((sperre&&(m=t.match(new RegExp(`(?<![\\wäöüß])vor ${U}`)))||T&&(m=t.match(new RegExp(`(?:erst|frühestens|nur)(?: wieder)? (?:ab|nach) ${U}`))))&&(h=stundeAus(m[1]))!=null)L.push({art:'nichtVor',h,...(tage.length?{tage}:{})});
 if((sperre&&(m=t.match(new RegExp(`(?<![\\wäöüß])nach ${U}`)))||T&&(m=t.match(new RegExp(`(?:höchstens|spätestens|nur) bis ${U}`))))&&(h=stundeAus(m[1],1))!=null)L.push({art:'nichtNach',h,...(tage.length?{tage}:{})});
 if(L.length)return L;
 if(halten&&(m=t.match(new RegExp(`(?:ab|nach) ${U}`)))&&(h=stundeAus(m[1]))!=null)return[{art:'frei',tage,von:h,bis:24,name:nenn(h,24)}];
 if((halten||sperre&&/s\b|\bam\b/.test(t))&&(tage.length||teil))return[{art:'frei',tage,von:teil?.[1]??0,bis:teil?.[2]??24,name:nenn()}];return null}
const wuensche=()=>gedaechtnis.items.filter(v=>v.regeln&&v.sicher!==false).flatMap(v=>v.regeln.map(r=>({...r,id:v.id,text:v.text}))),amWunsch=(r,d)=>!r.tage?.length||r.tage.includes(d.getDay()),pufferMin=()=>Math.max(0,...wuensche().filter(r=>r.art==='puffer').map(r=>r.min));
/* was gegen eine Vorliebe verstößt, als Sätze */
function verstoss(d,dauer=60,R=wuensche()){const h=hVon(d),e=h+dauer/60,s=[];for(const r of R){if(!amWunsch(r,d))continue;if(r.art==='nichtVor'&&h<r.h)s.push(`Vor ${sagH(r.h)} wollten Sie keine Termine.`);else if(r.art==='nichtNach'&&e>r.h)s.push(`Nach ${sagH(r.h)} wollten Sie keine Termine.`);else if(r.art==='frei'&&h<r.bis&&e>r.von)s.push(`${r.name} sollte frei bleiben.`)}return s}
/* Termine mit Uhrzeit, eigene und die aus dem Kalender */
const belegt=(von,bis,ohne)=>eintraege(plusTage(von,-1),bis).filter(e=>e.zeit&&e.art==='Termin'&&e.v.id!==ohne).map(e=>({name:e.text,d:e.d,ende:e.ende||new Date(+e.d+(e.v.dauer||60)*6e4),e})).filter(b=>b.ende>von&&b.d<bis);
const geht=(d,dauer,ohne)=>{const p=pufferMin()*6e4;return+d>Date.now()&&!verstoss(d,dauer).length&&!belegt(new Date(+d-p),new Date(+d+dauer*6e4+p),ohne).length};
/* der nächstliegende freie Zeitpunkt: erst derselbe Tag, dann dieselbe Uhrzeit an den nächsten Tagen */
function besserFuer(d,dauer,ohne){if(+d<Date.now())return;const L=[];for(let m=420;m+dauer<=1260;m+=15){const x=tagNull(d);x.setMinutes(m);if(+x!==+d)L.push([Math.abs(x-d)/6e4+(m%30?20:m%60?5:0)-(x>d?1:0),x])}const f=L.sort((a,b)=>a[0]-b[0]).find(v=>geht(v[1],dauer,ohne));if(f)return f[1];for(let i=1;i<15;i++){const x=plusTage(d,i);if((d.getDay()%6===0||x.getDay()%6)&&(!feiertagAm(x)||feiertagAm(d))&&geht(x,dauer,ohne))return x}}
const VERWANDT=/(?<![\wäöüß])(?:familie|eltern|papa|mama|vater|mutter|oma|opa|bruder|schwester|geschwister|kind(?:er)?|sohn|tochter|tante|onkel|cousine?|geburtstag)(?![\wäöüß])/i,hatVorrang=(wer,n)=>/familie/i.test(wer)?VERWANDT.test(n):n.toLowerCase().includes(wer.toLowerCase());
/* Überschneidung, zu wenig Puffer, Vorlieben: was dagegen spricht und was besser ginge */
function einwand(name,d,dauer=60,ohne){const p=pufferMin(),ende=new Date(+d+dauer*6e4),nah=belegt(new Date(+d-p*6e4),new Date(+ende+p*6e4),ohne),eng=nah.filter(x=>x.d<ende&&x.ende>d),x=nah.find(x=>!eng.includes(x)),s=[];let vor=false;
 if(eng.length)s.push(`Zur gleichen Zeit ${eng.length>1?'liegen':'liegt'} dort bereits ${aufzaehl(eng.slice(0,3).map(x=>x.name))}.`);
 for(const r of eng.length?wuensche().filter(r=>r.art==='vorrang'):[]){const ich=hatVorrang(r.wer,name),er=eng.find(x=>hatVorrang(r.wer,x.name));if(ich&&!er){vor=true;s.push(`${gross(r.wer)} hat bei Ihnen Vorrang, also müsste ${eng[0].name} weichen.`)}else if(er&&!ich)s.push(`${gross(r.wer)} hat bei Ihnen Vorrang.`)}
 if(x&&!eng.length){const m=Math.round((x.d>=ende?x.d-ende:d-x.ende)/6e4);s.push(`${x.d>=ende?'Bis':'Nach'} ${x.name} ${m===1?'bliebe nur eine Minute':m?`blieben nur ${m} Minuten`:'bliebe keine Luft'}, gewünscht sind ${p} Minuten Puffer.`)}
 s.push(...new Set(verstoss(d,dauer)));return s.length?{text:' '+s.join(' '),besser:vor?null:besserFuer(d,dauer,ohne)}:null}
/* Vergangenes: gestern, vor neun Tagen, am 3. Dezember. Kommendes mit Wochentag, damit man es wiedererkennt. */
const tagHer=d=>{const n=-inTagen(d);return n<1?sagTag(d):n===1?'gestern':n===2?'vorgestern':n<15?`vor ${n} Tagen`:'am '+datumLang(d)},tagNah=d=>inTagen(d)<7?amTag(d):`am ${d.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})}`;
/* ein Termin auf einem bundesweiten Feiertag: gesagt wird es, eingetragen trotzdem */
const feierSatz=d=>{const f=feiertagAm(d);return f?` Darf ich anmerken: ${inTagen(d)<7?gross(sagTag(d)):'An dem Tag'} ist ${FNAME(f)}.`:''};
/* freie Blöcke eines Tages */
function luecken(tag,ab=9,bis=18,min=30){const p=pufferMin()*6e4;let L=[[+um(tag,ab),+um(tag,bis)]];const weg=(a,b)=>{L=L.flatMap(([x,y])=>b<=x||a>=y?[[x,y]]:[[x,a],[b,y]]).filter(([x,y])=>y-x>=min*6e4)};weg(0,Math.ceil(Date.now()/9e5)*9e5);
 for(const b of belegt(tagNull(tag),plusTage(tagNull(tag),1)))weg(+b.d-p,+b.ende+p);for(const r of wuensche())if(amWunsch(r,tag)){if(r.art==='nichtVor')weg(0,+um(tag,r.h));if(r.art==='nichtNach')weg(+um(tag,r.h),1e15);if(r.art==='frei')weg(+um(tag,r.von),+um(tag,r.bis))}return L.map(([a,b])=>[new Date(a),new Date(b)])}
const tageAb=(von,n,we)=>[...Array(n)].map((_,i)=>plusTage(tagNull(von),i)).filter(d=>d>=tagNull()&&(we||d.getDay()%6&&!feiertagAm(d)));
function freieZeiten(von,tage,dauer=60,anzahl=3,{ab=9,bis=18,we=false}={}){const L=[];for(const t of tageAb(von,tage,we)){let n=0;for(const[a,b]of luecken(t,ab,bis,dauer)){if(n++>1)break;L.push(a)}if(L.length>=anzahl)break}return L.slice(0,anzahl)}
/* „Wann habe ich Zeit?“ */
function wannZeit(s){const z=zeitraum(s),d=datumAus(s),du=dauerAus(' '+s),dauer=du&&du.ms>=9e5&&du.ms<=432e5?Math.round(du.ms/6e4):30,T=TTEIL.find(v=>s.toLowerCase().includes(v[0]))||(/abends/i.test(s)?TTEIL[3]:null),ab=T?Math.max(T[1],8):9,bis=T?Math.min(T[2],22):18;
 const tage=z?tageAb(z[0],z[1],z[1]===2):d.d&&!/^\s*(?:für )?\d/.test(s)?[tagNull(d.d)]:tageAb(tagNull(),7),L=[],GANZ=T?`den ganzen ${gross(T[0])}`:'den ganzen Tag';for(const t of tage){const l=luecken(t,ab,bis,dauer);if(!l.length)continue;const w=l.map(([a,b])=>{const x=hVon(a)<=ab,y=hVon(b)>=bis||hVon(b)===0;return x&&y?GANZ:y?'ab '+uhrS(a):x?'bis '+uhrS(b):`von ${uhrS(a).replace(' Uhr','')} bis ${uhrS(b)}`});L.push([tagNah(t),aufzaehl(w)]);if(L.length>3)break}
 thema={zeit:Date.now(),f:r=>wannZeit(r)};const eng=wuensche().length?' Ihre Vorlieben sind berücksichtigt.':'';if(!L.length)return`Da ist nichts frei${dauer>30?`, jedenfalls keine ${sagDauer(dauer*6e4)}`:''}.${eng}`;
 return L.length===1?`${gross(L[0][0])} haben Sie ${L[0][1]} Zeit.${eng}${tage.length===1?feierSatz(tage[0]):''}`:L.every(v=>v[1]===GANZ)?`${gross(GANZ)} frei sind Sie ${aufzaehl(L.map(v=>v[0]))}.${eng}`:`Zeit haben Sie ${aufzaehl(L.map(v=>v.join(' ')))}.${eng}`}
/* Vorliebe festhalten, Widersprüche ansprechen */
function vorliebeDazu(text,regeln){if(geheimnis(text))return{text:geheimSatz(),geheim:true};const W=wuensche(),satzV=satz(gross(text)),gleich=(a,b)=>a.art===b.art&&JSON.stringify([a.h,a.min,a.wer,a.tage,a.von,a.bis])===JSON.stringify([b.h,b.min,b.wer,b.tage,b.von,b.bis]);
 if(regeln?.length&&regeln.every(r=>W.some(w=>gleich(w,r))))return'Das gilt bereits.';
 const alt=[...new Set(W.filter(w=>regeln?.some(r=>r.art===w.art&&/^nicht|puffer/.test(r.art)&&String(r.tage||'')===String(w.tage||''))).map(w=>w.id))].map(id=>gedaechtnis.items.find(v=>v.id===id)),tu=()=>{alt.forEach(v=>gedaechtnis.loesche(v.id));const v=gedaechtnis.setze({text:satzV.slice(0,300),vorliebe:true,sicher:true,...(regeln?.length?{regeln}:{})});merkZuletzt('notiz',gedaechtnis,v);
  const schon=regeln?.length?belegt(jetzt(),plusTage(jetzt(),30)).filter(b=>verstoss(b.d,(b.ende-b.d)/6e4,regeln).length):[];return`Gilt ab jetzt.${schon.length?` Mit einer Einschränkung: ${aufzaehl(schon.slice(0,2).map(b=>`${b.name} ${wannSatz(b.d)}`))} ${schon.length===1?'passt':'passen'} nicht mehr dazu.`:''}`};
 return alt.length?fragJa(`Bisher gilt: „${alt[0].text.replace(/\.$/,'')}“. Soll das Neue an seine Stelle treten?`,tu,'Dann bleibt es beim Alten.'):tu()}
const vorliebenListe=()=>gedaechtnis.items.filter(v=>v.vorliebe||v.regeln).map(v=>({id:v.id,text:v.text,weg:()=>{merkGeloescht(gedaechtnis,v);gedaechtnis.loesche(v.id)}}));

/* Rechner ohne eval */
function rechne(s){s=alsZiffern(' '+s.toLowerCase()+' ').replace(/(\d)\.(?=\d{3}\b)/g,'$1').replace(/(\d),(?=\d)/g,'$1.');let m;
 if(m=s.match(/^\s*(?:der|die)?\s*(?:quadrat)?wurzel (?:aus|von) (\d+(?:\.\d+)?)\s*$/))return Math.sqrt(+m[1]);
 if(m=s.match(/^\s*wie ?viele? prozent (?:sind|ist|von) (\d+(?:\.\d+)?) (?:von|sind) (\d+(?:\.\d+)?)\s*$/))return{v:+m[1]/+m[2]*100,e:' Prozent'};
 s=s.replace(/(\d+(?:\.\d+)?)\s*(plus|minus|\+|-)\s*(\d+(?:\.\d+)?)\s*(?:prozent|%)/g,(_,a,o,b)=>`${a}*${1+(/plus|\+/.test(o)?1:-1)*b/100}`)
 .replace(/\bdie hälfte von\b/g,'0.5*').replace(/\bein drittel von\b/g,'1/3*').replace(/\bein viertel von\b/g,'0.25*').replace(/\bdas doppelte von\b/g,'2*').replace(/\s*(?:prozent|%)\s*(?:von|aus)\b/g,'*0.01*').replace(/\b(?:zum|im) quadrat\b/g,'^2').replace(/\b(?:mal|multipliziert mit)\b|×|\bx\b/g,'*').replace(/\bplus\b|\bund\b/g,'+').replace(/\bminus\b|–/g,'-').replace(/\b(?:geteilt durch|dividiert durch|durch|geteilt)\b|:|÷/g,'/').replace(/\bhoch\b/g,'^').replace(/\bklammer auf\b/g,'(').replace(/\bklammer zu\b/g,')').replace(/\s+/g,'');
 if(!/^[\d.+\-*/^()]+$/.test(s)||!/\d[+\-*/^)]+[\d(]/.test(s))return null;let i=0;const p=()=>{if(s[i]==='-'){i++;return-p()}if(s[i]==='('){i++;const v=a();i++;return v}const m=s.slice(i).match(/^\d+(\.\d+)?/);if(!m)throw 0;i+=m[0].length;return+m[0]},h=()=>{const v=p();if(s[i]==='^'){i++;return v**h()}return v},f=()=>{let v=h();while(s[i]==='*'||s[i]==='/')v=s[i++]==='*'?v*h():v/h();return v},a=()=>{let v=f();while(s[i]==='+'||s[i]==='-')v=s[i++]==='+'?v+f():v-f();return v};
 try{const v=a();return i===s.length?v:null}catch{return null}}
const sagZahl=(v,n=4)=>Math.abs(v)>0&&Math.abs(v)<1e-4?v.toLocaleString('de-DE',{maximumSignificantDigits:3}):v.toLocaleString('de-DE',{maximumFractionDigits:Math.abs(v)>=1e4?2:n});

/* Umrechnen: Einheit → [Größe, Faktor zur Grundeinheit, Einzahl, Mehrzahl] */
const EIN={};for(const[g,l]of Object.entries({länge:[['mm|millimeter',.001,'Millimeter'],['cm|zentimeter',.01,'Zentimeter'],['m|meter',1,'Meter'],['km|kilometer',1000,'Kilometer'],['zoll|inch',.0254,'Zoll'],['fuß|fuss|feet',.3048,'Fuß'],['yard|yards',.9144,'Yard'],['meile|meilen',1609.344,'Meile','Meilen'],['seemeile|seemeilen',1852,'Seemeile','Seemeilen'],['lichtjahr|lichtjahre',9.4607e15,'Lichtjahr','Lichtjahre']],
 masse:[['mg|milligramm',1e-6,'Milligramm'],['g|gramm',.001,'Gramm'],['kg|kilo|kilogramm|kilos',1,'Kilogramm'],['pfund',.5,'Pfund'],['zentner',50,'Zentner'],['tonne|tonnen',1000,'Tonne','Tonnen'],['unze|unzen',.0283495,'Unze','Unzen'],['lbs|lb|us-pfund|amerikanische pfund',.453592,'US-Pfund']],
 volumen:[['ml|milliliter',.001,'Milliliter'],['cl|zentiliter',.01,'Zentiliter'],['l|liter',1,'Liter'],['tasse|tassen',.25,'Tasse','Tassen'],['esslöffel|el',.015,'Esslöffel'],['teelöffel|tl',.005,'Teelöffel'],['gallone|gallonen',3.78541,'US-Gallone','US-Gallonen'],['kubikmeter',1000,'Kubikmeter']],
 fläche:[['quadratmeter|qm|m²',1,'Quadratmeter'],['hektar',1e4,'Hektar'],['ar',100,'Ar'],['quadratkilometer|qkm|km²',1e6,'Quadratkilometer'],['fußballfeld|fußballfelder',7140,'Fußballfeld','Fußballfelder'],['acre|acres|morgen land',4046.86,'Acre']],
 zeit:[['sekunde|sekunden',1,'Sekunde','Sekunden'],['minute|minuten',60,'Minute','Minuten'],['stunde|stunden',3600,'Stunde','Stunden'],['tag|tage|tagen',86400,'Tag','Tage'],['woche|wochen',604800,'Woche','Wochen'],['jahr|jahre|jahren',31557600,'Jahr','Jahre']],
 tempo:[['km/h|kmh|kilometer pro stunde|stundenkilometer|kilometer in der stunde',1/3.6,'Kilometer pro Stunde'],['m/s|meter pro sekunde',1,'Meter pro Sekunde'],['mph|meilen pro stunde',.44704,'Meilen pro Stunde'],['knoten',.514444,'Knoten']],
 daten:[['byte|bytes',1,'Byte'],['kb|kilobyte',1e3,'Kilobyte'],['mb|megabyte',1e6,'Megabyte'],['gb|gigabyte',1e9,'Gigabyte'],['tb|terabyte',1e12,'Terabyte']],
 energie:[['kj|kilojoule',1,'Kilojoule'],['kcal|kilokalorien|kalorien',4.184,'Kilokalorien'],['kwh|kilowattstunde|kilowattstunden',3600,'Kilowattstunde','Kilowattstunden']],
 temperatur:[['grad|celsius|grad celsius|°c',1,'Grad Celsius'],['fahrenheit|grad fahrenheit|°f',2,'Grad Fahrenheit'],['kelvin|grad kelvin',3,'Kelvin']]}))for(const[w,f,a,b]of l)for(const k of w.split('|')){EIN[k]=[g,f,a,b||a];if(/(?:er|en?l)$/.test(k)&&k.length>4&&!/ /.test(k))EIN[k+'n']??=EIN[k]}/* „in Kilometern“ */
const EREG='('+Object.keys(EIN).sort((a,b)=>b.length-a.length).map(k=>k.replace(/[/²]/g,'\\$&')).join('|')+')';
function rechneUm(t){const g=halbe(' '+t+' ').trim();let m=g.match(new RegExp(`^(?:(?:wie ?viele?|was) (?:sind|ist|macht)|rechne|wandle)?\\s*(${NUM})\\s?${EREG}\\s+(?:in|nach|zu)\\s+${EREG}(?:\\s+um)?$`,'i')),z,a,b;if(m)[z,a,b]=[m[1],m[2],m[3]];
 else if(m=g.match(new RegExp(`^wie ?viele?\\s+${EREG}\\s+(?:sind|hat|haben|ist|entsprechen|ergeben|passen in|hat ein|sind in)\\s+(${NUM})\\s?${EREG}$`,'i')))[b,z,a]=[m[1],m[2],m[3]];else return null;
 const x=EIN[a.toLowerCase()],y=EIN[b.toLowerCase()],n=wortzahl(z);if(!x||!y||!isFinite(n)||/^grad$/i.test(b)||/^grad$/i.test(a)&&!/fahrenheit|°f|kelvin/i.test(b))return null;if(x[0]!==y[0])return`${x[3]} und ${y[3]} messen Verschiedenes, das lässt sich nicht umrechnen.`;
 let v;if(x[0]==='temperatur'){const c=x[1]===1?n:x[1]===2?(n-32)/1.8:n-273.15;v=y[1]===1?c:y[1]===2?c*1.8+32:c+273.15;v=Math.round(v*10)/10}else v=n*x[1]/y[1];
 const r=Math.abs(v)>=100?Math.round(v*10)/10:+v.toPrecision(4);return`${sagZahl(n)} ${n===1?x[2]:x[3]} sind ${Math.abs(r-v)/Math.max(1e-12,Math.abs(v))>1e-6?'rund ':''}${sagZahl(r)} ${r===1?y[2]:y[3]}.`}

/* Uhrzeit anderswo */
const WELT={'new york':'America/New_York',washington:'America/New_York',boston:'America/New_York',miami:'America/New_York',toronto:'America/Toronto',montreal:'America/Toronto',chicago:'America/Chicago',houston:'America/Chicago',dallas:'America/Chicago',denver:'America/Denver','los angeles':'America/Los_Angeles','san francisco':'America/Los_Angeles',seattle:'America/Los_Angeles','las vegas':'America/Los_Angeles',kalifornien:'America/Los_Angeles',vancouver:'America/Vancouver',hawaii:'Pacific/Honolulu',alaska:'America/Anchorage','mexiko-stadt':'America/Mexico_City',mexiko:'America/Mexico_City','são paulo':'America/Sao_Paulo','sao paulo':'America/Sao_Paulo','rio de janeiro':'America/Sao_Paulo',brasilien:'America/Sao_Paulo','buenos aires':'America/Argentina/Buenos_Aires',argentinien:'America/Argentina/Buenos_Aires',lima:'America/Lima',bogota:'America/Bogota',santiago:'America/Santiago',london:'Europe/London',england:'Europe/London',dublin:'Europe/Dublin',irland:'Europe/Dublin',lissabon:'Europe/Lisbon',portugal:'Europe/Lisbon',madrid:'Europe/Madrid',spanien:'Europe/Madrid',mallorca:'Europe/Madrid',teneriffa:'Atlantic/Canary','gran canaria':'Atlantic/Canary',paris:'Europe/Paris',frankreich:'Europe/Paris',rom:'Europe/Rome',italien:'Europe/Rome',wien:'Europe/Vienna',zürich:'Europe/Zurich',amsterdam:'Europe/Amsterdam',athen:'Europe/Athens',griechenland:'Europe/Athens',istanbul:'Europe/Istanbul',türkei:'Europe/Istanbul',antalya:'Europe/Istanbul',kiew:'Europe/Kyiv',moskau:'Europe/Moscow',russland:'Europe/Moscow',helsinki:'Europe/Helsinki',stockholm:'Europe/Stockholm',kairo:'Africa/Cairo',ägypten:'Africa/Cairo',kapstadt:'Africa/Johannesburg',südafrika:'Africa/Johannesburg',nairobi:'Africa/Nairobi',lagos:'Africa/Lagos',marokko:'Africa/Casablanca',dubai:'Asia/Dubai',teheran:'Asia/Tehran',iran:'Asia/Tehran',israel:'Asia/Jerusalem','tel aviv':'Asia/Jerusalem',mumbai:'Asia/Kolkata',delhi:'Asia/Kolkata',indien:'Asia/Kolkata',bangkok:'Asia/Bangkok',thailand:'Asia/Bangkok',vietnam:'Asia/Ho_Chi_Minh',singapur:'Asia/Singapore',bali:'Asia/Makassar',jakarta:'Asia/Jakarta','hongkong':'Asia/Hong_Kong',peking:'Asia/Shanghai',shanghai:'Asia/Shanghai',china:'Asia/Shanghai',seoul:'Asia/Seoul',südkorea:'Asia/Seoul',tokio:'Asia/Tokyo',tokyo:'Asia/Tokyo',japan:'Asia/Tokyo',sydney:'Australia/Sydney',melbourne:'Australia/Melbourne',australien:'Australia/Sydney',perth:'Australia/Perth',auckland:'Pacific/Auckland',neuseeland:'Pacific/Auckland',berlin:'Europe/Berlin',deutschland:'Europe/Berlin'};
function weltzeit(o){const z=WELT[o.toLowerCase().replace(/^der\s+/,'')];if(!z)return null;const J=jetzt(),t=J.toLocaleString('de-DE',{timeZone:z,weekday:'long',hour:'numeric',minute:'2-digit',hour12:false}).replace(/\s*Uhr/,''),[w,u]=t.split(/,?\s+(?:um\s+)?/),s=u.replace(/^0/,'').replace(/:00$/,''),h=J.toLocaleDateString('de-DE',{weekday:'long'});return`In ${namen(o)} ist es ${s} Uhr${w!==h?`, dort ist ${w}`:''}.`}

/* Vorgänge: was nach außen geht und noch offen ist. Ist es abgeschlossen, steht es nur noch im Protokoll. */
const VSTAND={wartet:'Wartet auf Sie',uebergeben:'Übergeben, nicht bestätigt',bestaetigt:'Von Ihnen bestätigt'};
const vorgang=(text,art='')=>{const v=vorgaenge.setze({text,art,status:'wartet'});notiere(text,art,'liegt bereit',v.id);return v};
const uebergib=v=>{const a=vorgaenge.items.find(q=>q.id===v.id)||v;if(a.status!=='bestaetigt'){vorgaenge.setze({...a,status:'uebergeben',wann:Date.now()});notiere(a.text,a.art||'','übergeben, nicht bestätigt',a.id)}};
/* gesendet, erledigt, abgebrochen, gescheitert */
const schliesse=(v,s)=>{vorgaenge.loesche(v.id);notiere(v.text,v.art||'',s,v.id)};
