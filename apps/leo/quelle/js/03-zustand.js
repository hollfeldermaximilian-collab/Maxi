/* Töne */
/* ein Tonwerk für alles; 40 ms Puffer, sonst knackt die Stimme, wenn der Rechner nebenher rechnet */
let ac;const tonAuf=()=>ac??=new(self.AudioContext||self.webkitAudioContext)({latencyHint:.04}),klang=(...n)=>{if(!E.toene||E.modus==='schlaf'&&!laut)return;try{tonAuf();ac.resume();let t=ac.currentTime+.01;for(const[a,b,d,p]of n){if(a){const o=ac.createOscillator(),g=ac.createGain();o.type='sine';o.frequency.setValueAtTime(a,t);o.frequency.exponentialRampToValueAtTime(b,t+d);g.gain.setValueAtTime(.0005,t);g.gain.exponentialRampToValueAtTime(p||.045,t+.014);g.gain.exponentialRampToValueAtTime(.0005,t+d);o.connect(g).connect(ac.destination);o.start(t);o.stop(t+d)}t+=d*.7}}catch{}};
let laut=false;
const TON={an:[[587,587,.1],[880,880,.17]],aus:[[784,784,.1],[523,523,.18]],fertig:[[988,988,.15]],alarm:[[880,880,.16,.12],[1109,1109,.16,.12],[1319,1319,.34,.12],[0,0,.3],[880,880,.16,.12],[1109,1109,.16,.12],[1319,1319,.4,.12]]};

/* Zustand: ruhe, hoert, denkt, spricht */
let live='';
const LAGE={ruhe:'',hoert:'',denkt:'',spricht:''},TASTE={stopp:['Stopp','Unterbrechen'],hoch:['Fertig','Fertig gesprochen'],mikro:['Sprechen','Mit L.E.O. sprechen'],leise:['Stummschalten','Stummschalten'],stumm:['Stumm','Stumm aufheben und sprechen']};
/* Das Mikrofon ist der einzige Schalter: sprechen, und im Gespräch stummschalten. Nur ohne laufendes Gespräch heißt es auch einmal „Stopp“ oder „Fertig“. */
function knopf(){const s=frei&&!mitschrift?'leise':B.z==='hoert'?(live.trim()?'hoch':'mikro'):/denkt|spricht/.test(B.z)?'stopp':B.ohr==='stumm'?'stumm':'mikro';const k=s+B.mik;if(k===knopf.s)return;knopf.s=k;const z={leise:'mikrov',mikro:B.mik==='aus'?'stummv':'mikrov',stumm:'stummv'}[s]||s;$('sprich').firstElementChild.replaceChildren(icon(z));$('sprich').lastElementChild.textContent=TASTE[s][0];$('bmikro').replaceChildren(icon(z));for(const i of['sprich','bmikro'])$(i).setAttribute('aria-label',TASTE[s][1])}
function melde(t){const l=$('lage');l.textContent=t||'';l.hidden=!t;ohrZeile()}
let seitZ=Date.now();function setz(z,text){if(z!==B.z&&z==='hoert')welle(T/2);seitZ=Date.now();B.z=z;wortZeig();melde(text||LAGE[z]);if(z==='denkt')holoDenkt(text);if(z!=='hoert'){$('mitschrift').textContent='';delete B.l}if('b'in B)blattZeile();knopf();zeigZustand();zeichne()}
/* Müssen Worte auf der Bühne stehen? Sonst gehören sie in den Chat. */
const wortZeig=()=>{const z=(stumm()||!wegFuer('de')&&!eigenerMund()||'k'in B)&&!seiteLiest()||!!mitschrift||!!telefonat||!!dolmetsch;if(z!==('wort'in B)){if(z)B.wort='';else delete B.wort;setTimeout(zeichne,40)}};
function geh(s){if(B.s!==s){B.s=s;setTimeout(zeichne,40)}}
/* Für Vorleseprogramme: was Leo gerade wirklich tut. Zu sehen sind oben nur Uhr und Datum. */
function zeigZustand(){const z=$('zustand'),t={hoert:'Hört zu',denkt:'Denkt nach',spricht:'Spricht'}[B.z]||(B.ohr==='stumm'?'Stumm':E.pause?'Angehalten':!bereit?'Startet':'Bereit');if(z.textContent!==t)z.textContent=t}
/* Ob das Mikrofon offen ist, sagt allein die Farbe des Knopfs: an (Gespräch), wartet (hört nur auf „Hey Leo“), aus. Für Vorleseprogramme steht es im Namen des Knopfs. */
function ohrZeile(){const o=B.ohr,k=$('kstumm'),p=String(o==='stumm'),m=frei||mitschrift||B.z==='hoert'||o==='offen'?'an':o!=='stumm'&&(o==='bereit'||'o'in B||wach)?'wartet':'aus';if(B.mik!==m)B.mik=m;if(k.getAttribute('aria-pressed')!==p)k.setAttribute('aria-pressed',p);knopf()}
let uhrMeldung=0;function toast(t,knopf,f,dauer){if((B.w==='Mitteilungen'||/* mitten im Vortrag */B.fo)&&knopf==='Ansehen')return;const m=$('meldung'),b=m.lastElementChild;/* wer noch „Rückgängig“ sagen kann, soll das auch können: Der nächste Hinweis wartet */if(!m.hidden&&b.textContent==='Rückgängig'&&knopf!=='Rückgängig')return void setTimeout(()=>toast(t,knopf,f,dauer),700);m.firstElementChild.textContent=t;b.textContent=knopf||'';b.hidden=!knopf;b.onclick=()=>{m.hidden=true;f?.()};m.hidden=true;void m.offsetWidth;m.hidden=false;clearTimeout(uhrMeldung);uhrMeldung=setTimeout(()=>m.hidden=true,dauer||(knopf?7000:4500))}

