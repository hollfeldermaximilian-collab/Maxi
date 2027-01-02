/* Der Anfang: was L.E.O. über den Nutzer weiß (UEBERICH), was er auf dem Gerät darf (ERLAUBT), der geführte Start (GEFUEHRT) und das Laden einer Sicherung.
   Die ersten beiden sind Bausteine: Dieselben Felder stehen im Start und in den Einstellungen. */
E.ueberich??=0;KONTOFELDER.push('ueberich');

const UEBERICH=(()=>{
 const LEBEN=['Schule','Ausbildung','Studium','Angestellt','Selbstständig','Haushalt','Elternzeit','Rente','Auf Jobsuche'],
  MAG=['Musik','Filme','Gaming','Sport','Fitness','Autos','Technik','Programmieren','Kochen','Reisen','Natur','Tiere','Fotografie','Bücher','Kunst','Geschichte'],LANG=300;
 const alterAus=s=>{const n=parseInt(String(s??'').match(/\d{1,3}/)?.[0]??'',10);return n>4&&n<121?n:0},alterHier=()=>(typeof alterJetzt==='function'&&alterJetzt())||alterAus(E.alter);
 /* Das Land steht schon da: nach der Zeitzone, sonst nach der Sprache des Geräts */
 const landVor=()=>{const z={'Europe/Berlin':'Deutschland','Europe/Busingen':'Deutschland','Europe/Vienna':'Österreich','Europe/Zurich':'Schweiz','Europe/Vaduz':'Liechtenstein','Europe/Luxembourg':'Luxemburg'}[Intl.DateTimeFormat().resolvedOptions().timeZone],r=(navigator.language||'').split('-')[1];if(z)return z;try{return r?new Intl.DisplayNames('de',{type:'region'}).of(r.toUpperCase()):'Deutschland'}catch{return'Deutschland'}};
 const TEILE={umstaende:['Lebenssituation',LEBEN],interessen:['Interessen',MAG]};
 /* Was fehlt noch? Namen der Angaben, in der Reihenfolge des Starts */
 const fehlt=()=>[!E.name&&'Name',!alterHier()&&'Alter',!hierName()&&'Ort',!E.land&&'Land',!E.umstaende&&'Lebenssituation',!E.interessen&&'Interessen'].filter(Boolean);
 const merk=(k,v)=>{if(E[k]===v)return;E[k]=v;sichere()};

 /* Eine Zeile mit Eingabe. nimm(v) speichert und gibt bei Unsinn einen Satz zurück, ist() nennt den jetzigen Wert. */
 function zeile(id,name,attrs,ist,nimm){const e=el('input',{id,autocomplete:'off',spellcheck:'false',...attrs}),los=()=>{const v=e.value.replace(/\s+/g,' ').trim(),f=v===String(ist()||'')?'':nimm(v)||'';e.setAttribute('aria-invalid',String(!!f));return f};
  e.value=ist()||'';e.addEventListener('change',()=>{const f=los();if(f)(e.closest('#einr')?GEFUEHRT.sag:toast)(f)});return{k:el('label',{},el('span',{text:name}),e),e,los,zeig(){if(document.activeElement!==e)e.value=ist()||''}}}
 const felder=(p,start)=>({
  name:zeile(p+'name','Name',{autocomplete:'given-name',placeholder:'Vorname',maxlength:'60'},()=>E.name,v=>{if(v&&geheimnis(v))return geheimSatz();merk('name',v)}),
  alter:zeile(p+'alter','Alter',{inputmode:'numeric',placeholder:'Jahre',maxlength:'3'},()=>alterHier()||'',v=>{if(!v){merk('alter','');return}const n=alterAus(v);if(!n)return'Das Alter brauche ich als Zahl.';merk('alter',String(n))}),
  hier:zeile(p+'hierort',start?'Standort':'Jetziger Ort',{placeholder:'Stadt oder Ort',maxlength:'60'},hierName,v=>{if(!v){if(E.hier)hierSetzen(null);return}if(!hierNehmen(v))return'Diesen Ort habe ich nicht verstanden.'}),
  ort:zeile(p+'ort','Wohnort',{placeholder:'Stadt oder Ort',maxlength:'60'},()=>E.ort,v=>merk('ort',gross(v))),
  land:zeile(p+'land','Land',{autocomplete:'country-name',maxlength:'40'},()=>E.land||landVor(),v=>merk('land',v?gross(v):''))});

 /* Ankreuzen: bekannte Wörter, dazu alles, was der Nutzer selbst gesagt oder eingetippt hat */
 function auswahl(k){const[name,L]=TEILE[k],gruppe=el('div',{class:'chips',role:'group','aria-label':name}),eigen=el('input',{placeholder:'+ Eigenes','aria-label':name+', eigene Angabe',autocomplete:'off',maxlength:'60',enterkeyhint:'done'});let war=null;
  const an=()=>teile(E[k]||''),gleich=(a,b)=>a.toLowerCase()===b.toLowerCase(),setz=l=>merk(k,l.join(', ').slice(0,LANG)),
   um=w=>{const l=an();setz(l.some(v=>gleich(v,w))?l.filter(v=>!gleich(v,w)):[...l,w])},
   dazu=()=>{const v=eigen.value.replace(/\s+/g,' ').trim();eigen.value='';if(!v)return;if(geheimnis(v))return toast(geheimSatz());const l=an();setz([...l,...teile(v).map(gross).filter(w=>!l.some(x=>gleich(x,w)))]);zeig()};
  eigen.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();dazu()}});eigen.addEventListener('blur',dazu);
  const zeig=()=>{const s=E[k]||'';if(s===war)return;war=s;const l=an(),alle=[...L,...l.filter(v=>!L.some(w=>gleich(v,w)))];
   for(const b of[...gruppe.querySelectorAll('button')])if(!alle.includes(b.textContent))b.remove();
   for(const w of alle){let b=[...gruppe.querySelectorAll('button')].find(b=>b.textContent===w);if(!b){b=el('button',{type:'button',text:w,on:{click:()=>{um(w);zeig()}}});eigen.isConnected||eigen.parentNode===gruppe?gruppe.insertBefore(b,eigen):gruppe.append(b)}b.setAttribute('aria-pressed',String(l.some(v=>gleich(v,w))))}};
  gruppe.append(eigen);zeig();return{k:gruppe,zeig,los:dazu}}

 /* Den Standort vom Gerät holen: fragt die Ortung nur hier, nach einem Klick */
 async function ortHolenJetzt(){const s=(await huelle.tu('freigabe.frage',{art:'standort'}).catch(()=>null))?.stand;ortRecht=s||ortRecht;
  if(s==='abgelehnt'){huelle.tu('freigabe.oeffne',{art:'standort'}).catch(()=>{});throw Error(ds('Die Ortung ist abgelehnt. Die Einstellungen sind offen, dort erlauben Sie sie. Eintippen geht auch.','Die Ortung ist abgelehnt. Die Einstellungen sind offen, dort erlaubst du sie. Eintippen geht auch.'))}
  const d=await ortHolen(true);if(!d)throw Error(ds('Der Standort kam nicht an. Tippen Sie den Ort bitte ein.','Der Standort kam nicht an. Tipp den Ort bitte ein.'));if(E.hier)hierSetzen(null);return d}
 function ortKnopf(nach,sag){if(!kannHuelle('ort.lesen'))return null;const t=el('span',{text:'Standort übernehmen'}),b=el('button',{type:'button',class:'taste ortknopf',on:{click:async()=>{b.disabled=true;t.textContent='Einen Moment …';try{nach(await ortHolenJetzt())}catch(e){sag(e.message)}b.disabled=false;t.textContent='Standort übernehmen'}}},icon('weg'),t);return b}
 const wohin=()=>`Gespeichert: ${ortSpeicher==='…'?'nur für '+ds('Sie','dich'):ortSpeicher}. Claude bekommt die Angaben mit ${ds('Ihren','deinen')} Fragen.`;

 /* Tafel „Über Sie“ */
 const F=felder('e-'),A={umstaende:auswahl('umstaende'),interessen:auswahl('interessen')},hinweis=el('p',{class:'erkl'}),wo=el('p',{class:'erkl'}),knopf=ortKnopf(()=>zeig(),t=>toast(t,0,0,9e3)),kh=el('h2',{text:'Interessen'}),kl2=el('h2',{text:'Lebenssituation'});
 $('t-profil').append(el('div',{class:'gruppe'},F.name.k,F.alter.k),el('div',{class:'gruppe'},F.hier.k,F.ort.k,F.land.k),...(knopf?[knopf]:[]),hinweis,kl2,A.umstaende.k,kh,A.interessen.k,wo);
 function zeig(){for(const f of Object.values(F))f.zeig();for(const a of Object.values(A))a.zeig();const d=hierGeraet();if(knopf)knopf.hidden=!!d;
  hinweis.textContent=d?`Den jetzigen Ort nennt der Ortungsdienst, laufend und auf etwa einen Kilometer genau.`:huelle&&knopf?'Mit der Ortung bleibt der jetzige Ort von selbst aktuell.':ds('Ihren Standort sehe ich im Browser nicht. Sagen Sie einfach: „Ich bin in …“','Deinen Standort sehe ich im Browser nicht. Sag einfach: „Ich bin in …“');wo.textContent=wohin()}

 return{fehlt,felder,auswahl,ortKnopf,landVor,merk,wohin,zeig}})();

