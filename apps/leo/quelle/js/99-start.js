/* Bedienung */
for(const[i,n]of Object.entries({zu:'weg2',rueck:'heim',kstumm:'stumm',kgross:'weit'}))$(i).append(icon(n));
for(const[i,n]of Object.entries({foto:'kamerav',tippen:'tastaturv',stumm:'stummv'}))$(i).firstElementChild.append(icon(n));
const auf=(i,f,e='click')=>$(i).addEventListener(e,f);
for(const i of['stumm','kstumm'])auf(i,()=>{michStumm(!istStumm(),1);ohrZeile()});auf('kgross',()=>formSetzen('gross',1));
auf('sprich',anruf);auf('bmikro',anruf);auf('insel',()=>inselTun?.());
auf('kern',e=>{if(HOLO.gezogen)return;if(e.detail)welle();taste(true)});
auf('e-vorlesen',()=>{if(E.vorlesen)ttsNein=false;else{const r=rede;mundZu();if(B.z==='spricht'){setz('ruhe');r&&nachRede(nr)}}zeigLaut();toast(E.vorlesen?'Ich spreche.':'Ich antworte schriftlich.')},'change');auf('e-lautheit',()=>{mundLeise(false);probe()},'change');
auf('tippen',()=>tippe(true));auf('foto',()=>$('datei').click());auf('datei',e=>{bildDatei=e.target.files[0]||null;e.target.value='';if(!bildDatei)return;FOTOS.nimm(bildDatei);tat();if(ohrDa()&&!('k'in B)){getippt=false;setzFrei(true);frage('')}else{tippe(true);toast('Bild beigefügt. '+ds('Ihre','Deine')+' Frage dazu?')}},'change');
auf('zu',fensterZu);auf('decke',fensterZu);auf('rueck',()=>blatt('Einstellungen'));
for(const b of document.querySelectorAll('.hand'))b.addEventListener('click',()=>{const f=b.nextElementSibling;f.hidden=!f.hidden;b.setAttribute('aria-expanded',String(!f.hidden));if(!f.hidden)f.querySelector('input,select')?.focus()});
auf('notaus',()=>{if(E.pause){weitermachen();toast('Es geht weiter.')}else{notaus();toast('Alles angehalten')}});
const form=(i,f)=>auf(i,e=>{e.preventDefault();try{if(f()!==false){e.target.reset();klang(...TON.fertig);document.activeElement?.blur?.()}}catch(q){toast(q.message)}},'submit'),nötig=(i,ok=v=>v.trim())=>{const e=$(i);if(ok(e.value))return true;e.focus();toast('Diese Angabe fehlt noch.');return false};
form('fform',()=>{if(!nötig('fname')||!nötig('fdatum'))return false;const b=zahl($('fbetrag').value),z=$('fzeit').value,a=$('fart').value;fristen.setze({art:a,name:$('fname').value.trim(),datum:$('fdatum').value+(z&&a==='Termin'?'T'+z:''),...(b?{betrag:b}:{})})});
form('kform',()=>{if(!nötig('kname')||!nötig('knummer',v=>norm(v).length>2))return false;kontakte.setze({name:$('kname').value.trim(),spitz:$('kspitz').value.trim(),nummer:norm($('knummer').value)})});
form('mform',()=>{if(!nötig('mtext'))return false;const id=$('mform').dataset.id,g=gedaechtnis.items.find(v=>v.id===id);gedaechtnis.setze({...(g||{}),text:$('mtext').value.trim(),sicher:true});delete $('mform').dataset.id});
form('rform',()=>{if(!nötig('rtext'))return false;const a=$('rart').value;routinen.setze({text:$('rtext').value.trim(),zeit:$('rzeit').value||'07:00',tage:$('rtage').value,...(a?{art:a}:{})})});
$('fart').append(...Object.keys(ARTEN).map(a=>el('option',{text:a})));$('rtage').append(...Object.entries(RTAGE).map(([v,t])=>el('option',{value:v,text:t})));
auf('export',exportiere);auf('chatweg',chatLeeren);auf('allesweg',()=>toast('Alles unwiderruflich löschen?','Löschen',async()=>{const nein=await BESITZ.schutz('loeschen');if(nein)return toast(nein);allesWeg();neuesGespraech();toast('Gelöscht')}));
$('tagfeld').hidden=!('tagesbericht'in E);const FELDER=['vorlesen','lautheit','name','anrede','ort','wa','tempo','tiefe','toene','laenge','humorzahl','duzen','rufgruss','alter','land','umstaende','interessen','ton',...('tagesbericht'in E?['tagesbericht']:[])];
for(const k of[...FELDER,'stimme']){const e=$('e-'+k);if(e.type==='checkbox')e.checked=E[k];else e.value=E[k];e.addEventListener('change',()=>{E[k]=e.type==='checkbox'?e.checked:e.type==='range'?+e.value:k==='wa'?norm(e.value):e.value.trim();sichere();if(/stimme|tempo|tiefe/.test(k)){tiefeZeig();probe()}if(k==='toene')klang(...TON.fertig)})}
/* Was über die Tastatur diktiert ist, geht nach kurzer Pause von selbst ab: am Stück eingesetzte Wörter ohne echten Tastendruck. Getipptes wartet auf „Senden“. */
{const f=SEITE.feld;let u=0,echt=0,tasten=0,d=false;const neu=()=>{clearTimeout(u);d=false;tasten=0};
f.addEventListener('keydown',e=>{tasten++;if(e.key!=='Unidentified'&&e.keyCode!==229)echt=Date.now()});f.addEventListener('paste',()=>{echt=Date.now()});f.form.addEventListener('submit',()=>{neu();if(MOBIL&&!('k'in B))f.blur()});
f.addEventListener('input',e=>{clearTimeout(u);if(!f.value)return neu();const t=(e.data||'').trim(),tippt=Date.now()-echt<400;if(e.inputType==='insertDictationResult'||!tippt&&/^insert(?:Text|ReplacementText|CompositionText)$/.test(e.inputType||'')&&(/\S\s+\S/.test(t)||!tasten&&t.length>1))d=true;else if(tippt)d=false;if(d&&f.value.trim().length>2)u=setTimeout(()=>f.form.requestSubmit(),1800)})}
$('e-rufwort').checked=E.rufwort;$('ruffeld').hidden=!erkennung()||MOBIL||diktatLauf();auf('e-rufwort',()=>{if($('e-rufwort').checked){$('e-rufwort').checked=false;blatt();frage2('Rufwort einschalten',rufwortAn)}else rufwortAus()},'change');
/* eigenes Gehör statt der Erkennung des Browsers */
const gehoerFeld=()=>{const da=!!SR&&!srSperr&&!OHRAPP&&ohrwerk.da();$('gehoerfeld').hidden=!da;if(da)$('gehoertext').textContent=`lädt einmalig ${ohrwerk.groesse()} MB, dann hört kein Anbieter mit`;$('e-hier').checked=E.gehoer==='hier'};
auf('e-hier',()=>{E.gehoer=$('e-hier').checked?'hier':'';sichere();zeigSysteme();ohrPflege();if(E.gehoer&&!ohrwerk.bereit())ohrwerk.laden((a,b)=>{$('gehoertext').textContent=`lädt, ${Math.round(a/1e6)} von ${Math.round(b/1e6)} MB`}).then(ja=>{if(!ja){E.gehoer='';sichere();toast('Mein Gehör ließ sich nicht laden. Es bleibt bei der Erkennung des Browsers.')}gehoerFeld();ohrPflege()})},'change');
for(const c of document.querySelectorAll('[data-m]')){c.closest('label').hidden=!(c.dataset.m in E.m);c.checked=!!E.m[c.dataset.m];c.addEventListener('change',()=>{const k=c.dataset.m,an=()=>{E.m[k]=c.checked;leg('einst',E);notiere(`Mitteilungen ${k}: ${c.checked?'ein':'aus'}`);if(c.checked){fristenMelden();akkuMelden();if(STAND[k])standHolen(k,true).then(()=>toast('Eingeschaltet. Erste Meldung liegt bereit.'),e=>toast(e.message))}};if(c.checked&&/tiktok|instagram/.test(k)&&!E.credits){c.checked=false;toast('Jeder Abruf kostet 5 vidIQ-Credits.','Einverstanden',()=>{E.credits=true;c.checked=true;an()})}else an()})}
/* Einstellungen, die per Stimme geändert wurden, auch in den Feldern zeigen */
const felderNach=()=>{for(const k of FELDER){const e=$('e-'+k);if(document.activeElement===e)continue;if(e.type==='checkbox')e.checked=E[k];else e.value=E[k]}$('e-rufwort').checked=E.rufwort;$('ruffeld').hidden=!erkennung()||MOBIL||diktatLauf();gehoerFeld();for(const c of document.querySelectorAll('[data-m]'))c.checked=!!E.m[c.dataset.m]};
einstNeu=()=>{zeigLaut();stimmwahl();felderNach();zeigAlles()};
new MutationObserver(()=>{if(offenT())felderNach()}).observe(document.body,{attributes:true,attributeFilter:['data-b','data-w']});