/* Die Insel oben zeigt, was gerade läuft. Ein Klick beendet oder öffnet es. */
const kurzZeit=ms=>{const s=Math.max(0,Math.ceil(ms/1e3)),h=Math.floor(s/3600);return(h?h+':'+String(Math.floor(s/60)%60).padStart(2,'0'):Math.floor(s/60))+':'+String(s%60).padStart(2,'0')};
let inselTun=null;
function insel(){ohrZeile();const i=$('insel'),n=Date.now(),t=laufende()[0];let a=null;
 if(alarme.size)a=['glocke',[...alarme.values()][0].text,'Stopp',alarmAus,1];
 else if(E.pause)a=['pause','Angehalten','Weiter',()=>{weitermachen();toast('Es geht weiter.')}];
 else if(dolmetsch)a=['sprache',`Deutsch, ${SPRACHEN[dolmetsch.b][0]}`,'Ende',()=>dolmetschAus()];
 else if(mitschrift)a=['notiz',mitschrift.vortrag?'Ich höre zu':'Mitschrift läuft','Fertig',()=>mitschriftAus()];
 else if(t)a=['uhr',t.text==='Timer'?'':t.text,t.pausiert?'Pause':kurzZeit(t.faellig-n),()=>uhrKarte()];
 else if(HAKEN.laeuft())a=HAKEN.laeuft();
 else if(stoppuhr.an||stoppuhr.summe)a=['uhr','Stoppuhr',kurzZeit(stoppuhr.summe+(stoppuhr.an?n-stoppuhr.an:0)-999),()=>antworte(stoppuhrTun('stand'))];
 else if(wach&&!B.ohr)a=['ohr','Hört auf „L.E.O.“','Aus',()=>{rufwortAus();toast('Rufwort ausgeschaltet')}];
 else if(E.modus!=='normal')a=['modus',MODI[E.modus][0],'Beenden',()=>{setzModus();toast('Wie gewohnt.')}];
 inselTun=a?.[3]||null;if(!a){if(!i.hidden)i.hidden=true;return}
 const k=a[0]+a[1];if(i.dataset.k!==k){i.dataset.k=k;i.replaceChildren(icon(a[0]),el('span',{text:a[1]}),el('b'))}i.classList.toggle('ruft',!!a[4]);if(i.lastChild.textContent!==a[2])i.lastChild.textContent=a[2];if(i.hidden)i.hidden=false}

/* Der blaue Knopf: wenn etwas Ihren Klick braucht */
let tatVor=null;
function tat(o){const t=$('tat'),l=$('log').lastElementChild,neueKarte=l?.classList.contains('karte')&&l!==tatVor?.karte?l:null;if(!o){delete B.a;t.replaceChildren();tatVor=null;return}if('w'in B&&!breit())fensterZu();
 if(tatVor?.nr===nr&&tatVor.k.isConnected&&tatVor.name!==o.text+(o.fuer||'')){tatVor.k.removeAttribute('id');tatVor.k.classList.replace('haupt','breit');if(tatVor.karte?.isConnected)tatVor.karte.append(tatVor.k);else{const w=el('div',{class:'karte'},tatVor.k);neueKarte?neueKarte.before(w):$('log').append(w)}}
 const k=o.href?link(o.text,o.href,'haupt',o.nach):el('button',{class:'taste haupt',text:o.text,on:{click:o.klick}});k.prepend(icon(o.zeichen||'pfeil'));k.id='tatk';t.replaceChildren(k);tatVor={nr,k,karte:neueKarte,name:o.text+(o.fuer||'')};B.a='';setTimeout(zeichne,40);
 /* Wer eben erst getippt und es ausdrücklich gesagt hat, muss nicht noch einmal tippen */
 let auf=false;if(o.sofort&&o.href&&darfNoch(3)&&navigator.userActivation?.isActive){auf=true;setTimeout(()=>k.click(),60)}return auf}
const darfNoch=n=>E.stufe>=n;
