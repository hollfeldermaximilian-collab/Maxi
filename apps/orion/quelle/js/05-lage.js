/* Kontakte und Nummern */
const norm=n=>{let d=String(n).replace(/[^\d+]/g,'').replace(/^00/,'+');if(/^0\d/.test(d))d='+49'+d.slice(1);return d};
const wa=n=>norm(n).replace('+',''),kurz=n=>norm(n).length<7;
/* zum Vorlesen in Zweiergruppen */
const sagNummer=n=>{let d=norm(n),v='';if(kurz(n))return d.split('').join(' ');if(d.startsWith('+49')){d='0'+d.slice(3)}else if(d.startsWith('+')){v='plus '+d.slice(1,3)+', ';d=d.slice(3)}const k=/^01[5-7]/.test(d)?4:Math.min(4,d.length>9?4:3);return v+d.slice(0,k).split('').join(' ')+', '+(d.slice(k).match(/\d{1,2}/g)||[]).join(' ')};
const GLEICH=[['papa','vater','vati','papi','dad','paps'],['mama','mutter','mutti','mami','mum'],['oma','großmutter','omi'],['opa','großvater','opi'],['bruder','bruderherz'],['schwester','schwesterherz'],['chef','chefin','boss']];
const NOTRUF={polizei:['Polizei','110'],feuerwehr:['Feuerwehr','112'],krankenwagen:['Rettungsdienst','112'],rettungsdienst:['Rettungsdienst','112'],notarzt:['Rettungsdienst','112'],notruf:['Notruf','112'],'ärztlichen bereitschaftsdienst':['Ärztlicher Bereitschaftsdienst','116117'],bereitschaftsdienst:['Ärztlicher Bereitschaftsdienst','116117'],telefonseelsorge:['Telefonseelsorge','08001110111'],sperrnotruf:['Sperr-Notruf','116116']};
const ohneArtikel=s=>String(s||'').trim().replace(/^(?:mein|meine|meinen|meiner|meinem|unser|unsere|unseren|den|die|der|das|dem|ein|eine|einen|einem|einer)\s+/i,'');
/* „onkel klaus“ getippt heißt Onkel Klaus */
const namen=s=>String(s||'').split(' ').map(w=>/^(?:von|vom|der|die|das|dem|den|und|aus|zu|van|de|bei)$/i.test(w)?w:gross(w)).join(' ');
function finde(s){const q=ohneArtikel(String(s||'').toLowerCase());if(!q)return[];if(NOTRUF[q])return[{name:NOTRUF[q][0],nummer:NOTRUF[q][1],fest:1}];
 const g=GLEICH.find(a=>a.includes(q))||[q],n=k=>[k.name,...(k.spitz||'').split(',')].map(v=>v.trim().toLowerCase()).filter(Boolean);
 let e=kontakte.items.filter(k=>n(k).some(v=>g.includes(v)));if(e.length)return e;e=kontakte.items.filter(k=>n(k).some(v=>v.split(/[\s-]/).includes(q)||q.length>2&&v.startsWith(q)));if(e.length)return e;
 /* Hörfehler: Lisa, Liza, Lissa */
 return q.length>3?kontakte.items.filter(k=>n(k).some(v=>v.split(/[\s-]/).some(w=>w.length>3&&aehnlich(w,q)<=(q.length>6?2:1)))):[]}
function aehnlich(a,b){if(Math.abs(a.length-b.length)>2)return 9;let v=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){const n=[i];for(let j=1;j<=b.length;j++)n[j]=Math.min(v[j]+1,n[j-1]+1,v[j-1]+(a[i-1]===b[j-1]?0:1));v=n}return v[b.length]}

/* Fristen: ein Verzeichnis für alles mit Datum */
const ARTEN={Termin:1,Vertrag:30,Rechnung:5,Versicherung:45,Fahrzeug:30,Ausweis:60,Garantie:14,Rückgabe:4,Mitgliedschaft:30,Geburtstag:7,Abgabe:7,Wartung:14,Sonstiges:7};
const faellig=f=>{let d=tagAus(f.datum);if(d&&f.art==='Geburtstag'){const h=tagNull();d=new Date(h.getFullYear(),d.getMonth(),d.getDate());if(d<h)d.setFullYear(d.getFullYear()+1)}return d};
const fName=f=>f.art==='Geburtstag'&&!/geburtstag/i.test(f.name)?'Geburtstag von '+f.name:f.name;
const offene=p=>aufgaben.items.filter(a=>!a.erledigt&&(p==null||a.projekt===p));
/* alles mit Datum an einem Stück, von .. bis */
function eintraege(von,bis){const L=[];for(const f of fristen.items){const d=faellig(f);if(d&&d>=von&&d<bis)L.push({d,zeit:/T/.test(f.datum),text:fName(f),art:f.art,liste:fristen,v:f})}
 for(const a of offene()){const d=tagAus(a.frist);if(d&&d>=von&&d<bis)L.push({d,text:a.text,art:'Aufgabe',liste:aufgaben,v:a})}
 for(const r of erinnerungen.items){if(r.art==='timer'||r.pausiert)continue;const d=new Date(r.faellig);if(d>=von&&d<bis)L.push({d,zeit:true,text:r.text,art:r.art==='wecker'?'Wecker':'Erinnerung',liste:erinnerungen,v:r})}return L.sort((a,b)=>a.d-b.d)}