/* Erlaubnisse des Geräts: je Zeile ein Satz wofür, ein Häkchen, das von selbst kommt, und ein Knopf zur richtigen Stelle */
const ERLAUBT=(()=>{const MACOS=huelle?.art==='mac';
 const ART={mikrofon:['mikro','Mikrofon',()=>'Damit wir sprechen können. Ich reagiere nur auf „Hey L.E.O.“.'],
  bildschirm:['bild',MACOS?'Bildschirmaufnahme':'Bildschirm sehen',()=>`Damit ich sehe, was offen ist, wenn ich ${ds('für Sie','für dich')} arbeite.`],
  bedienung:['tastatur',MACOS?'Bedienungshilfen':'Maus und Tastatur',()=>'Damit ich klicken, tippen und Fenster ordnen kann.'],
  kalender:['kalender','Kalender',()=>`Damit ${ds('Ihre','deine')} Termine immer zu sehen sind.`],
  kontakte:['akte','Kontakte',()=>'Damit „Ruf Mama an“ die richtige Nummer findet.'],
  mitteilungen:['glocke','Mitteilungen',()=>'Für Wecker, Timer und Termine, auch wenn ich nicht zu sehen bin.'],
  standort:['weg','Standort',()=>`Für Wetter und Wege dort, wo ${ds('Sie gerade sind','du gerade bist')}.`]};
 const da=()=>kannHuelle('freigabe.stand');let S={},arbeitet='';
 /* was eine frische Erlaubnis sofort in Gang setzt */
 const DANN={kalender:()=>kalLaden(true),kontakte:()=>kontakteLaden(),standort:()=>ortHolen(true),mikrofon:()=>ohrPflege(),bildschirm:()=>{},bedienung:()=>{},mitteilungen:()=>{}};
 async function hol(){if(!da())return S;const n=await huelle.tu('freigabe.stand').catch(()=>null);if(!n)return S;const alt=S;S=n;ortRecht=n.standort||ortRecht;for(const a in DANN)if(n[a]==='erlaubt'&&alt[a]&&alt[a]!=='erlaubt')try{DANN[a]()}catch{}
  for(const z of document.querySelectorAll('[data-recht]'))male(z);return S}
 function male(z){const a=z.dataset.recht,s=S[a],ja=s==='erlaubt';z.hidden=!s||s==='fehlt';z.classList.toggle('erlaubt',ja);z.querySelector('.hk').hidden=!ja;const b=z.querySelector('.taste');b.hidden=ja;b.disabled=arbeitet===a;b.textContent=arbeitet===a?'Einen Moment …':s==='abgelehnt'?'Öffnen':'Erlauben';b.setAttribute('aria-label',`${ART[a][1]}: ${b.textContent}`);
  z.querySelector('small').textContent=ART[a][2]()+(s==='abgelehnt'?MACOS&&/^(?:bildschirm|bedienung)$/.test(a)?` ${ds('Schalten Sie dort','Schalte dort')} L.E.O. ein.${a==='bildschirm'?' Danach startet macOS mich neu.':''}`:` Das ist in den Einstellungen des ${RECHNER} ausgeschaltet.`:'')}
 /* fragt das System, und wo es nur einmal fragt, geht die richtige Seite der Einstellungen auf */
 async function bitte(a){if(!da())return'';arbeitet=a;await hol();let s=S[a];try{if(s==='offen')s=(await huelle.tu('freigabe.frage',{art:a})).stand;else if(s==='abgelehnt')await huelle.tu('freigabe.oeffne',{art:a})}finally{arbeitet='';await hol()}return S[a]||s}
 const zeile=a=>{const z=el('div',{class:'recht','data-recht':a},icon(ART[a][0]),el('span',{},ART[a][1],el('small',{})),el('span',{class:'hk',role:'img','aria-label':'Erlaubt'},icon('haken')),el('button',{type:'button',class:'taste haupt',on:{click:()=>bitte(a).catch(e=>(z.closest('#einr')?GEFUEHRT.sag:toast)(e.message))}}));male(z);return z};
 const gruppe=l=>el('div',{class:'gruppe rechte'},...l.filter(a=>ART[a]).map(zeile));

 /* Claude: womit L.E.O. denkt. Der Stand kommt aus der App und wird nachgesehen, solange die Zeile zu sehen ist. */
 function claudeZeile(){const text=el('small',{}),hk=el('span',{class:'hk',role:'img','aria-label':'Angemeldet'},icon('haken')),b=el('button',{type:'button',class:'taste haupt'}),z=el('div',{class:'recht','data-claude':''},icon('kern'),el('span',{},'Claude',text),hk,b);let holt=false;
  const malen=(s=GEHIRN.stand('claude')||huelle?.verstand?.()||{bereit:!!sample,name:''})=>{hk.hidden=!s.bereit;b.hidden=s.bereit||!huelle;b.disabled=holt;const da1=s.art==='claude-code';b.textContent=holt?'Einen Moment …':da1?'Anmelden':'Holen';
   text.textContent=s.bereit?`${GEHIRN.kennt()?'Für Technik, Schweres und die Arbeit am Rechner. ':''}Angemeldet${s.name?', '+s.name:''}.`:!huelle?'Kommt aus dem Claude-Konto, in dem diese Seite läuft.':da1?`Claude Code ist auf diesem ${RECHNER} schon da. Einmal anmelden genügt.`:`Ich denke mit Claude, über ${ds('Ihr','dein')} eigenes Konto. Dafür braucht es Claude Code, das fehlt auf diesem ${RECHNER} noch.`};
  const mit=async f=>{holt=true;malen();try{await f()}catch(e){if(e.code!=='abgebrochen')(z.closest('#einr')?GEFUEHRT.sag:toast)(e.message)}holt=false;await huelle.verstandNeu();malen()};
  b.addEventListener('click',()=>mit(()=>(GEHIRN.stand('claude')||huelle.verstand()).art==='claude-code'?huelle.tu('verstand.einrichten',{art:'claude-code'}):huelle.tu('adresse.oeffnen',{url:'https://claude.com/product/claude-code'})));z.male=malen;malen();return z}
 const schluessel=()=>el('button',{type:'button',class:'still',text:`${GEHIRN.kennt()?'Für Claude stattdessen':'Stattdessen'} einen API-Schlüssel eintragen`,on:{click:()=>huelle.tu('verstand.einrichten',{art:'schluessel'}).then(()=>huelle.verstandNeu(),()=>{}).then(schau)}});
 const schau=()=>{for(const z of document.querySelectorAll('[data-claude],[data-openai]'))z.male()};

 /* Tafel „Verbindungen und Erlaubnisse“ */
 function zeig(){const w=$('l-erlaubnisse');if(!huelle){w.hidden=true;return}if(!w.firstChild)w.append(h2('Denken'),el('div',{class:'gruppe rechte'},GEHIRN.zeile(),claudeZeile()),schluessel(),...(da()?[h2(`Erlaubnisse auf diesem ${RECHNER}`),gruppe(Object.keys(ART))]:[]));hol();schau()}
 /* solange Zeilen zu sehen sind, kommt das Häkchen von selbst */
 beimStart(()=>{if(!huelle)return;/* der Kalender des Geräts bleibt von selbst frisch (auf dem PC macht das 59-pckalender) */if(!WIN&&kannHuelle('kalender.lesen'))huelle.an('kalender.neu',()=>kalLaden(true));let n=0;setInterval(()=>{if(document.visibilityState==='hidden')return;const auf=q=>[...document.querySelectorAll(q)].some(e=>e.offsetParent);if(auf('.rechte'))hol();if(++n%3===0&&auf('[data-claude]')&&!(GEHIRN.stand('claude')||huelle.verstand()).bereit)huelle.verstandNeu().then(schau)},1500)});
 return{zeig,gruppe,claudeZeile,bitte,hol,stand:a=>S[a],ART}})();

