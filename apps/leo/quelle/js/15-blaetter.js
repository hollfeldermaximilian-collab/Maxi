/* Fenster für alles, was nicht auf der einen Seite steht: Einstellungen, Kontakte, Gedächtnis, Verbindungen … Es schwebt neben dem Kern (data-w)
   und das Gespräch läuft weiter; in schmalen Fenstern liegt es darüber (data-b). Offen ist immer nur eines. */
Object.assign(PFADE,{person:'M12 12a4 4 0 100-8 4 4 0 000 8zM4.500 20.500c.8-3.600 3.900-5.500 7.500-5.500s6.700 1.900 7.500 5.500',stumm:'M9 9v2a3 3 0 004.600 2.500M15 10V6a3 3 0 00-5.800-1.100M6 11a6 6 0 009.600 4.800M18 11a6 6 0 01-.700 2.800M12 17v4M4.500 3.500l15 17',weit:'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7'});
const breit=()=>innerWidth>=1000&&B.form!=='klein',offenT=()=>B.b||B.w||'';
/* Nur was man wirklich selbst wählt. Alles andere hat eine feste Vorgabe und lässt sich auf Zuruf ändern. */
const UNTER=[['Profil','Über Sie','person'],['Stimme','Stimme und Charakter','laut'],['Modus','Modus','modus'],['Freigaben','Freigaben','schild'],['Verbindungen','Verbindungen und Erlaubnisse','raster'],['Mehr','Mehr','menue']],
 MEHR=[['Gedächtnis','Gedächtnis','buch'],['Kontakte','Kontakte','akte'],['Routinen','Routinen','uhr'],['Dienste','Einfach sagen','rede'],['Protokoll','Protokoll','liste'],['Daten','Daten','server']],
 /* die übrigen Modi (Privat, Urlaub, Reise …) gehen auf Zuruf und stehen hier, solange sie gelten */MODUSWAHL=['normal','arbeit','fokus','lernen','schlaf'],
 /* feste gute Vorgabe, auf Zuruf änderbar: nur zu sehen, wenn er sie geändert hat */FREISTILL=['standard','zusage'];
const TITEL={get Profil(){return ds('Über Sie','Über dich')},Dienste:'Einfach sagen',Stimme:'Stimme und Charakter',Verbindungen:'Verbindungen und Erlaubnisse'},ZWEIT={Vorgänge:'Heute',Entscheidungen:'Gedächtnis',Vorlieben:'Gedächtnis',Gespräch:'Chat',Gespräche:'Chat',Finanzen:'Mitteilungen',Berechtigungen:'Freigaben',Erlaubnisse:'Verbindungen',Termine:'Plan',Kalender:'Plan',Fristen:'Plan',Aufgaben:'Plan'};
let wer=null,uhrZeile=0;
/* blatt('Kontakte') öffnet ein Fenster, blatt('Kalender') hebt die Karte auf der Seite hervor. Ohne Namen: schließt, was die Bühne verdeckt. */
function blatt(t){if(t==='Zentrale')return zentrale();if(!t){if('b'in B)fensterZu();return}
 t=ZWEIT[t]||t;if(B.form==='klein')formSetzen('gross',1);const id=SEITE.IDS[t];if(id){if(offenT())fensterZu();if(id==='heute')seitenWeg(true);if(SEITE.offen!==id)SEITE.gross(id);return void SEITE.hin(id)}
 const w=[...document.querySelectorAll('.tafel')].find(e=>e.dataset.t===t);if(!w)return;const eng=!breit(),b=$('blatt');if(!offenT())wer=document.activeElement;
 for(const e of document.querySelectorAll('.tafel'))e.classList.toggle('da',e===w);$('btitel').textContent=TITEL[t]||t;$('rueck').hidden=!('u'in w.dataset);$('rueck').dataset.hin=w.dataset.u||'Einstellungen';b.style.transform='';b.setAttribute('aria-modal',String(eng));$('meldung').hidden=true;
 if(eng){delete B.w;B.b=t}else{delete B.b;B.w=t}
 $('app').inert=eng;$('inhalt').scrollTop=0;schieben();zeigListen();zeigSysteme();blattZeile();if(eng||wer?.matches?.(':focus-visible'))$('zu').focus({preventScroll:true})}