/* Das Fenster lässt sich am Kopf verschieben, ist das Programm schmal, zieht man es nach unten weg. */
{const g=$('griff'),b=$('blatt');let y=null,x=0,fx=0,fy=0;g.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;y=e.clientY;x=e.clientX;fx=FORT.x;fy=FORT.y;g.setPointerCapture(e.pointerId);if(!breit())b.style.transition='none'});g.addEventListener('pointermove',e=>{if(y==null)return;if(breit()){FORT.x=fx+e.clientX-x;FORT.y=fy+e.clientY-y;fensterRand()}else b.style.transform=`translateY(${Math.max(0,e.clientY-y)}px)`});const los=e=>{if(y==null)return;b.style.transition=b.style.transform='';if(!breit()&&e.clientY-y>110)fensterZu();y=null};g.addEventListener('pointerup',los);g.addEventListener('pointercancel',los)}
addEventListener('keydown',e=>{if(e.key==='Escape'){if('b'in B||$('app').inert||offenT()&&$('blatt').contains(document.activeElement)){e.preventDefault();fensterZu()}else if(B.z!=='ruhe'){setzFrei(false);halt()}else if(document.activeElement===SEITE.feld)tippe(false);else if(offenT())fensterZu();else if(HOLO.jetzt)holoWeg()}
 else if(e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&e.code==='KeyM'){e.preventDefault();if(!e.repeat)michStumm()}
 else if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!/INPUT|TEXTAREA|SELECT|BUTTON|^A$/.test(e.target.tagName)&&!('b'in B)){if(e.code==='Space'){e.preventDefault();if(!e.repeat)frei?taste(true):taste()}else if(e.key.length===1)tippe(true)}});
