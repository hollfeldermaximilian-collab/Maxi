/* Bedienung */
for(const[i,n]of Object.entries({menueauf:'menue',tippen:'tastatur',foto:'kamera',foto2:'kamera',senden:'hoch',csenden:'hoch',csuchen:'suche',zu:'weg2',mikro:'mikro',rueck:'heim',kstumm:'stumm',kgross:'weit'}))$(i).append(icon(n));
$('stumm').append(icon('stumm'),'Stumm');
const auf=(i,f,e='click')=>$(i).addEventListener(e,f);
auf('menueauf',()=>menue(true));$('app').addEventListener('click',e=>{if('n'in B&&innerWidth<1000){e.preventDefault();e.stopPropagation();menue(false)}},true);
/* Stumm ist nur da, wenn das Gehör es wirklich kann */
for(const i of['stumm','kstumm']){$(i).hidden=typeof stummSchalten!=='function';auf(i,()=>{stummSchalten(!istStumm());ohrZeile()})}if($('stumm').hidden)$('rechts').append($('tippen'));auf('kgross',()=>formSetzen('gross',1));
auf('sprich',taste);auf('bmikro',taste);auf('mikro',()=>{tippe(false);taste()});auf('insel',()=>inselTun?.());
auf('kern',e=>{if(HOLO.gezogen)return;if(e.detail)welle();taste()});
auf('laut',()=>{if(ttsNein){ttsNein=false;E.vorlesen=true}else E.vorlesen=!E.vorlesen;leg('einst',E);if(!E.vorlesen){const r=rede;mundZu();if(B.z==='spricht'){setz('ruhe');r&&nachRede(nr)}}zeigLaut();toast(E.vorlesen?'Ich spreche.':'Ich antworte schriftlich.')});
auf('tippen',()=>tippe(true));for(const i of['foto','foto2'])auf(i,()=>{menue(false);$('datei').click()});auf('datei',e=>{bildDatei=e.target.files[0]||null;e.target.value='';if(!bildDatei)return;tat();if(ohrDa()&&!('k'in B)){getippt=false;setzFrei(true);frage('')}else{tippe(true);toast('Bild beigefügt. Ihre Frage dazu?')}},'change');
auf('zu',fensterZu);auf('decke',fensterZu);auf('rueck',()=>blatt('Einstellungen'));
auf('cform',e=>{e.preventDefault();const t=$('ctext').value.trim();$('ctext').value='';if(!t)return;if(CHAT.suche){$('csuche').value='';sucheZeig()}getippt=true;setzFrei(false);frage(t);setTimeout(()=>{chatLebt();ansEnde()},30)},'submit');
auf('csuchen',()=>{const an=$('csuchfeld').classList.toggle('an');$('csuchen').setAttribute('aria-expanded',String(an));if(an)$('csuche').focus();else if(CHAT.suche){$('csuche').value='';sucheZeig()}});auf('csuche',sucheZeig,'input');
/* Schreiben ist der Ersatzweg. Diktiertes geht nach kurzer Pause von selbst ab. */
let zuletztTaste=0,tasten=0,diktiert=false,uhrDiktiert=0;
const absenden=()=>{clearTimeout(uhrDiktiert);diktiert=false;tasten=0;const e=$('eingabe'),t=e.value.trim();e.value='';if(!t&&!bildDatei)return;getippt=true;setzFrei(false);if(MOBIL&&!('k'in B)||innerWidth<1000&&!('k'in B)){e.blur();delete B.t}frage(t)};
auf('befehl',e=>{e.preventDefault();absenden()},'submit');auf('eingabe',()=>{zuletztTaste=Date.now();tasten++},'keydown');auf('eingabe',()=>{zuletztTaste=Date.now();diktiert=false},'paste');auf('eingabe',()=>{B.t='';if(!$('eingabe').value)tasten=0},'focus');auf('eingabe',()=>{setTimeout(()=>{if(document.activeElement!==$('eingabe')&&!$('eingabe').value.trim()&&!bildDatei){delete B.t;zeichne()}},180)},'blur');
auf('eingabe',e=>{clearTimeout(uhrDiktiert);const d=(e.data||'').trim(),ohne=!tasten||Date.now()-zuletztTaste>400;if(e.inputType==='insertDictationResult'||/^insert(?:Text|ReplacementText|CompositionText)?$/.test(e.inputType||'')&&(/\S\s+\S/.test(d)||ohne&&(d.length>=8||!tasten&&d.length>1)))diktiert=true;else if(Date.now()-zuletztTaste<400)diktiert=false;if(diktiert&&$('eingabe').value.trim().length>2)uhrDiktiert=setTimeout(absenden,1800)},'input');
for(const b of document.querySelectorAll('[data-frage]'))b.addEventListener('click',()=>frage(b.dataset.frage));
for(const b of document.querySelectorAll('.hand'))b.addEventListener('click',()=>{const f=b.nextElementSibling;f.hidden=!f.hidden;b.setAttribute('aria-expanded',String(!f.hidden));if(!f.hidden)f.querySelector('input,select')?.focus()});
auf('notaus',()=>{if(E.pause){weitermachen();toast('Es geht weiter.')}else{notaus();toast('Alles angehalten')}});
const form=(i,f)=>auf(i,e=>{e.preventDefault();try{if(f()!==false){e.target.reset();klang(...TON.fertig);document.activeElement?.blur?.()}}catch(q){toast(q.message)}},'submit'),nötig=(i,ok=v=>v.trim())=>{const e=$(i);if(ok(e.value))return true;e.focus();toast('Diese Angabe fehlt noch.');return false};
form('aform',()=>{if(!nötig('atext'))return false;neueAufgabe($('atext').value.trim(),$('aprojekt').value.trim(),$('afrist').value)});
form('fform',()=>{if(!nötig('fname')||!nötig('fdatum'))return false;const b=zahl($('fbetrag').value),z=$('fzeit').value,a=$('fart').value;fristen.setze({art:a,name:$('fname').value.trim(),datum:$('fdatum').value+(z&&a==='Termin'?'T'+z:''),...(b?{betrag:b}:{})})});
form('kform',()=>{if(!nötig('kname')||!nötig('knummer',v=>norm(v).length>2))return false;kontakte.setze({name:$('kname').value.trim(),spitz:$('kspitz').value.trim(),nummer:norm($('knummer').value)})});
form('mform',()=>{if(!nötig('mtext'))return false;const id=$('mform').dataset.id,g=gedaechtnis.items.find(v=>v.id===id);gedaechtnis.setze({...(g||{}),text:$('mtext').value.trim(),sicher:true});delete $('mform').dataset.id});
form('rform',()=>{if(!nötig('rtext'))return false;const a=$('rart').value;routinen.setze({text:$('rtext').value.trim(),zeit:$('rzeit').value||'07:00',tage:$('rtage').value,...(a?{art:a}:{})})});
$('fart').append(...Object.keys(ARTEN).map(a=>el('option',{text:a})));$('rtage').append(...Object.entries(RTAGE).map(([v,t])=>el('option',{value:v,text:t})));
auf('export',exportiere);auf('chatweg',()=>typeof chatLeerenFrage==='function'?chatLeeren():toast('Den ganzen Chat unwiderruflich leeren?','Leeren',()=>{if(typeof chatLeeren==='function')chatLeeren();else{for(const v of[...verlauf.items])verlauf.loesche(v.id);zuege=[];gid=null}$('log').replaceChildren();zug=null;geh('zentrale');toast('Der Chat ist leer')}));auf('allesweg',()=>toast('Alles unwiderruflich löschen?','Löschen',()=>{allesWeg();neuesGespraech();toast('Gelöscht')}));
const probe=()=>antworte(`${gruss()}${anrede()}. Ich habe mir erlaubt, die Lage zu prüfen. Sie ist besser als Ihr Schlafrhythmus.`);auf('probe',probe);
function stimmwahl(){const g=stimmen().map(v=>['g:'+v.name,v.name]),o=tts?[...CL.map((v,i)=>[v,'Ion '+(i+1)]),...g]:[['rounded','Beste Gerätestimme'],...g];if(!o.some(v=>v[0]===E.stimme))o.unshift([E.stimme,'Ion']);$('e-stimme').replaceChildren(...o.map(([v,t])=>el('option',{value:v,text:t})));$('e-stimme').value=E.stimme;tiefeZeig()}
const tiefeZeig=()=>{$('tiefefeld').hidden=!!tts&&(!ttsTon||ttsTon.on)&&!E.stimme.startsWith('g:')};
$('tagfeld').hidden=!('tagesbericht'in E);const FELDER=['name','anrede','ort','wa','tempo','tiefe','toene','laenge','humor','ansicht',...('tagesbericht'in E?['tagesbericht']:[])];
for(const k of[...FELDER,'stimme']){const e=$('e-'+k);if(e.type==='checkbox')e.checked=E[k];else e.value=E[k];e.addEventListener('change',()=>{E[k]=e.type==='checkbox'?e.checked:e.type==='range'?+e.value:k==='wa'?norm(e.value):e.value.trim();sichere();if(k==='ansicht')farben();if(/stimme|tempo|tiefe/.test(k)){tiefeZeig();probe()}if(k==='toene')klang(...TON.fertig)})}
$('e-rufwort').checked=E.rufwort;$('ruffeld').hidden=!srDa||MOBIL;auf('e-rufwort',()=>{if($('e-rufwort').checked){$('e-rufwort').checked=false;blatt();frage2('Rufwort einschalten',rufwortAn)}else rufwortAus()},'change');
for(const c of document.querySelectorAll('[data-m]')){c.closest('label').hidden=!(c.dataset.m in E.m);c.checked=!!E.m[c.dataset.m];c.addEventListener('change',()=>{const k=c.dataset.m,an=()=>{E.m[k]=c.checked;leg('einst',E);notiere(`Mitteilungen ${k}: ${c.checked?'ein':'aus'}`);if(c.checked){fristenMelden();akkuMelden();if(STAND[k])standHolen(k,true).then(()=>toast('Eingeschaltet. Erste Meldung liegt bereit.'),e=>toast(e.message))}};if(c.checked&&/tiktok|instagram/.test(k)&&!E.credits){c.checked=false;toast('Jeder Abruf kostet 5 vidIQ-Credits.','Einverstanden',()=>{E.credits=true;c.checked=true;an()})}else an()})}
/* Einstellungen, die per Stimme geändert wurden, auch in den Feldern zeigen */
const felderNach=()=>{for(const k of FELDER){const e=$('e-'+k);if(document.activeElement===e)continue;if(e.type==='checkbox')e.checked=E[k];else e.value=E[k]}$('e-rufwort').checked=E.rufwort;for(const c of document.querySelectorAll('[data-m]'))c.checked=!!E.m[c.dataset.m]};
einstNeu=()=>{farben();zeigLaut();stimmwahl();felderNach();zeigAlles()};
new MutationObserver(()=>{if(offenT())felderNach()}).observe(document.body,{attributes:true,attributeFilter:['data-b','data-w']});