/* zurück zu Leo: alles zu, nur das Gespräch bleibt */
function zentrale(){SEITE.zu();fensterZu();tippe(false)}
function fensterZu(){if(!offenT())return;delete B.b;delete B.w;$('app').inert=false;document.activeElement?.blur?.();if(wer?.isConnected&&wer.offsetParent&&wer!==document.body)wer.focus({preventScroll:true});wer=null;schieben();zeigListen();setTimeout(zeichne,40)}
/* offenes Fenster rechts: Kern und Worte rücken in die Mitte des freien Raums */
function schieben(){const s='w'in B&&breit()&&innerWidth<1360?-($('blatt').offsetWidth-60)/2:0;KERN.schub=s;$('app').style.setProperty('--schub',s+'px')}
/* wird das Fenster schmal oder breit gezogen, wechselt die Art, nicht der Inhalt */
addEventListener('resize',()=>{const t=offenT();t&&$('app').inert===breit()?blatt(t):schieben();fensterRand()});
/* Fenster am Kopf greifen und verschieben, es bleibt immer erreichbar */
const FORT={x:0,y:0};function fensterRand(){const b=$('blatt'),w=b.offsetWidth,h=b.offsetHeight;FORT.x=klemm(FORT.x,-(innerWidth-w-48),0);FORT.y=klemm(FORT.y,-(innerHeight-h)/2-4,(innerHeight-h)/2+h-96);b.style.setProperty('--bx',FORT.x+'px');b.style.setProperty('--by',FORT.y+'px')}
/* liegt das Fenster über der Bühne, steht das Gesprochene unten darin */
function blattZeile(){const z=$('blattzeile');clearTimeout(uhrZeile);const t=!('b'in B)?'':B.z==='hoert'?live||'Ich höre':B.z==='denkt'?zug?.u.text||'Ich arbeite daran':zug?.u.text||'';z.textContent=t;z.hidden=!t||B.z==='ruhe'&&!blattZeile.war;blattZeile.war=B.z!=='ruhe';if(!z.hidden&&B.z==='ruhe')uhrZeile=setTimeout(()=>z.hidden=true,4500)}
/* geschrieben wird im Chat */
function tippe(an){if(an){if(B.form==='klein')formSetzen('gross',1);if(offenT())fensterZu();SEITE.schreib()}else if(document.activeElement===SEITE.feld)SEITE.feld.blur()}
for(const[wo,l]of[['unter',UNTER],['mehr',MEHR]])$(wo).append(...l.map(([t,n,i])=>{const a=icon(i),b=icon('pfeil');a.classList.add('icon2');b.classList.add('icon2');return el('button',{on:{click:()=>blatt(t)}},a,el('span',{text:n,'data-n':t}),el('span',{class:'wert','data-w':t}),b)}));
$('vorlagenauf').addEventListener('click',()=>blatt('Antwortvorlagen'));
$('t-dienste').append(...SAGEN.flatMap(([t,l])=>[el('h2',{text:t}),el('div',{class:'gruppe sagen'},...l.map(p=>el('button',{text:`„${p}“`,on:{click:()=>{blatt();setTimeout(()=>frage(p),60)}}})))]));