function lage(){const L=[],n=new Date();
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

/* Finanzen */
const KAT=['Essen','Wohnen','Mobilität','Freizeit','Einkauf','Gesundheit','Bildung','Technik','Reise','Sonstiges','Einnahme'],KATW={Essen:/essen|restaurant|lebensmittel|supermarkt|kaffee|pizza|döner|burger|eis\b|bäcker|mittag|frühstück|rewe|edeka|aldi|lidl|netto|penny/i,Mobilität:/tank|benzin|diesel|bahn|bus\b|taxi|parken|ticket|auto|fahrrad|roller/i,Wohnen:/miete|strom|gas\b|heizung|internet|möbel/i,Freizeit:/kino|konzert|spiel|\bbar\b|sport|fitness|netflix|spotify|party/i,Gesundheit:/arzt|apotheke|zahn|medikament/i,Technik:/server|software|handy|laptop|domain|hosting|computer/i,Bildung:/schule|buch|kurs|uni\b/i,Reise:/hotel|flug|reise|urlaub/i,Einkauf:/kleidung|schuhe|amazon|geschenk/i,Einnahme:/gehalt|lohn|einnahme|taschengeld|bekommen|verdient|verkauft/i};
const katVon=t=>Object.keys(KATW).find(k=>KATW[k].test(t))||'Sonstiges';
const monat=()=>{const p=iso(jetzt()).slice(0,7),b=buchungen.items.filter(v=>v.datum?.startsWith(p));return{b,aus:b.filter(v=>v.kat!=='Einnahme').reduce((a,v)=>a+v.betrag,0),ein:b.filter(v=>v.kat==='Einnahme').reduce((a,v)=>a+v.betrag,0),fix:fristen.items.reduce((a,f)=>a+(+f.betrag||0),0)}};
const budgetSatz=m=>E.budget?m.aus>E.budget?` Das Budget ist um ${euro(m.aus-E.budget)} überschritten.`:` Vom Budget bleiben ${euro(E.budget-m.aus)}.`:'';
const finanzSatz=()=>{const m=monat(),n=jetzt().toLocaleDateString('de-DE',{month:'long'});return`Im ${n} sind ${euro(m.aus)} Ausgaben gebucht${m.ein?` und ${euro(m.ein)} Einnahmen`:''}.${m.fix?` Dazu laufen Verträge für ${euro(m.fix)} im Monat.`:''}${budgetSatz(m)}`};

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
 temperatur:[['celsius|grad celsius|°c',1,'Grad Celsius'],['fahrenheit|grad fahrenheit|°f',2,'Grad Fahrenheit'],['kelvin|grad kelvin',3,'Kelvin']]}))for(const[w,f,a,b]of l)for(const k of w.split('|'))EIN[k]=[g,f,a,b||a];
const EREG='('+Object.keys(EIN).sort((a,b)=>b.length-a.length).map(k=>k.replace(/[/²]/g,'\\$&')).join('|')+')';
function rechneUm(t){const g=halbe(' '+t+' ').trim();let m=g.match(new RegExp(`^(?:(?:wie ?viele?|was) (?:sind|ist|macht)|rechne|wandle)?\\s*(${NUM})\\s?${EREG}\\s+(?:in|nach|zu)\\s+${EREG}(?:\\s+um)?$`,'i')),z,a,b;if(m)[z,a,b]=[m[1],m[2],m[3]];
 else if(m=g.match(new RegExp(`^wie ?viele?\\s+${EREG}\\s+(?:sind|hat|haben|ist|entsprechen|ergeben|passen in|hat ein|sind in)\\s+(${NUM})\\s?${EREG}$`,'i')))[b,z,a]=[m[1],m[2],m[3]];else return null;
 const x=EIN[a.toLowerCase()],y=EIN[b.toLowerCase()],n=wortzahl(z);if(!x||!y||!isFinite(n))return null;if(x[0]!==y[0])return`${x[3]} und ${y[3]} messen Verschiedenes, das lässt sich nicht umrechnen.`;
 let v;if(x[0]==='temperatur'){const c=x[1]===1?n:x[1]===2?(n-32)/1.8:n-273.15;v=y[1]===1?c:y[1]===2?c*1.8+32:c+273.15;v=Math.round(v*10)/10}else v=n*x[1]/y[1];
 const r=Math.abs(v)>=100?Math.round(v*10)/10:+v.toPrecision(4);return`${sagZahl(n)} ${n===1?x[2]:x[3]} sind ${Math.abs(r-v)/Math.max(1e-12,Math.abs(v))>1e-6?'rund ':''}${sagZahl(r)} ${r===1?y[2]:y[3]}.`}