/* Wischen: vom Rand ins Menü, Blatt nach unten. Am Rechner lässt sich das Fenster am Kopf verschieben. */
let w0=null;addEventListener('touchstart',e=>{const p=e.touches[0];w0=e.touches.length===1&&!e.target.closest?.('textarea,input')?[p.clientX,p.clientY]:null},{passive:true});
addEventListener('touchend',e=>{if(!w0||offenT()||innerWidth>=1000||HOLO.gezogen)return;const p=e.changedTouches[0],dx=p.clientX-w0[0],dy=p.clientY-w0[1];if(Math.abs(dx)>70&&Math.abs(dx)>2*Math.abs(dy))dx>0?w0[0]<innerWidth*.4&&menue(true):menue(false);w0=null},{passive:true});
{const g=$('griff'),b=$('blatt');let y=null,x=0,fx=0,fy=0;g.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;y=e.clientY;x=e.clientX;fx=FORT.x;fy=FORT.y;g.setPointerCapture(e.pointerId);if(!breit())b.style.transition='none'});g.addEventListener('pointermove',e=>{if(y==null)return;if(breit()){FORT.x=fx+e.clientX-x;FORT.y=fy+e.clientY-y;fensterRand()}else b.style.transform=`translateY(${Math.max(0,e.clientY-y)}px)`});const los=e=>{if(y==null)return;b.style.transition=b.style.transform='';if(!breit()&&e.clientY-y>110)fensterZu();y=null};g.addEventListener('pointerup',los);g.addEventListener('pointercancel',los)}
addEventListener('keydown',e=>{if(e.key==='Escape'){if('b'in B||$('app').inert||offenT()&&$('blatt').contains(document.activeElement)){e.preventDefault();fensterZu()}else if('n'in B&&innerWidth<1000){e.preventDefault();menue(false)}else if(B.z!=='ruhe'){setzFrei(false);halt()}else if('t'in B)tippe(false);else if(HOLO.jetzt)holoWeg();else if(offenT())fensterZu()}
 else if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!/INPUT|TEXTAREA|SELECT|BUTTON|^A$/.test(e.target.tagName)&&!('b'in B)){if(e.code==='Space'){e.preventDefault();if(!e.repeat)taste()}else if(e.key.length===1)tippe(true)}});