/* rückt die Bühne, gleiten die Worte hinterher statt zu springen */
if(!ruhig&&self.ResizeObserver){const m=document.querySelector('main');let o=0,b=0;new ResizeObserver(()=>{const n=m.offsetTop,d=o-n;if(o&&b===innerWidth&&Math.abs(d)>3&&Math.abs(d)<600)m.animate([{translate:`0 ${d}px`},{translate:'0 0'}],{duration:520,easing:'cubic-bezier(.32,.72,0,1)'});o=n;b=innerWidth}).observe(m)}
addEventListener('online',zeigSysteme);addEventListener('offline',zeigSysteme);self.speechSynthesis?.addEventListener?.('voiceschanged',stimmwahl);

/* Start */
Object.values(LISTEN).forEach(l=>l.start());zeigLaut();stimmwahl();knopf();zeigListen();setz('ruhe');mass();zeichne();insel();if(!ruhig)requestAnimationFrame(lauf);
konto.then(zeigAlles);setInterval(tick,1000);tick();
/* nach der Freigabe lädt die Seite neu: dann sagen, wie es weitergeht */
if(Date.now()-lies('mikfrage',0)<12e4)melde('Das Mikrofon ist frei. Anklicken und sprechen.');
const melden=()=>{fristenMelden();akkuMelden();vorschlagMelden()};setTimeout(melden,3500);setInterval(melden,3e5);
claudeDa('sample').then(async v=>{if(v){grenzen=await v.limits().catch(()=>({}))||{};sample=SCHUTZ.um(v);if(grenzen.images?.mediaTypes)$('datei').accept=grenzen.images.mediaTypes.join()}$('foto').hidden=!grenzen.images;bereit=true;zeigSysteme()});
claudeDa('mcp').then(v=>{mcp=v;zeigSysteme();if(v)setTimeout(tagesblick,6000)});claudeDa('downloads').then(v=>{ablage=v;zeigSysteme()});
claudeDa('dictation').then(v=>{diktatDa(v);zeigSysteme()});
claudeDa('permissions').then(async v=>{const s=await v?.state?.('speech');const z=typeof s==='string'?s:s?.state;if(z==='unavailable'||z==='denied'){srSperr=true;zeigSysteme();setTimeout(()=>{if(!ohrDa()&&!/^(?:aus|sucht)$/.test(ohrwerk.stand())){B.k='';zeigListen();toast(z==='denied'?'Das Mikrofon ist für diese Seite abgelehnt. Schreiben geht immer.':OHNEOHR,0,0,9e3)}},1500)}else if(z==='granted'&&E.rufwort&&!MOBIL)wach=true}).catch(()=>{});
navigator.getBattery?.().then(b=>{akku=b;zeigSysteme();akkuMelden();b.addEventListener('levelchange',()=>{zeigSysteme();akkuMelden()})}).catch(()=>{});
/* was die Module selbst beim Start brauchen */
for(const f of START)try{f()}catch(e){console.error(e)}
/* Muster übersetzt der Browser erst beim ersten Gebrauch. Im Leerlauf vorab, in kleinen Happen, damit schon die erste Frage sofort beantwortet wird. */
{const L=[...GANZES,...REGELN].map(x=>x[0]),leer=self.requestIdleCallback||setTimeout,happen=()=>{for(let i=0;i<40&&L.length;i++){const r=L.pop();if(!r.global&&!r.sticky)r.test('warum ist der himmel blau')}if(L.length)leer(happen)};setTimeout(()=>leer(happen),1200)}
