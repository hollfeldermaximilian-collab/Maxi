/* Zahlen, Uhrzeiten, Daten und Dauern, so wie man sie ausspricht */
const TAGE=['sonntag','montag','dienstag','mittwoch','donnerstag','freitag','samstag'],MONATE=['januar','februar','märz','april','mai','juni','juli','august','september','oktober','november','dezember'];
const WORTE=(()=>{const e=['null','ein','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf','dreizehn','vierzehn','fünfzehn','sechzehn','siebzehn','achtzehn','neunzehn'],z=['','','zwanzig','dreißig','vierzig','fünfzig','sechzig','siebzig','achtzig','neunzig'],o={eins:1,zwo:2,eine:1,einer:1,einem:1,einen:1,eines:1,'ne':1,'nem':1,'ner':1,'nen':1};e.forEach((w,i)=>o[w]=i);for(let i=20;i<100;i++)o[(i%10?e[i%10]+'und':'')+z[i/10|0]]=i;return o})();
const NW=Object.keys(WORTE).sort((a,b)=>b.length-a.length).join('|'),NUM=`(?:\\d+(?:[.,]\\d+)?|${NW})`;
function wortzahl(w){w=String(w).toLowerCase().replace(/\s+/g,'').replace(/ss(?=ig)/g,'ß');if(/^\d+([.,]\d+)?$/.test(w))return parseFloat(w.replace(',','.'));if(w in WORTE)return WORTE[w];let m;
 if(m=w.match(/^(.*?)million(?:en)?(?:und)?(.*)$/)){const a=m[1]?wortzahl(m[1]):1,b=m[2]?wortzahl(m[2]):0;return a*1e6+b}
 if(m=w.match(/^(.*?)tausend(?:und)?(.*)$/)){const a=m[1]?wortzahl(m[1]):1,b=m[2]?wortzahl(m[2]):0;return a*1e3+b}
 if(m=w.match(/^(.*?)hundert(?:und)?(.*)$/)){const a=m[1]?wortzahl(m[1]):1,b=m[2]?wortzahl(m[2]):0;return a*100+b}return NaN}
/* ersetzt ausgeschriebene Zahlen im Text durch Ziffern, „ein“ und „eine“ bleiben stehen */
const alsZiffern=t=>t.replace(/[a-zäöüß]+/gi,w=>{if(/^(ein|eine|einer|einem|einen|eines|ne|nem|ner|nen)$/i.test(w))return w;const l=w.toLowerCase();if(!/(null|eins|zwei|zwo|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwanzig|ßig|zig|hundert|tausend|million)/.test(l))return w;const n=wortzahl(l);return isFinite(n)?String(n):w});
/* Telefonnummern: einzelne Ziffern, Zweiergruppen, „doppel fünf“, „zwo“, „plus“ */
function ziffern(t){let s='',fremd=0,mal=1;for(const w of t.toLowerCase().replace(/([+/\-().,])/g,' $1 ').replace(/(\d)\s*(?=\d)/g,'$1').split(/\s+/).filter(Boolean)){
  if(/^\d+$/.test(w)){s+=mal>1&&w.length===1?w.repeat(mal):w;mal=1}else if(w==='+'||w==='plus'){if(!s)s='+'}else if(/^(doppel|doppelt|zweimal|zwomal)$/.test(w))mal=2;else if(/^dreimal$/.test(w))mal=3;
  else if(/^doppel./.test(w)&&WORTE[w.slice(6)]<10)s+=String(WORTE[w.slice(6)]).repeat(2);
  else{const n=wortzahl(w);if(isFinite(n)){s+=String(n).repeat(mal);mal=1}else if(!/^(die|der|das|nummer|ist|lautet|und|dann|also|äh|ähm|ja|sie|seine|ihre|meine|telefonnummer|handynummer|vorwahl|strich|minus|schrägstrich|punkt|komma|ziffer|wieder|noch|mal|einmal|okay|von|[/\-().,])$/.test(w))fremd++}}
 return s.replace(/\D/g,'').length>fremd*2?s:''}