/* EINHÄNGESTELLE für den Zweig „Verbindungen“: die Dienste, die mit der Anmeldung bei Claude mitkommen (Gmail, Spotify …). Je Zeile {id,name,text,stand,knopf?} wie in
   verbindungsListe(); stand 'bereit' oder 'app' heißt: geht schon. Der geführte Start zeigt sie unter „Denken und Dienste“ und sieht alle anderthalb Sekunden nach. */
let einrichtungDienste=()=>verbindungsListe().filter(v=>SERVER[v.id]&&v.stand!=='fehlt');

/* ---- Der geführte Start ---- Wenige Schritte auf schwarzem Grund, mit Punkten und einem Weg zurück. Neu: alle Schritte. Wer L.E.O. schon hat, sieht einmal
   „Über Sie“ und „Alltag“, mit dem, was schon bekannt ist, und nur, wenn etwas fehlt. */
const GEFUEHRT=(()=>{const APP=kannHuelle('freigabe.stand'),neuApp=()=>APP&&!lies('eingerichtet',0);let F=null,L=[],i=0,voll=false,T=[],satz=null,fuss=null;
 const sag=t=>{if(satz){satz.textContent=t||'';satz.classList.toggle('dring',!!t)}};
 const rundK=(text,zeichen,blau,f)=>el('button',{type:'button',class:'knopf'+(blau?' blau':''),on:{click:f}},el('span',{},icon(zeichen)),el('small',{text}));

 const SEITEN={kennwort:()=>AUSWEIS.frage(),profil:()=>AUSWEIS.zeigen(),
  ich(){const f=UEBERICH.felder('s-',true),hier=el('input',{type:'checkbox',role:'switch',id:'s-zuhause'});hier.checked=!E.ort||E.ort===hierName();f.ort.k.hidden=hier.checked;
   hier.addEventListener('change',()=>{f.ort.k.hidden=hier.checked;if(!hier.checked&&E.ort===hierName())f.ort.e.value=''});
   const knopf=UEBERICH.ortKnopf(d=>{f.hier.e.value=d.ort;sag('')},sag);
   return{titel:voll?'Guten Tag. Ich bin L.E.O.':ds('Kurz zu Ihnen','Kurz zu dir'),text:voll?ds('Ein paar Angaben, dann bin ich auf Sie eingestellt.','Ein paar Angaben, dann bin ich auf dich eingestellt.'):'Damit ich besser helfen kann, fehlt mir noch etwas.',licht:voll,
    inhalt:[el('div',{class:'gruppe'},f.name.k,f.alter.k),el('div',{class:'gruppe'},f.hier.k,el('label',{},el('span',{text:'Hier wohne ich auch'}),hier),f.ort.k,f.land.k),...(knopf?[knopf]:[]),el('p',{class:'erkl','data-wohin':''})],
    pruef(){for(const[k,x]of[['name','Ihr Name|dein Name'],['alter','Ihr Alter|dein Alter'],['hier','Ihr Standort|dein Standort'],['land','das Land|das Land']]){const[s,d]=x.split('|'),e=f[k];if(!e.e.value.trim()){e.e.focus();return`Es fehlt noch: ${ds(s,d)}.`}const q=e.los();if(q){e.e.focus();return q}}
     UEBERICH.merk('land',gross(f.land.e.value.trim()));if(hier.checked)UEBERICH.merk('ort',hierName());else f.ort.los()}}},
  alltag(){const a=UEBERICH.auswahl('umstaende'),b=UEBERICH.auswahl('interessen');return{titel:ds('Ihr Alltag','Dein Alltag'),text:ds('Tippen Sie an, was passt. Mehreres geht.','Tipp an, was passt. Mehreres geht.'),inhalt:[el('h3',{text:ds('Was machen Sie?','Was machst du?')}),a.k,el('h3',{text:ds('Was interessiert Sie?','Was interessiert dich?')}),b.k],
    pruef(){a.los();b.los();return!E.umstaende?ds('Es fehlt noch: Was machen Sie?','Es fehlt noch: Was machst du?'):!E.interessen?'Es fehlt noch: mindestens ein Interesse.':''}}},
  denken(){const D=el('div',{class:'gruppe',id:'s-dienste'}),c=ERLAUBT.claudeZeile(),g=GEHIRN.zeile();let war='';
   const male=()=>{c.male();g?.male();const l=einrichtungDienste(),s=JSON.stringify(l.map(v=>[v.id,v.stand,v.text]));if(s===war)return;war=s;D.replaceChildren(...l.map(v=>{const ja=/bereit|app/.test(v.stand),b=v.knopf&&!ja?el('button',{type:'button',class:'taste',text:v.knopf.text,on:{click:()=>{b.disabled=true;Promise.resolve(SERVER[v.id]?verbindeDienst(v.id):v.knopf.tun()).then(t=>sag(typeof t==='string'?t:''),e=>sag(e.message)).finally(()=>{b.disabled=false;male()})}}}):null;return el('div',{class:'recht'},el('span',{},v.name,v.text?el('small',{text:v.text}):null),ja?el('span',{class:'hk',role:'img','aria-label':'Bereit'},icon('haken')):b)}))};male();
   const mik=APP?null:el('div',{class:'recht'},icon('mikro'),el('span',{},'Mikrofon',el('small',{text:'Der Browser fragt beim ersten Klick auf das Hologramm. Schreiben geht immer.'})));
   return{titel:'Denken und Dienste',text:g?`Mit OpenAI spreche ich, mit Claude arbeite ich. Was ${ds('in Ihrem','in deinem')} Claude-Konto verbunden ist, etwa Gmail oder Spotify, kommt mit.`:huelle?ds('Mit Ihrem Claude-Konto denke ich. Was dort verbunden ist, etwa Gmail oder Spotify, kommt mit.','Mit deinem Claude-Konto denke ich. Was dort verbunden ist, etwa Gmail oder Spotify, kommt mit.'):ds('Was mit Ihrem Claude-Konto verbunden ist, nutze ich auf Zuruf.','Was mit deinem Claude-Konto verbunden ist, nutze ich auf Zuruf.'),
    inhalt:[el('div',{class:'gruppe rechte'},g,c),D,APP?ERLAUBT.gruppe(['kalender','kontakte']):null,mik&&el('div',{class:'gruppe rechte'},mik)],male}},
  mitarbeiten(){const an=el('input',{type:'checkbox',role:'switch',id:'s-start'}),zeile=el('label',{hidden:true},el('span',{},`Mit dem ${RECHNER} starten`,el('small',{text:`Damit ich da bin, sobald er läuft.`})),an);
   huelle.tu('anmeldung.start').then(r=>{an.checked=!!r.an;zeile.hidden=false},()=>{});an.addEventListener('change',()=>huelle.tu('anmeldung.start',{an:an.checked}).catch(e=>{an.checked=!an.checked;sag(e.message)}));
   return{titel:'Mitarbeiten',text:`Damit ich auf ${ds('Ihrem','deinem')} ${RECHNER} zuhören, hinsehen und mit anpacken kann.`,inhalt:[ERLAUBT.gruppe(['mikrofon','bildschirm','bedienung','mitteilungen']),el('div',{class:'gruppe'},zeile)]}}};

 function bau(){F=document.getElementById('einr')||el('div',{id:'einr'});F.setAttribute('role','dialog');F.setAttribute('aria-modal','true');F.setAttribute('aria-labelledby','einr-t');F.tabIndex=-1;F.classList.remove('leer');
  F.addEventListener('input',()=>sag(''));F.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'&&!e.target.closest('button')){e.preventDefault();weiter()}else if(e.key==='Escape'&&i>0)geh(i-1)});if(!F.isConnected)document.body.append(F);$('app').inert=true;$('blatt').inert=true}
 function geh(n){const vor=n>=i;i=n;const S=T[i]=SEITEN[L[i]](),letzte=i===L.length-1;satz=el('p',{class:'esatz','aria-live':'polite'});
  const karte=el('div',{class:vor?'vor':'zurueck'},S.licht?el('i',{class:'elicht','aria-hidden':'true'}):null,el('h2',{id:'einr-t',text:S.titel}),el('p',{class:'lead',text:S.text}),...S.inhalt.filter(Boolean));
  const zur=rundK('Zurück','heim',false,()=>geh(i-1));zur.style.visibility=i?'':'hidden';
  fuss=el('footer',{},satz,zur,el('ol',{'aria-label':`Schritt ${i+1} von ${L.length}`},...L.map((_,k)=>el('li',{class:k===i?'hier':k<i?'war':''}))),rundK(letzte?'Fertig':'Weiter',letzte?'haken':'pfeil',true,weiter));
  F.replaceChildren(el('section',{},karte),fuss);wohin();ERLAUBT.hol();(huelle&&/^(?:ich|kennwort)$/.test(L[i])&&karte.querySelector('input')||F).focus({preventScroll:true})}
/* steht erst fest, wenn Konto oder Ablage geantwortet haben */function wohin(){const w=F?.querySelector('[data-wohin]');if(w)w.textContent=UEBERICH.wohin()}
 let wartend=false;
 async function weiter(){if(wartend)return;const S=T[i];let f=S.pruef?.();if(f?.then){wartend=true;F.setAttribute('aria-busy','true');sag('');if(satz)satz.textContent='Einen Moment …';try{f=await f}finally{wartend=false;F?.removeAttribute('aria-busy')}if(T[i]!==S)return}if(f)return sag(f);sag('');i<L.length-1?geh(i+1):ende()}
 /* nach dem Kennwort: mit Profil nur noch zeigen, was er weiß; ohne fragt er selbst */
 const mitProfil=()=>{L=['kennwort','profil',...(voll?['denken',...(APP?['mitarbeiten']:[])]:[])];i=0},
  ohneProfil=()=>{leg('profilfrage',1);if(voll)L=['kennwort','ich','alltag','denken',...(APP?['mitarbeiten']:[])];else if(!E.ueberich&&UEBERICH.fehlt().length)L=['kennwort','ich','alltag'];else return ende();i=0;geh(1)};
 let uhr1=0;
 function auf(alles,nur){if(F&&!F.classList.contains('leer'))return;voll=alles;const K=nur||AUSWEIS.fehlt()?['kennwort']:[];L=nur?K:alles?[...K,'ich','alltag','denken',...(APP?['mitarbeiten']:[])]:[...K,'ich','alltag'];i=0;T=[];try{halt()}catch{}if(offenT())fensterZu();
  /* Platz: Die App startet sonst in der kleinen Form */
  if(alles&&B.form==='klein')formSetzen('gross',true);bau();geh(0);clearInterval(uhr1);uhr1=setInterval(()=>{if(F&&document.visibilityState!=='hidden'){wohin();T[i]?.male?.()}},1500)}
 function weg(){clearInterval(uhr1);const f=F||document.getElementById('einr');F=null;satz=null;$('app').inert=false;$('blatt').inert=false;if(f){f.classList.add('zu');setTimeout(()=>f.remove(),420)}}
 function ende(){const war=voll;E.ueberich=1;sichere();if(APP)leg('eingerichtet',1);weg();zeigAlles();AUF.lief=false;if(!war)return void tagBeginnt({});
  const hoert=APP?ERLAUBT.stand('mikrofon')==='erlaubt':false;try{auftaktErst(E.name?`${hoert?`Ich bin bereit${E.anrede?', '+E.anrede:''}. `+ds('Sagen Sie „Hey L.E.O.“, wenn Sie mich brauchen.','Sag „Hey L.E.O.“, wenn du mich brauchst.'):`Ich bin bereit${E.anrede?', '+E.anrede:''}. `+ds('Klicken Sie mich an, wenn Sie mich brauchen.','Klick mich an, wenn du mich brauchst.')}`:'Ich bin bereit.')}catch(e){console.error(e)}}

 /* Beim Öffnen: Bis feststeht, ob etwas fehlt, bleibt es schwarz und der Auftakt wartet. Länger als vier Sekunden dauert das nie. */
 let wartet=!B.gast&&(neuApp()||!E.ueberich||/* in der Datei kommt 62-profil erst danach */kannHuelle('profil.oeffnen')&&!E.profil&&!lies('profilfrage',0)&&!!document.querySelector('meta[name="leo-bau"]'));
 if(wartet){AUF.lief=true;if(B.form!=='klein')document.body.append(el('div',{id:'einr',class:'leer'}))}
 const nichts=()=>{wartet=false;weg();AUF.lief=false};
 const wennGross=f=>{if(B.form!=='klein')return f();const o=new MutationObserver(()=>{if(B.form!=='klein'){o.disconnect();f()}});o.observe(document.body,{attributes:true,attributeFilter:['data-form']})};
 beimStart(()=>{if(!wartet)return;binnen(Promise.all([einst.fertig,konto]),4e3).catch(()=>{}).then(()=>{const f=UEBERICH.fehlt(),alles=neuApp()||!APP&&!E.ueberich&&f.length>4;
   if(!neuApp()&&AUSWEIS.fehlt()){if(B.form==='klein')nichts();return wennGross(()=>{wartet=false;AUF.lief=true;auf(false,true)})}
   if(!neuApp()&&(E.ueberich||!f.length)){if(!E.ueberich){E.ueberich=1;sichere()}nichts();return void tagBeginnt({})}
   if(alles){wartet=false;return auf(true)}
   /* beim Anmelden startet die App klein in der Ecke: Dann wartet die Frage, bis das Fenster groß ist */
   if(B.form==='klein')nichts();wennGross(()=>{wartet=false;AUF.lief=true;auf(false)})}).catch(e=>{console.error(e);nichts()})});
 /* Solange der Start zu sehen ist, beginnt der Tag nicht: weder Auftakt noch Bericht. Danach ruft ihn der Start selbst. */
 {const b=tagBeginnt;tagBeginnt=(o={})=>wartet||F?Promise.resolve():b(o)}
 return{auf,sag,mitProfil,ohneProfil,profil:()=>auf(false,true),offen:()=>!!F}})();
zuerst(/^(?:(?:bitte|noch ?mal|noch einmal) )*(?:(?:starte?|öffne|zeige?(?: mir)?|mach|wiederhole?) (?:bitte )?(?:die |den )?(?:einrichtung|geführten start)|einrichtung|einrichten|profil anlegen)(?: (?:noch ?mal|noch einmal|von vorn(?:e)?|neu|bitte|starten|öffnen))*$/i,()=>{setTimeout(()=>GEFUEHRT.auf(true),60);return'Gern.'});
zuerst(/^(?:lade?|hol\w*|installiere?) (?:bitte |mir |mal )*(?:das |apples )*sprachpaket(?: bitte| herunter| von apple)*$/i,()=>kannHuelle('ohr.paket')&&!WIN?(paketLaden(),'Ich lade das Sprachpaket von Apple. Danach höre ich genauer.'):'Ein Sprachpaket gibt es hier nicht, ich höre schon mit allem, was da ist.');
zuerst(/^(?:begrüße?|grüße?) mich (?:bitte )?(nicht mehr|nicht|wieder)(?:,? wenn ich (?:dich rufe|hey leo sage)| (?:auf|bei) (?:„)?hey leo(?:“)?)$/i,m=>{E.rufgruss=/^wieder/i.test(m[1]);sichere();return E.rufgruss?'Gut, ich grüße wieder, wenn '+ds('Sie mich rufen.','du mich rufst.'):'Gut, auf „Hey L.E.O.“ höre ich dann gleich zu, ohne Gruß.'});

/* ---- Sicherung laden ---- Die Datei kommt vom Knopf „Sicherung speichern“ auf einem anderen Gerät. Neueres hier bleibt, und eine Datei erteilt nie Freigaben. */
const KEINESICHERUNG='Diese Datei ist keine Sicherung von mir.';
async function sicherungNehmen(roh){const w=JSON.parse(roh),q=['leo','ion','orion','jarvis'].map(k=>w?.[k]).find(v=>v&&typeof v==='object'&&!Array.isArray(v));if(!q)throw Error(KEINESICHERUNG);let n=0;await Promise.all(Object.values(LISTEN).map(l=>binnen(l.fertig,4e3).catch(()=>{})));
 for(const[k,L]of Object.entries(q)){if(!Array.isArray(L)||/^(?:kopplung|besitz|einst)$/.test(k))continue;
  if(k==='chat'||k==='protokoll'){const l=k==='chat'?chat:protokoll;await l.alles().catch(()=>{});const da=new Set(l.zeilen().map(z=>z.t)),neu=L.filter(z=>z&&isFinite(z.t)&&!da.has(z.t));if(neu.length){l.einsortieren(neu.sort((a,b)=>a.t-b.t),'sicherung');n+=neu.length}continue}
  const l=LISTEN[k];if(!l?.setze)continue;for(const v of L){if(!v||typeof v!=='object'||typeof v.id!=='string'||v.id.length>200||v.weg)continue;const a=l.alle.find(x=>x.id===v.id);if(a&&stand(a)>=stand(v))continue;l.setze(v);n++}}
 const S=w.einstellungen;if(S&&typeof S==='object'){const nie=new Set(['m','freigaben','hier','ueberich',...(S.anredestand===3?[]:['anrede','duzen','anredestand'])]);for(const k in E)if(!nie.has(k)&&typeof S[k]===typeof E[k]&&S[k]!=null)E[k]=S[k];for(const k of['alter','land','umstaende','interessen'])if(typeof S[k]==='string'&&S[k])E[k]=S[k];sichere();einstNeu()}
 if(Array.isArray(w.ablaeufe)){const da=lies('ablaeufe',[]);leg('ablaeufe',[...da,...w.ablaeufe.filter(a=>a?.name&&Array.isArray(a.schritte)&&!da.some(b=>b.name===a.name))].slice(-30))}
 zeigAlles();return n===1?'Sicherung geladen. Ein Eintrag kam dazu.':n?`Sicherung geladen. ${n} Einträge kamen dazu.`:'Sicherung geladen. Neues war nicht dabei.'}
const sicherungLaden=()=>new Promise((ja,nein)=>{const ab=()=>nein(Object.assign(Error('Es wurde keine Datei gewählt.'),{code:'abgebrochen'})),e=el('input',{type:'file',id:'sicherdatei',accept:'.json,application/json',hidden:true});document.body.append(e);
 e.addEventListener('cancel',()=>{e.remove();ab()});e.addEventListener('change',()=>{const f=e.files[0];e.remove();if(!f)return ab();f.text().then(sicherungNehmen).then(ja,q=>nein(q instanceof SyntaxError?Error(KEINESICHERUNG):q))});e.click()});