/* Uhrzeit anderswo */
const WELT={'new york':'America/New_York',washington:'America/New_York',boston:'America/New_York',miami:'America/New_York',toronto:'America/Toronto',montreal:'America/Toronto',chicago:'America/Chicago',houston:'America/Chicago',dallas:'America/Chicago',denver:'America/Denver','los angeles':'America/Los_Angeles','san francisco':'America/Los_Angeles',seattle:'America/Los_Angeles','las vegas':'America/Los_Angeles',kalifornien:'America/Los_Angeles',vancouver:'America/Vancouver',hawaii:'Pacific/Honolulu',alaska:'America/Anchorage','mexiko-stadt':'America/Mexico_City',mexiko:'America/Mexico_City','são paulo':'America/Sao_Paulo','sao paulo':'America/Sao_Paulo','rio de janeiro':'America/Sao_Paulo',brasilien:'America/Sao_Paulo','buenos aires':'America/Argentina/Buenos_Aires',argentinien:'America/Argentina/Buenos_Aires',lima:'America/Lima',bogota:'America/Bogota',santiago:'America/Santiago',london:'Europe/London',england:'Europe/London',dublin:'Europe/Dublin',irland:'Europe/Dublin',lissabon:'Europe/Lisbon',portugal:'Europe/Lisbon',madrid:'Europe/Madrid',spanien:'Europe/Madrid',mallorca:'Europe/Madrid',teneriffa:'Atlantic/Canary','gran canaria':'Atlantic/Canary',paris:'Europe/Paris',frankreich:'Europe/Paris',rom:'Europe/Rome',italien:'Europe/Rome',wien:'Europe/Vienna',zürich:'Europe/Zurich',amsterdam:'Europe/Amsterdam',athen:'Europe/Athens',griechenland:'Europe/Athens',istanbul:'Europe/Istanbul',türkei:'Europe/Istanbul',antalya:'Europe/Istanbul',kiew:'Europe/Kyiv',moskau:'Europe/Moscow',russland:'Europe/Moscow',helsinki:'Europe/Helsinki',stockholm:'Europe/Stockholm',kairo:'Africa/Cairo',ägypten:'Africa/Cairo',kapstadt:'Africa/Johannesburg',südafrika:'Africa/Johannesburg',nairobi:'Africa/Nairobi',lagos:'Africa/Lagos',marokko:'Africa/Casablanca',dubai:'Asia/Dubai',teheran:'Asia/Tehran',iran:'Asia/Tehran',israel:'Asia/Jerusalem','tel aviv':'Asia/Jerusalem',mumbai:'Asia/Kolkata',delhi:'Asia/Kolkata',indien:'Asia/Kolkata',bangkok:'Asia/Bangkok',thailand:'Asia/Bangkok',vietnam:'Asia/Ho_Chi_Minh',singapur:'Asia/Singapore',bali:'Asia/Makassar',jakarta:'Asia/Jakarta','hongkong':'Asia/Hong_Kong',peking:'Asia/Shanghai',shanghai:'Asia/Shanghai',china:'Asia/Shanghai',seoul:'Asia/Seoul',südkorea:'Asia/Seoul',tokio:'Asia/Tokyo',tokyo:'Asia/Tokyo',japan:'Asia/Tokyo',sydney:'Australia/Sydney',melbourne:'Australia/Melbourne',australien:'Australia/Sydney',perth:'Australia/Perth',auckland:'Pacific/Auckland',neuseeland:'Pacific/Auckland',berlin:'Europe/Berlin',deutschland:'Europe/Berlin'};
function weltzeit(o){const z=WELT[o.toLowerCase().replace(/^der\s+/,'')];if(!z)return null;const J=jetzt(),t=J.toLocaleString('de-DE',{timeZone:z,weekday:'long',hour:'numeric',minute:'2-digit',hour12:false}).replace(/\s*Uhr/,''),[w,u]=t.split(/,?\s+(?:um\s+)?/),s=u.replace(/^0/,'').replace(/:00$/,''),h=J.toLocaleDateString('de-DE',{weekday:'long'});return`In ${gross(o)} ist es ${s} Uhr${w!==h?`, dort ist ${w}`:''}.`}

/* Vorgänge: alles, was nach außen geht, mit ehrlichem Stand */
const VSTAND={wartet:'Wartet auf Sie',uebergeben:'Übergeben, Ergebnis offen',bestaetigt:'Von Ihnen bestätigt'};
const vorgang=t=>vorgaenge.setze({text:t,status:'wartet'});
const uebergib=v=>{const a=vorgaenge.items.find(q=>q.id===v.id)||v;if(a.status!=='bestaetigt'){vorgaenge.setze({...a,status:'uebergeben',wann:Date.now()});notiere('Übergeben: '+a.text)}};