const tagNull=(d=new Date())=>{d=new Date(d);d.setHours(0,0,0,0);return d};
const plusTage=(d,n)=>{d=new Date(d);d.setDate(d.getDate()+n);return d};
const iso=d=>{const z=n=>String(n).padStart(2,'0');return`${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`};
const tagAus=s=>{const m=String(s||'').match(/^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/);if(!m)return null;const d=new Date(+m[1],m[2]-1,+m[3],+(m[4]||0),+(m[5]||0));return isNaN(d)?null:d};
const inTagen=d=>Math.round((tagNull(d)-tagNull())/864e5);
const datumLang=(d,wt)=>d.toLocaleDateString('de-DE',{...(wt?{weekday:'long'}:{}),day:'numeric',month:'long',...(d.getFullYear()!==new Date().getFullYear()&&Math.abs(inTagen(d))>200?{year:'numeric'}:{})});
const sagTag=d=>{const n=inTagen(d);return n===0?'heute':n===1?'morgen':n===2?'übermorgen':n===-1?'gestern':n<0?`seit ${-n} Tagen überfällig`:n<7?d.toLocaleDateString('de-DE',{weekday:'long'}):datumLang(d)};
/* für Fristen: „gestern“ allein ließe offen, ob es noch aussteht */
const spaetS=d=>inTagen(d)===-1?'seit gestern überfällig':sagTag(d);
const amTag=d=>{const n=inTagen(d);return n<3?sagTag(d):'am '+sagTag(d)};
/* nach „steht für“: morgen, Dienstag, Freitag, den 8. Januar, den 30. März */
const fuerTag=d=>{const n=inTagen(d);return n>=0&&n<7||n===-1?sagTag(d):`${n>0&&n<14?d.toLocaleDateString('de-DE',{weekday:'long'})+', ':''}den ${datumLang(d)}`};
const euro=n=>(+n||0).toLocaleString('de-DE',{style:'currency',currency:'EUR'});
const zahl=s=>{s=String(s??'').replace(/[^\d,.-]/g,'');if(/,\d{1,2}$/.test(s))s=s.replace(/\./g,'').replace(',','.');else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');else s=s.replace(/,/g,'');const n=parseFloat(s);return isFinite(n)?n:NaN};

/* Feste und bewegliche Tage */
const ostern=j=>{const a=j%19,b=j/100|0,c=j%100,d=b>>2,e=b%4,f=(b+8)/25|0,g=(b-f+1)/3|0,h=(19*a+b-d-g+15)%30,i=c>>2,k=c%4,l=(32+2*e+2*i-h-k)%7,m=(a+11*h+22*l)/451|0,n=h+l-7*m+114;return new Date(j,(n/31|0)-1,n%31+1)};
const FEST={neujahr:j=>new Date(j,0,1),'heilige drei könige':j=>new Date(j,0,6),valentinstag:j=>new Date(j,1,14),rosenmontag:j=>plusTage(ostern(j),-48),aschermittwoch:j=>plusTage(ostern(j),-46),karfreitag:j=>plusTage(ostern(j),-2),ostermontag:j=>plusTage(ostern(j),1),ostersonntag:ostern,ostern:ostern,'tag der arbeit':j=>new Date(j,4,1),muttertag:j=>{const d=new Date(j,4,1);return plusTage(d,(7-d.getDay())%7+7)},vatertag:j=>plusTage(ostern(j),39),'christi himmelfahrt':j=>plusTage(ostern(j),39),himmelfahrt:j=>plusTage(ostern(j),39),pfingstmontag:j=>plusTage(ostern(j),50),pfingstsonntag:j=>plusTage(ostern(j),49),pfingsten:j=>plusTage(ostern(j),49),fronleichnam:j=>plusTage(ostern(j),60),'tag der deutschen einheit':j=>new Date(j,9,3),reformationstag:j=>new Date(j,9,31),halloween:j=>new Date(j,9,31),allerheiligen:j=>new Date(j,10,1),nikolaus:j=>new Date(j,11,6),'heiligabend':j=>new Date(j,11,24),'heiliger abend':j=>new Date(j,11,24),'erster weihnachtstag':j=>new Date(j,11,25),'zweiter weihnachtstag':j=>new Date(j,11,26),weihnachten:j=>new Date(j,11,24),silvester:j=>new Date(j,11,31),'erster advent':j=>{const d=new Date(j,11,24);return plusTage(d,-d.getDay()-21)},sommeranfang:j=>new Date(j,5,21),winteranfang:j=>new Date(j,11,21)};
const FREI=['neujahr','karfreitag','ostermontag','tag der arbeit','christi himmelfahrt','pfingstmontag','tag der deutschen einheit','erster weihnachtstag','zweiter weihnachtstag'];
const festAm=(n,ab=tagNull())=>{let d=FEST[n](ab.getFullYear());if(d<ab)d=FEST[n](ab.getFullYear()+1);return d};
const feiertagAm=d=>FREI.find(n=>+FEST[n](d.getFullYear())===+tagNull(d));
const kw=d=>{d=tagNull(d);d.setDate(d.getDate()+3-(d.getDay()+6)%7);const e=new Date(d.getFullYear(),0,4);return 1+Math.round(((d-e)/864e5-3+(e.getDay()+6)%7)/7)};

/* Dauer: „anderthalb Stunden“, „eine Stunde 20“, „fünf Minuten dreißig“ */
const EINHEIT=u=>/^(sek|s$)/i.test(u)?1e3:/^(min|m$)/i.test(u)?6e4:/^(st|h$)/i.test(u)?36e5:/^tag/i.test(u)?864e5:/^woche/i.test(u)?6048e5:/^monat/i.test(u)?2592e6:31536e6;
const DEINH='(?:sekunden?|sek|minuten?|min|stunden?|std|h|tage?n?|wochen?)';
const halbe=t=>t.replace(/\s(?:anderthalb|eineinhalb|einundhalb|ein ?einhalb)(?=\s)/gi,' 1,5').replace(new RegExp(`\\s(zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)einhalb(?=\\s)`,'gi'),(_,w)=>' '+WORTE[w.toLowerCase()]+',5')
 .replace(/\s(?:(?:eine[rn]?|ne|ner)\s)?halben?\s?stunde(?=\s)/gi,' 30 minuten').replace(/\s(?:(?:eine[rn]?|ne|ner)\s)?dreiviertel\s?stunde(?=\s)/gi,' 45 minuten').replace(/\s(?:(?:eine[rn]?|ne|ner)\s)?viertel\s?stunde(?=\s)/gi,' 15 minuten').replace(/\s(?:(?:eine[rn]?|ne|ner)\s)?halben?\s?minute(?=\s)/gi,' 30 sekunden').replace(/\s(\d+):(\d\d)\s(?:minuten?|min)(?=\s)/gi,' $1 minuten $2 sekunden').replace(/\s(\d+):(\d\d)\s(?:stunden?|std)(?=\s)/gi,' $1 stunden $2 minuten');
function dauerAus(t,vor=''){t=halbe(' '+t.replace(/(?<!\d)([,;!?])|([,;!?])(?!\d)/g,' $1$2 ').replace(/\s+/g,' ').trim()+' ');const r=new RegExp(`${vor}\\s(${NUM})\\s?-?(${DEINH})(?:\\s(?:und\\s)?(${NUM})\\s?(${DEINH})|\\s(?:und\\s)?(\\d{1,2}|${NW})(?=\\s(?!uhr|${DEINH})))?(?:\\s(?:und\\s)?(${NUM})\\s?(sekunden?|sek))?(?=\\s)`,'i'),m=t.match(r);if(!m)return null;
 const a=wortzahl(m[1]),e=EINHEIT(m[2]);let ms=a*e,treffer=m[0];if(m[4])ms+=wortzahl(m[3])*EINHEIT(m[4]);else if(m[5]&&/^(st|h|min)/i.test(m[2])&&!/^(ein|eine|einen|einem|einer|ne|nen|ner|nem)$/i.test(m[5]))ms+=wortzahl(m[5])*e/60;else if(m[5])treffer=treffer.slice(0,treffer.toLowerCase().lastIndexOf(m[5].toLowerCase())).replace(/\s(und\s)?$/,'');
 if(m[7])ms+=wortzahl(m[6])*1e3;return{ms:Math.round(ms),rest:glatt(t.replace(treffer,' '))}}
const glatt=t=>t.replace(/\s+/g,' ').replace(/\s+([,;!?])/g,'$1').replace(/^[\s,;:]+|[\s,;:]+$/g,'');
const sagDauer=ms=>{let s=Math.max(0,Math.round(ms/1e3));if(s>=864e2){const t=Math.floor(s/864e2),h=Math.round((s%864e2)/3600);return(t===1?'ein Tag':t+' Tage')+(h&&t<7?` und ${h===1?'eine Stunde':h+' Stunden'}`:'')}const h=Math.floor(s/3600),m=Math.floor(s/60)%60,r=s%60,t=[];if(h)t.push(h===1?'eine Stunde':h+' Stunden');if(m)t.push(m===1?'eine Minute':m+' Minuten');if(r&&!h)t.push(r===1?'eine Sekunde':r+' Sekunden');return t.length?t.join(' und '):'null Sekunden'};

/* Uhrzeit und Datum in einem Satz. o.ab: Stunden davor gelten als Nachmittag, o.weck: nächster Morgen statt Abend */
const TZEIT={früh:8,morgen:8,morgens:8,vormittag:10,vormittags:10,mittag:12,mittags:12,nachmittag:15,nachmittags:15,abend:19,abends:19,nacht:22,nachts:22};
const WT='(?:'+TAGE.join('|')+'|sonnabend)',MO='(?:'+MONATE.join('|')+'|jänner)';
const ORD=(()=>{const o={},e=['','erste','zweite','dritte','vierte','fünfte','sechste','siebte','achte','neunte','zehnte','elfte','zwölfte'];for(let i=1;i<32;i++)o[e[i]||(i<20?Object.keys(WORTE).find(k=>WORTE[k]===i)+'te':Object.keys(WORTE).find(k=>WORTE[k]===i)+'ste')]=i;return o})(),OW='(?:'+Object.keys(ORD).sort((a,b)=>b.length-a.length).map(w=>w+'[nr]?').join('|')+')';
const FW=Object.keys(FEST).sort((a,b)=>b.length-a.length).join('|');
function datumAus(roh,o={}){const J=new Date();let t=' '+roh.replace(/(?<!\d)([,;!?])|([,;!?])(?!\d)/g,' $1$2 ').replace(/\s+/g,' ').trim()+' ',d=null,h=null,mi=0,tz=null,fest=null,m;
 t=t.replace(new RegExp(`\\s(${WT})(früh|morgen|vormittag|mittag|nachmittag|abend|nacht)(?=\\s)`,'gi'),(_,a,b)=>` ${a} ${/morgen/i.test(b)?'früh':b}`).replace(/\ssonnabend(?=\s)/gi,' samstag');
 const raus=s=>{t=t.replace(s,' ').replace(/\s+/g,' ')},re=(s)=>new RegExp(s+'(?=\\s)','i'),V='(?:\\s(?:bis|am|für|ab|zum|vom|von|den|der|auf|seit))*(?:\\s(?:den|dem|der|zum))?';
 /* Dauer ab jetzt */
 const in1=re(`\\s${WT}\\sin\\s${NUM}\\swochen?`).test(t)?null:dauerAus(t,'\\sin');if(in1&&!/^\s*$/.test(t)){const ein=t.match(re(`\\sin\\s${NUM}\\s?-?(tage?n?|wochen?)`));if(ein){d=plusTage(tagNull(),Math.round(in1.ms/864e5));t=' '+in1.rest+' '}else return{d:new Date(+J+in1.ms),zeit:true,tag:true,rest:in1.rest,in:true}}
 else if(m=t.match(re(`\\s(?:in|heute in)\\s(${NUM})\\s(monate?n?|jahre?n?)`))){d=tagNull();const n=wortzahl(m[1]);/^m/i.test(m[2])?d.setMonth(d.getMonth()+n):d.setFullYear(d.getFullYear()+n);raus(m[0])}
 /* Tageszeit am Tag */
 if(m=t.match(new RegExp(`\\s(heute|morgen|übermorgen|gestern|${WT})\\s(früh|morgen|vormittag|mittag|nachmittag|abend|nacht)(?=\\s)`,'i'))){tz=m[2].toLowerCase();t=t.replace(m[0],' '+m[1]+' ')}
 else if(m=t.match(re('\\s(?:am\\s(?:frühen\\s|späten\\s)?(morgen|vormittag|mittag|nachmittag|abend)|in\\sder\\s(nacht|früh)|(morgens|vormittags|mittags|nachmittags|abends|nachts))'))){tz=(m[1]||m[2]||m[3]).toLowerCase();raus(m[0])}
 /* Uhrzeit */
 const U='(?:\\s(?:um|ab|gegen|bis|auf|so gegen|für|punkt))*',P='(?:\\s(?:um|ab|gegen|so gegen|punkt|auf|bis))',setz2=(a,b)=>{h=a;mi=b;raus(m[0])};
 if((m=t.match(re(U+'\\s(\\d{1,2}):(\\d\\d)(?:\\s?uhr)?'))||t.match(re(U+'\\s(\\d{1,2})\\.(\\d\\d)\\s?uhr'))||t.match(re('\\s(?:um|gegen)\\s(\\d{1,2})\\.(\\d\\d)')))&&+m[1]<25&&+m[2]<60)setz2(+m[1],+m[2]);
 else if(m=t.match(re(U+`\\s(?:(${NUM}|viertel)\\s(?:minuten\\s)?(vor|nach)\\s)?halb\\s(${NUM})`))){const v=m[1]?(/viertel/i.test(m[1])?15:wortzahl(m[1]))*(/vor/i.test(m[2])?-1:1):0;setz2((wortzahl(m[3])+23)%24,30+v)}
 else if(m=t.match(re(U+`\\s(viertel|${NUM})\\s(?:minuten\\s)?(vor|nach)\\s(${NUM})(?:\\s?uhr)?`))){const v=/viertel/i.test(m[1])?15:wortzahl(m[1]),n=wortzahl(m[3]);/vor/i.test(m[2])?setz2((n+23)%24,60-v):setz2(n,v)}
 else if(m=t.match(re(U+`\\s(dreiviertel|viertel)\\s(${NUM})`)))setz2((wortzahl(m[2])+23)%24,/^drei/i.test(m[1])?45:15);
 else if(m=t.match(new RegExp(U+`\\s(${NUM})\\s?uhr(?:\\s(?:und\\s)?(\\d{1,2}|${NW}))?(?=\\s)`,'i'))){let b=m[2]&&!/^(ein|eine|einen|einem|einer|ne|nen|ner|nem)$/i.test(m[2])?wortzahl(m[2]):0;if(m[2]&&(b<5||b>59)){m[0]=m[0].slice(0,m[0].toLowerCase().lastIndexOf('uhr')+3);b=0}setz2(wortzahl(m[1]),b)}
 else if(m=t.match(re('\\s(?:um\\s)?mitternacht')))setz2(24,0);
 else if((m=t.match(new RegExp(P+`\\s(${NUM})(?=\\s(?!(?:euro|€|minuten?|prozent|%|grad|tage?n?|stunden?|personen|leute|uhr|mal|kilo|gramm|liter|meter|kilometer|jahren?|\\.)\\s))`,'i')))&&!/^(ein|eine|einen|einem|einer|ne|nen|ner|nem)$/i.test(m[1])&&wortzahl(m[1])<25&&!/[.,]/.test(m[1]))setz2(wortzahl(m[1]),0);
 if(h!=null&&(m=t.match(re('\\s(früh|morgens|abends|nachts|nachmittags|mittags|vormittags)')))){tz??=m[1].toLowerCase();raus(m[0])}
 /* Tag */
 const nw=t.match(re(V+'\\s(?:der\\s|in\\sder\\s)?(nächste[rn]?|kommende[rn]?|diese[rn]?|übernächste[rn]?)\\swoche')),wo=nw?(/über/i.test(nw[1])?2:/dies/i.test(nw[1])?0:1):null,mo=()=>plusTage(tagNull(),-(J.getDay()+6)%7);
 if(d);
 else if(m=t.match(re(V+`\\s(heute|übermorgen|vorgestern|gestern|morgen)`))){d=plusTage(tagNull(),{heute:0,morgen:1,übermorgen:2,gestern:-1,vorgestern:-2}[m[1].toLowerCase()]);raus(m[0])}
 else if(m=t.match(re(V+`(?:\\s(nächste[nrs]?|kommende[nrs]?|diese[nrs]?|übernächste[nrs]?))?\\s(${WT})(?:\\sin\\s(${NUM})\\swochen?)?`))){const i=TAGE.indexOf(m[2].toLowerCase());if(nw){raus(m[0]);raus(nw[0]);d=plusTage(mo(),7*wo+(i+6)%7)}else{d=plusTage(tagNull(),(i-J.getDay()+7)%7||7);if(/^über/i.test(m[1]||''))d=plusTage(d,7);if(m[3])d=plusTage(d,7*wortzahl(m[3]));raus(m[0])}}
 else if((m=t.match(re(V+`\\s(\\d{1,2})\\.\\s?(\\d{1,2})\\.?(?:\\s?(\\d{4}|\\d\\d))?`)))&&+m[1]<32&&+m[2]<13&&+m[1]&&+m[2]){d=new Date(m[3]?(m[3].length<3?2000+ +m[3]:+m[3]):J.getFullYear(),m[2]-1,+m[1]);if(!m[3]&&d<tagNull()&&!o.zurück)d.setFullYear(d.getFullYear()+1);raus(m[0])}
 else if(m=t.match(re(V+`\\s(?:(\\d{1,2})\\.?|(${OW}))\\s(${MO})(?:\\s(\\d{4}))?`))){const g=+(m[1]||ORD[m[2].toLowerCase().replace(/[nr]$/,'')]),k=/jänner/i.test(m[3])?0:MONATE.indexOf(m[3].toLowerCase());d=new Date(m[4]?+m[4]:J.getFullYear(),k,g);if(!m[4]&&d<tagNull()&&!o.zurück)d.setFullYear(d.getFullYear()+1);raus(m[0])}
 else if(m=t.match(re(`\\s(?:am|bis zum|bis|zum|den|vom)(?:\\sden|\\sdem)?\\s(?:(\\d{1,2})\\.|(${OW}))(?:\\s(?:dieses|des|nächsten)\\smonats?)?`))){const g=+(m[1]||ORD[m[2].toLowerCase().replace(/[nr]$/,'')]);if(g&&g<32){d=new Date(J.getFullYear(),J.getMonth()+(/nächsten/i.test(m[0])?1:0),g);if(d<tagNull())d=new Date(J.getFullYear(),J.getMonth()+1,g);raus(m[0])}}
 else if(m=t.match(re(V+`\\s(?:(?:am|zu|an|nach)\\s)?(${FW})`))){fest=m[1].toLowerCase();d=festAm(fest);raus(m[0])}
 else if(m=t.match(re(V+'\\s(?:(?:zum|am)\\s)?(ende|anfang|mitte)\\s(?:des\\s|der\\s|vom\\s)?(nächsten\\s|kommenden\\s|dieses\\s|diesen\\s)?(monats?|woche|jahres?|'+MO+')'))){const n=/nächst|kommend/i.test(m[2]||'')?1:0,w=m[1].toLowerCase(),x=m[3].toLowerCase();if(/^woche/.test(x))d=plusTage(mo(),7*n+(w==='ende'?4:w==='mitte'?2:0));else if(/^jahr/.test(x))d=w==='ende'?new Date(J.getFullYear()+n,11,31):w==='mitte'?new Date(J.getFullYear()+n,6,1):new Date(J.getFullYear()+n,0,2);else{let j=J.getFullYear(),k=/^monat/.test(x)?J.getMonth()+n:MONATE.indexOf(x);if(!/^monat/.test(x)&&k<J.getMonth())j++;d=w==='ende'?new Date(j,k+1,0):new Date(j,k,w==='mitte'?15:1)}if(d<tagNull()&&w!=='ende')d=plusTage(tagNull(),1);raus(m[0])}
 else if(m=t.match(re(V+'\\s(?:zum\\s)?monatsende'))){d=new Date(J.getFullYear(),J.getMonth()+1,0);raus(m[0])}
 else if(m=t.match(re(V+'\\s(?:am\\s)?(nächste[sn]?\\s|kommende[sn]?\\s|diese[sn]?\\s)?wochenende'))){d=plusTage(tagNull(),(6-J.getDay()+7)%7);if(/nächst/i.test(m[1]||'')&&inTagen(d)<3)d=plusTage(d,7);raus(m[0])}
 else if(nw&&wo){d=plusTage(mo(),7*wo);raus(nw[0])}
 else if(m=t.match(re(V+'\\s(?:im\\s)?nächste[nrm]?\\smonat'))){d=new Date(J.getFullYear(),J.getMonth()+1,1);raus(m[0])}
 else if(m=t.match(re(V+'\\s(?:im\\s)?nächste[nms]?\\sjahr'))){d=new Date(J.getFullYear()+1,0,2);raus(m[0])}
 /* zusammensetzen */
 let zeit=h!=null,grob=false;const tag=!!d;if(h==null&&tz){h=TZEIT[tz]??9;mi=0;zeit=true;grob=true;if(tz==='nacht'&&!d&&J.getHours()>=22)d=plusTage(tagNull(),1),h=0}
 else if(zeit&&h<=12){if(tz){if(/abend|nachmittag/.test(tz)&&h<12)h+=12;else if(/^mittag/.test(tz)&&h<5)h+=12;else if(/nacht/.test(tz)&&h===12)h=24;else if(/nacht/.test(tz)&&h>8&&h<12)h+=12}
  else if(o.ab&&h&&h<o.ab)h+=12;else if(!tag&&!o.weck&&h&&h<12){const a=new Date(tagNull());a.setHours(h,mi);if(a<J)h+=12;const b=new Date(tagNull());b.setHours(h,mi);if(b<J)h-=12}}
 if(zeit){d??=tagNull();d=new Date(d);d.setHours(h,mi,0,0);if(d<J&&!tag)d=plusTage(d,1);else if(d<J&&inTagen(d)===0&&tag&&h<12&&!tz&&!o.zurück){const e=new Date(d);e.setHours(h+12);if(e>J)d=e}}
 return{d,zeit,grob,fest,tag,rest:glatt(t)}}
const uhrS=d=>{const m=d.getMinutes();return d.getHours()+(m?':'+String(m).padStart(2,'0'):'')+' Uhr'};
const wannSatz=d=>`${inTagen(d)?amTag(d)+' ':''}um ${uhrS(d)}`.trim();