/* rückt die Bühne, gleiten die Worte hinterher statt zu springen */
if(!ruhig&&self.ResizeObserver){const m=document.querySelector('main');let o=0,b=0;new ResizeObserver(()=>{const n=m.offsetTop,d=o-n;if(o&&b===innerWidth&&Math.abs(d)>3&&Math.abs(d)<600)m.animate([{translate:`0 ${d}px`},{translate:'0 0'}],{duration:520,easing:'cubic-bezier(.32,.72,0,1)'});o=n;b=innerWidth}).observe(m)}
addEventListener('online',zeigSysteme);addEventListener('offline',zeigSysteme);self.speechSynthesis?.addEventListener?.('voiceschanged',stimmwahl);matchMedia('(prefers-color-scheme:light)').addEventListener?.('change',()=>E.ansicht==='auto'&&farben());

/* Start */
Object.values(LISTEN).forEach(l=>l.start());zeigLaut();stimmwahl();knopf();zeigListen();zeigChats();setz('ruhe');mass();farben();insel();if(!ruhig)requestAnimationFrame(lauf);
konto.then(zeigAlles);setInterval(tick,1000);tick();setInterval(wechsleHinweis,6500);
/* nach der Freigabe lädt die Seite neu: dann sagen, wie es weitergeht */
if(Date.now()-lies('mikfrage',0)<12e4)melde('Das Mikrofon ist frei. Antippen und sprechen.');
const melden=()=>{fristenMelden();akkuMelden();vorschlagMelden()};setTimeout(melden,3500);setInterval(melden,3e5);
claudeDa('sample').then(async v=>{if(v){grenzen=await v.limits().catch(()=>({}))||{};sample=v;if(grenzen.images?.mediaTypes)$('datei').accept=grenzen.images.mediaTypes.join()}$('foto').hidden=$('foto2').hidden=!grenzen.images;bereit=true;zeigSysteme()});
claudeDa('mcp').then(v=>{mcp=v;zeigSysteme();if(v)setTimeout(tagesblick,6000)});claudeDa('downloads').then(v=>{ablage=v;zeigSysteme()});
/* In Safari, Firefox und den Handy-Apps gehört zur Claude-Stimme ein eigener Tonknopf */
claudeDa('tts').then(async v=>{if(v){const p=el('span',{id:'tonplatz'});$('ton').append(p);v.onSound?.(({drawn,on})=>{if(!drawn&&!ttsTon)return;ttsTon={on:!!on,war:!!on||!!ttsTon?.war};zeigLaut();tiefeZeig();if(!on&&rede?.weg==='claude')verstummt(rede)});const da=await v.soundButton?.(p).catch(()=>false);if(da){ttsTon??={on:false,war:false};$('laut').hidden=true;$('ton').classList.add('eigen')}else p.remove()}
 if(ttsTon&&lies('tonhinweis',0)<3){const w=setInterval(()=>{if(ttsTon.on)return clearInterval(w);if(B.z==='ruhe'&&letzteAntwort&&!frei){clearInterval(w);leg('tonhinweis',lies('tonhinweis',0)+1);toast('Meine eigene Stimme hören Sie, sobald oben rechts der Ton an ist.')}},1500)}ttsDa(v);stimmwahl();zeigLaut();zeigSysteme()});
claudeDa('dictation').then(v=>{diktatDa(v);zeigSysteme()});
claudeDa('permissions').then(async v=>{const s=await v?.state?.('speech');const z=typeof s==='string'?s:s?.state;if(z==='unavailable'||z==='denied'){srSperr=true;zeigSysteme();setTimeout(()=>{if(!ohrDa()){B.k='';zeigListen();if(z==='denied')melde('Das Mikrofon ist für diese Seite abgelehnt')}},1500)}else if(z==='granted'&&E.rufwort&&!MOBIL)wach=true}).catch(()=>{});
navigator.getBattery?.().then(b=>{akku=b;zeigSysteme();akkuMelden();b.addEventListener('levelchange',()=>{zeigSysteme();akkuMelden()})}).catch(()=>{});
/* was die Module selbst beim Start brauchen */
for(const f of START)try{f()}catch(e){console.error(e)}