const tagText=z=>{const d=new Date(z),t=inTagen(d);return t===0?'Heute':t===-1?'Gestern':d.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long',...(d.getFullYear()!==jetzt().getFullYear()?{year:'numeric'}:{})})};
/* Suche über Chat und alle Listen */
/* liefert [Text, Fundort, Zeit im Chat, Antippen] */
async function sucheAlles(q){q=q.toLowerCase();const T=[],pr=(t,a,f)=>{if(T.length<60&&String(t).toLowerCase().includes(q))T.push({t:String(t).slice(0,160),a,f})};
 fristen.items.forEach(f=>pr(f.name,'Termin',()=>{const d=faellig(f);d?SEITE.tag(d):blatt('Plan')}));aufgaben.items.forEach(a=>pr(a.text,a.erledigt?'Erledigt':'Aufgabe',()=>blatt('Heute')));alleKontakte().forEach(k=>pr(k.name+(k.spitz?', '+k.spitz:''),'Kontakt',()=>frage2(k.name,()=>rufKarte(k))));gedaechtnis.items.forEach(g=>pr(g.text,'Gedächtnis',()=>blatt('Gedächtnis')));entscheidungen.items.forEach(g=>pr(g.text,'Entscheidung',()=>blatt('Gedächtnis')));mitteilungen.items.forEach(g=>pr(g.text,'Mitteilung',()=>blatt('Mitteilungen')));
 await chat.alles().catch(()=>{});for(const z of chatZeilen(0,1e6).reverse())pr(z.ich.toLowerCase().includes(q)?z.ich:z.er,tagText(z.zeit),()=>SEITE.stelle(z.zeit));SAGEN.forEach(([,l])=>l.forEach(p=>pr(p,'Zum Sagen',()=>frage(p))));return T}

/* Listen */
const wegK=(l,v)=>el('button',{class:'rund','aria-label':'Löschen: '+(v.name||v.text||v.zweck||''),on:{click:()=>l.weg(v)}},icon('weg2')),gr=(...k)=>el('div',{class:'gruppe'},...k),h2=t=>el('h2',{text:t});
const wannMit=z=>{const d=new Date(z);return(inTagen(d)===0?'':sagTag(d).replace(/^seit.*/,d.toLocaleDateString('de-DE',{day:'numeric',month:'long'}))+', ')+uhr(d)};
const wahlZ=(id,l,ist,f)=>$(id).replaceChildren(...l.map(([k,n,b,zu])=>el('button',{role:'radio','aria-checked':String(k===ist),'aria-disabled':zu?'true':null,on:{click:()=>zu?toast(zu):f(k)}},el('span',{},n,el('small',{text:b})),el('span',{class:'punkt'}))));
/* offene Rechnungen bekommen ihr eigenes Fach. Bezahlen kann Leo nicht, nur abhaken. */
const rechnungen=()=>fristen.items.filter(f=>f.art==='Rechnung').map(f=>[faellig(f),f]).filter(v=>v[0]).sort((a,b)=>a[0]-b[0]);
/* Kontakte: die eigenen mit Löschknopf, die des Geräts nur zum Lesen und Anrufen. Bei vielen hilft die Suche, gezeigt werden höchstens 60. */
let kontaktQ='';
function kontaktBlatt(){const wo=$('l-kontakte'),A=alleKontakte(),nurLesen1=KONTAKTKANN&&kontaktStand&&kontaktStand!=='gut';if(KONTAKTKANN&&kontaktStand!=='gut'&&Date.now()-kontaktZeit>4e3)kontakteLaden();
 let s=$('ksuche');if(!s){const f=el('input',{type:'search',autocomplete:'off',placeholder:'Name oder Nummer','aria-label':'Kontakte durchsuchen',on:{input:()=>{kontaktQ=f.value;kontaktBlatt()}}});s=el('div',{class:'gruppe',id:'ksuche'},el('label',{},el('span',{text:'Suchen'}),f));wo.before(s)}s.hidden=A.length<13;if(s.hidden)kontaktQ='';
 const q=schlicht(kontaktQ),z=kontaktQ.replace(/\D/g,''),L=q||z?A.filter(k=>q&&schlicht(`${k.name} ${k.spitz||''}`).includes(q)||z.length>2&&[k.nummer,...(k.nummern||[]).map(n=>n.nummer)].some(n=>String(n||'').replace(/\D/g,'').includes(z))):A;
 wo.replaceChildren(...[nurLesen1&&el('div',{},el('span',{},'Kontakte dieses Geräts',el('small',{text:kontaktSatz()})),kontaktKnopf()?el('button',{class:'taste',text:kontaktKnopf(),on:{click:()=>frage2('Kontakte erlauben',kontakteErlauben)}}):null),
  ...L.slice(0,60).map(k=>el('div',{},el('span',{},k.name,el('small',{text:[k.nummer||k.mail||'ohne Nummer',k.spitz,k.geraet&&'im Gerät'].filter(Boolean).join(', ')})),k.nummer?el('button',{class:'rund ruf','aria-label':k.name+' anrufen',on:{click:()=>{blatt();frage2(k.name+' anrufen',()=>rufKarte(k))}}},icon('ruf')):null,k.geraet?null:wegK(kontakte,k))),
  L.length>60&&el('div',{},el('span',{text:`und ${L.length-60} weitere, die Suche findet sie`})),!L.length&&(kontaktQ||!nurLesen1)&&el('div',{},el('span',{text:kontaktQ?'Kein Treffer':'Noch keine Kontakte'}))].filter(Boolean))}
function zeigListen(){if(!B.z)return;kkNeu();SEITE.zeig();const t=offenT();if(!t)return;
 if(t==='Einstellungen')$('notaus').firstElementChild.textContent=E.pause?'Fortsetzen':'Alles anhalten';
 if(t==='Kontakte')kontaktBlatt();
 if(t==='Gedächtnis'){$('l-gedaechtnis').replaceChildren(...gedaechtnis.items.map(g=>el('div',{},el('span',{},el('button',{class:'satz',text:g.text,on:{click:()=>{$('mform').hidden=false;$('mtext').value=g.text;$('mform').dataset.id=g.id;$('mtext').focus()}}}),el('small',{text:(g.sicher===false?'Nur vermutet, ':'')+PLANER.herk(g)})),g.sicher===false?el('button',{class:'still',text:'Stimmt',on:{click:()=>gedaechtnis.setze({...g,sicher:true})}}):null,wegK(gedaechtnis,g))));$('hentsch').hidden=!entscheidungen.items.length;$('l-entscheidungen').replaceChildren(...entscheidungen.items.map(g=>el('div',{},el('span',{},g.text,el('small',{text:`${new Date(g.zeit).toLocaleDateString('de-DE')}: ${g.grund||'ohne Grund'}${g.risiken?'. Risiko: '+g.risiken:''}`})),wegK(entscheidungen,g))));
  const vl=typeof vorliebenListe==='function'?vorliebenListe():[];$('hvorl').hidden=!vl.length;$('l-vorlieben').replaceChildren(...vl.map(v=>el('div',{},el('span',{text:v.text}),el('button',{class:'rund','aria-label':'Löschen: '+v.text,on:{click:()=>{v.weg();setTimeout(zeigListen,30)}}},icon('weg2')))))}
 /* die übrigen Modi gehen auf Zuruf; der gerade gilt, steht immer dabei */
 if(t==='Modus')wahlZ('l-modus',[...new Set([...MODUSWAHL,E.modus])].filter(k=>MODI[k]).map(k=>[k,MODI[k][0],MODI[k][1]]),E.modus,k=>{setzModus(k);zeigListen()});
 if(t==='Freigaben'){const f=freigabeListe().filter(q=>!FREISTILL.includes(q.id)||E.freigaben[q.id]),N=STUFENNAME;$('freierkl').textContent=ds('Auf Befehl: Ich tue es sofort, wenn Sie es sagen. Immer: Ich tue es auch von mir aus. Geld geht nie ohne Ihre Bestätigung.','Auf Befehl: Ich tue es sofort, wenn du es sagst. Immer: Ich tue es auch von mir aus. Geld geht nie ohne deine Bestätigung.');if(!$('l-freigaben').contains(document.activeElement))$('l-freigaben').replaceChildren(...f.map(q=>{if(q.stufen?.length===1)return el('div',{},el('span',{},q.name,q.text?el('small',{text:q.text}):null),el('span',{class:'wert',text:N[q.stufe]||q.stufe}));const s=el('select',{on:{change:()=>q.setze(s.value)}},...(q.stufen||Object.keys(N)).map(k=>el('option',{value:k,text:N[k]||k})));s.value=q.stufe;return el('label',{},el('span',{},q.name,q.text?el('small',{text:q.text}):null),s)}))}
 if(t==='Routinen')$('l-routinen').replaceChildren(...routinen.items.map(r=>{const c=el('input',{type:'checkbox','aria-label':r.text+' aktiv',on:{change:()=>routinen.setze({...r,aus:!c.checked})}});c.checked=!r.aus;return el('div',{},el('span',{},r.text,el('small',{text:`${r.nr?`Nummer ${r.nr}, `:''}${RTAGE[r.tage]||'Täglich'}, ${r.zeit} Uhr${r.art?', '+gross(r.art):''}. ${gross(PLANER.wannR(r))}`})),c,wegK(routinen,r))}));
 if(t==='Antwortvorlagen')HELFER.tafel();if(t==='Profil')UEBERICH.zeig();
 if(t==='Protokoll'){const p=protokollListe();$('l-protokoll').replaceChildren(...(p.length?p.slice(0,80).map(v=>el('div',{},el('span',{},v.text,v.stand||v.art?el('small',{text:[v.art,VSTAND[v.stand]||v.stand].filter(Boolean).map(gross).join(', ')}):null),el('span',{class:'wert',text:wannMit(v.zeit)}))):[el('div',{},el('span',{text:'Noch keine Einträge'}))]))}
 const w={Modus:MODI[E.modus][0],Freigaben:'',Routinen:routinen.items.length||''};for(const e of document.querySelectorAll('#unter [data-w],#mehr [data-w]'))e.textContent=w[e.dataset.w]??'';document.querySelector('[data-n=Profil]').textContent=TITEL.Profil;
 $('sicherl').textContent=ds('Damit übertragen Sie','Damit überträgst du')+' Gedächtnis und Einstellungen auf ein anderes Gerät: hier speichern, dort laden.';
 $('ortsatz').textContent=`Gespeichert: ${ortSpeicher}. L.E.O. legt nichts bei Dritten ab. Was an ${NACHRICHTEN_AN?'WhatsApp, ':''}Mail oder Kalender geht, liegt danach dort.`}
function zeigSysteme(){zeigZustand();if(offenT()!=='Verbindungen')return;ERLAUBT.zeig();
 /* erst was geht, dann was ein Klick verbindet, dann was hier nicht geht */
 const VL=verbindungsListe(),da=v=>/bereit|app/.test(v.stand),zV=v=>el('div',{class:da(v)||v.knopf?'':'fehlt'},el('span',{},v.name,v.text?el('small',{text:v.text}):null),v.knopf?el('button',{class:'taste'+(v.stand==='anmelden'?' haupt':''),text:v.knopf.text,on:{click:()=>v.knopf.tun()}}):el('span',{class:'wert'+(v.stand==='bereit'?' da2':''),text:da(v)?'Bereit':''}));
 $('l-systeme').replaceChildren(...[['Bereit',VL.filter(da)],['Verbinden',VL.filter(v=>!da(v)&&v.knopf)],[huelle?'Hier nicht möglich':'Nur in der App',VL.filter(v=>!da(v)&&!v.knopf)]].filter(g=>g[1].length).flatMap(([n,l])=>[h2(n),gr(...l.map(zV))]))}
const exportiere=async()=>sichereDatei(`leo-daten-${iso(jetzt())}.json`,JSON.stringify({leo:await datenSicherung(),einstellungen:E,ablaeufe:lies('ablaeufe',[])},null,1));
function allesWeg(){const fertig=speicherLeeren(),leer={ton:'',alter:'',land:'',umstaende:'',interessen:'',hier:null,lagen:{},presse:'',presseBericht:true,merken:true,credits:false,ueberich:0};merkerWeg();
 Object.assign(E,GRUND,leer,{m:{...MGRUND},freigaben:{},anredestand:3,tempostand:2});sichere();leg('weg',1);zuege=[];zuletzt=null;zug=null;letzteAntwort='';zeigAlles();
 /* Manches steht noch im Arbeitsspeicher. Erst ein neuer Anfang räumt auch das weg, nachdem der Satz gesagt und der Speicher leer ist. */
 fertig.catch(()=>{}).then(async()=>{await schlafe(2500);for(let i=0;i<40&&/^(?:denkt|spricht)$/.test(B.z);i++)await schlafe(250);leg('weg',1);location.reload()})}

/* Kleine Schwebeform der eigenen App: Kern, zwei Knöpfe, bei Bedarf eine Sprechblase. Die Fenstergröße bestimmt die Hülle. */
let blaseWeg=0;
function formSetzen(f,bitte){f=f==='klein'?'klein':'gross';if(bitte&&FENSTER.da)return void fensterForm(f);if(B.form!==f){B.form=f;if(f==='klein'){fensterZu();holoWeg()}else delete B.blase;mass();schieben();setTimeout(()=>{mass();zeichne()},60)}if(bitte&&kannHuelle('fenster.form'))huelle.tu('fenster.form',{form:f,...(f==='klein'?{breite:132,hoehe:132}:{})}).catch(()=>{})}
function blase(){if(B.form!=='klein')return;const z=B.z,a='a'in B;let t=z==='hoert'?live||'Ich höre':z==='denkt'?B.modus==='beobachten'?'Ich sehe hin':'Ich arbeite daran':z==='spricht'?gesprochen().satz||zug?.u.text||'':a?zug?.u.text||'Ein Klick genügt':'';if(t)blaseWeg=Date.now()+(z==='ruhe'?0:4500);else if(Date.now()<blaseWeg)return;const s=$('blase').firstElementChild,war='blase'in B;if(t){t=z==='hoert'&&t.length>84?'… '+t.slice(-80).replace(/^\S*\s/,''):t;t=gross(t).replace(/(\d) (?=(?:Uhr|Grad|Euro|Prozent)\b)/g,'$1\u00a0').replace(/(Uhr) (?=\d)/g,'$1\u00a0');if(s.textContent!==t)s.textContent=t;B.blase=''}else delete B.blase;if(war!==!!t&&kannHuelle('fenster.form'))huelle.tu('fenster.form',{form:'klein',breite:t?400:132,hoehe:t?152:132}).catch(()=>{})}
beimStart(()=>{setInterval(blase,180);wortZeig();setInterval(wortZeig,1000);B.huelle=huelle?.art||'';if(!huelle)delete B.huelle;huelle?.an('fenster.form',d=>formSetzen(d?.form));
 new MutationObserver(()=>{ohrZeile();zeigZustand();zeichne()}).observe(document.body,{attributes:true,attributeFilter:['data-ohr','data-o']});ohrZeile()});
