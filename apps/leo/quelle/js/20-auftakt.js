/* Auftakt: Bei jedem Öffnen fährt L.E.O. über den ganzen Bildschirm hoch, im Takt von klang/auftakt.mp3 (fehlt die Aufnahme, läuft alles stumm).
   Auch auf Zuruf („ich bin zurück“, „fahr hoch“). Danach stehen Kern und Felder da, und die Begrüßung spricht. Das Bild malt 20-auftakt-bild.
   Lässt der Browser ohne Berührung keinen Ton zu, steht bis zum ersten Tipp ein Ruhebild.
   Das Lied gehört zum Auftakt und hängt nicht an den Hinweistönen: Wer es nicht will, schaltet den Auftakt aus. */
E.auftakt??=true;KONTOFELDER.push('auftakt');
document.head.append(el('style',{id:'auftaktstil',text:`
#auftakt{position:fixed;inset:0;z-index:900;overflow:hidden;cursor:pointer;color:#f5f5f7;outline:0;user-select:none;-webkit-user-select:none;-webkit-app-region:no-drag;transition:opacity .4s}
#auftakt>*{position:absolute;pointer-events:none}#auftakt>.grund{inset:0;background:#050506;transition:opacity .8s cubic-bezier(.4,0,.3,1)}#auftakt>canvas{left:0;top:0;width:100%;height:100%}
#auftakt.offen{pointer-events:none}#auftakt.offen>.grund{opacity:0}#auftakt.weg{opacity:0;pointer-events:none}
#auftakt>em{left:0;right:0;top:var(--unten,60%);text-align:center;font-style:normal;font-weight:500;font-size:clamp(17px,calc(var(--hoch,180px)*.135),40px);letter-spacing:-.01em;white-space:nowrap}
/* alle drei Worte stehen gleich da, jedes leuchtet mit seinem Anschlag auf */#auftakt>em>span{display:inline-block;margin:0 .22em;opacity:0;transition:opacity .4s ease-out}#auftakt>em.an>span{opacity:.28}#auftakt>em>span.da{opacity:.96}#auftakt>em.fort>span{opacity:0;transition-duration:.3s}
#auftakt>p{left:0;right:0;bottom:max(9vh,calc(env(safe-area-inset-bottom,0px) + 44px));margin:0;text-align:center;font-size:17px;color:#b9bac1;opacity:0;transition:opacity .6s}#auftakt.wartet>p{opacity:1;animation:auftaktruht 2.6s ease-in-out .6s infinite alternate}@keyframes auftaktruht{to{opacity:.45}}
#auftakt>b{left:0;right:0;top:calc(var(--unten,60%) - var(--hoch,180px)*1.36);display:none;text-align:center;font-size:var(--hoch,180px);line-height:1.2;font-weight:650;letter-spacing:.02em;opacity:0;filter:blur(18px);transition:opacity .7s ease-out,filter .8s ease-out}#auftakt.schlicht>b{display:block}#auftakt.schlicht>b.da{opacity:1;filter:none}#auftakt.schlicht>b.fort{opacity:0;filter:blur(20px)}
@media(prefers-reduced-motion:reduce){#auftakt>b{filter:none!important}#auftakt.wartet>p{animation:none}}
`}));
const AUF={stand:'',start:null,feld:null,lauf:null,maler:null,mass:null,vorher:lies('da',0)>0,lief:false,zuletzt:0,fort:0};
/* schwarz: gleich entscheidet sich, wie es losgeht. wartet: Ruhebild, bis der Ton darf. laeuft: Bild und Klang. Danach leer. lief: seit dem Öffnen schon gezeigt. */
const auftaktOffen=()=>!!(AUF.stand||AUF.start);
/* gleich: die Größe steht noch nicht fest, das Fenster geht eben erst auf */
function auftaktDran(leise,gleich){return!!E.auftakt&&!leise&&(gleich||innerHeight>=320)&&(!kannHuelle('freigabe.stand')||!!lies('eingerichtet',0))&&!AUF.lief&&!auftaktOffen()&&E.modus!=='notfall'&&B.form!=='klein'&&B.z==='ruhe'&&!telefonat}
/* in Pause und Schlafmodus nur das Bild: kein Lied, keine Begrüßung */
const auftaktStill=()=>!!E.pause||E.modus==='schlaf';
/* jedes Öffnen zählt, auch das zehnte am selben Tag. Nur der Tagesbeginn wartet ab, ob er eben erst gewesen ist. */
const auftaktNeu=(ms=0)=>{if(!auftaktOffen()&&Date.now()-AUF.zuletzt>=ms)AUF.lief=false};
/* die Aufnahme; gespielt werden höchstens die ersten sechzehn Sekunden */
const auftaktKlang=(()=>{let da=null;return Object.assign(()=>da??=(async()=>{if(/^file:/.test(document.baseURI))return null;const r=await fetch(new URL('klang/auftakt.mp3',document.baseURI).href);if(!r.ok||/html/.test(r.headers.get('content-type')||''))return null;return new(self.OfflineAudioContext||self.webkitOfflineAudioContext)(2,1,44100).decodeAudioData(await r.arrayBuffer())})().catch(()=>null).then(b=>b||(da=null)),{/* in der App ein anderes Lied gewählt */neu(){da=null}})})();
/* darf ohne Berührung Ton kommen? */
const auftaktTonFrei=async()=>{if(huelle)return true;try{tonwerk();if(ac.state!=='running')await binnen(ac.resume(),navigator.userActivation?.hasBeenActive?1500:350);return ac.state==='running'}catch{return false}};
/* gleich laut, ob die Aufnahme leise oder laut ausgesteuert ist */
const auftaktLaut=b=>{let s=0;for(let k=0;k<b.numberOfChannels;k++){const d=b.getChannelData(k);for(let i=0;i<d.length;i+=3)s=Math.max(s,Math.abs(d[i]))}return klemm(.95/(s||1),.5,3)};
/* wann sich das Bild öffnet, der Kern der Seite übernimmt, gesprochen werden darf und das Bild fort ist; danach klingt das Lied noch aus, unter der Stimme */
const AUFTAKTOFFEN=AUFTAKTZERFALL+.02,AUFTAKTKERN=AUFTAKTZERFALL+.38,AUFTAKTSATZ=AUFTAKTZERFALL+.76,AUFTAKTENDE=AUFTAKTZERFALL+.84,AUFTAKTKLANG=1.2;
/* wo der Name steht: Mitte und Versalhöhe in Bildschirmpunkten */
const auftaktOrt=()=>{const w=innerWidth,h=innerHeight;return{x:w/2,y:h*.46,h:Math.min(w*.8/LEOFORM.breite,h*.26,w*.52/LEOFORM.breite+24)}};
function auftaktFeld(wartet){AUF.feld?.remove();const f=AUF.feld=el('div',{id:'auftakt',role:'button',tabindex:'0','aria-label':wartet?'L.E.O. starten':'L.E.O. fährt hoch. Ein Klick überspringt.',class:wartet?'wartet':''},el('div',{class:'grund'}),el('canvas',{'aria-hidden':'true'}),el('b',{text:'L.E.O.','aria-hidden':'true'}),el('em',{'aria-hidden':'true'},...['Learn.','Evolve.','Optimize.'].map(text=>el('span',{text}))),el('p',{text:'Zum Starten tippen'}));f.addEventListener('click',()=>auftaktTipp());
 const lege=()=>{if(AUF.feld!==f)return removeEventListener('resize',lege);const o=auftaktOrt();f.style.setProperty('--hoch',o.h+'px');f.style.setProperty('--unten',o.y+o.h*.5+Math.max(20,o.h*.3)+'px')};lege();addEventListener('resize',lege);
 document.body.append(f);f.focus?.({preventScroll:true});AUF.maler=ruhig?null:auftaktMaler(f.querySelector('canvas'),auftaktOrt);if(!AUF.maler)f.classList.add('schlicht');
 /* der Kern malt einmal im Verborgenen: Sonst übersetzt die Karte seine Schattierer erst mitten im Übergang */
 if(!ruhig&&!KERN.verdeckt){KERN.ort(0);KERN.male()}KERN.verdeckt=true;for(const id of['bild','schein'])if($(id))$(id).style.visibility='hidden';return f}
/* solange er wartet, atmet das Licht */
function auftaktWarte(){const f=AUF.feld||auftaktFeld();f.classList.add('wartet');f.setAttribute('aria-label','L.E.O. starten');AUF.stand='wartet';const t0=performance.now(),mal=()=>{if(AUF.stand!=='wartet'||AUF.feld!==f)return;requestAnimationFrame(mal);if(!document.hidden&&AUF.maler?.mal((performance.now()-t0)/1e3,true)===false){AUF.maler.weg();AUF.maler=null;f.classList.add('schlicht')}};mal();
 const u=setInterval(()=>{if(AUF.stand!=='wartet')return clearInterval(u);if(B.z!=='ruhe'||B.form==='klein')auftaktTipp('ab')},150)}
/* wie: 'los' beginnt oder überspringt, 'ab' lässt ihn aus */
function auftaktTipp(wie='los'){if(AUF.stand==='wartet'){if(wie==='ab'){AUF.lief=true;return auftaktRaus()}try{tonwerk()}catch{}auftaktStart()}else AUF.lauf?.weiter()}
function auftaktRaus(ms=420){const f=AUF.feld,m=AUF.maler;AUF.stand='';AUF.lauf=AUF.feld=AUF.maler=null;auftaktKern(ms);if(!f)return;if(f.contains(document.activeElement))document.activeElement.blur();f.classList.add('weg');setTimeout(()=>{f.remove();m?.weg()},ms)}
/* Kern und Felder treten hervor, eines nach dem anderen */
function auftaktKern(ms=360){if(!KERN.verdeckt)return;KERN.verdeckt=false;for(const id of['bild','schein']){const e=$(id);if(!e)continue;e.style.visibility='';if(!ruhig)e.animate?.([{opacity:0},{}],{duration:ms,easing:'ease-out'})}if(ruhig)zeichne()}
function auftaktFelder(){if(!ruhig)for(const[q,delay]of[['#leiste',180],['#glasbild',180],['#insel',420]])document.querySelector(q)?.animate?.([{opacity:0},{}],{duration:760,delay,easing:'ease-out',fill:'backwards'});if(typeof SEITE==='object')SEITE.felderAn()}
/* spielt Bild und Klang; karten() ruft, wenn sich das Bild öffnet. Fertig mit 'gut', sobald gesprochen werden darf, oder mit 'weg', wenn jemand dazwischenkommt. */
function auftaktSpiel(karten){if(B.form==='klein'||AUF.lauf){karten?.();return Promise.resolve('gut')}
 return new Promise(async ja=>{const f=AUF.feld||auftaktFeld(),n=nr,uhren=[],a=AUF.lauf={auf:false,frei:false},worte=[...f.querySelectorAll('em>span')];let bild=0,quelle=null,regler=null,zu=false;AUF.stand='laeuft';AUF.lief=true;AUF.zuletzt=Date.now();f.classList.remove('wartet');f.setAttribute('aria-label','L.E.O. fährt hoch. Ein Klick überspringt.');
  holoWeg();seitenWeg(true);if(offenT())fensterZu();
  const still=s=>{if(!quelle)return;const q=quelle;quelle=null;try{blende(regler.gain,0,s);q.stop(ac.currentTime+s+.05)}catch{}},
   frei=wie=>{if(a.frei)return;a.frei=true;if(regler)try{blende(regler.gain,.2,.5)}catch{}ja(wie)},
   auf=()=>{if(a.auf)return;a.auf=true;f.classList.add('offen');auftaktFelder();try{karten?.()}catch(e){console.error(e)}},
   ende=(ms,s)=>{if(zu)return;zu=true;uhren.forEach(clearTimeout);clearInterval(wache);still(s);auftaktRaus(ms);setTimeout(()=>cancelAnimationFrame(bild),ms)};
  /* Klick oder Escape: sofort zu Seite und Begrüßung */
  a.weiter=()=>{auf();frei('gut');ende(420,.35);wandAuftakt()};
  const wache=setInterval(()=>{if(!a.frei&&(nr!==n||B.z==='hoert')){a.auf=a.frei=true;ja('weg');ende(260,.2)}},80),um=(s,g)=>uhren.push(setTimeout(g,s*1e3));
  if(ruhig){f.querySelector('b').classList.add('da');worte.forEach(w=>w.classList.add('da'));um(1.1,auf);um(1.2,()=>frei('gut'));um(1.5,()=>ende(420,.2));return}
  /* erst steht das erste Bild wirklich da, dann beginnt die Zeit */
  await binnen(new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),600);if(zu)return;
  /* Bild und Ton beginnen zusammen. Braucht der Ton länger, setzt er später an der passenden Stelle ein. */
  let t0=0;a.ton=false;const tonAn=async()=>{if(auftaktStill())return;const ton=await auftaktKlang();if(!ton||zu)return;tonart(true);const w=tonwerk(),voll=auftaktLaut(ton);if(ac.state!=='running')await binnen(ac.resume(),3e3);const ab=t0?Math.max(0,(performance.now()-t0)/1e3):0;if(zu||a.frei||ab>AUFTAKTSCHLAG[8]||ac.state!=='running')return;
   regler=w.ac.createGain();regler.gain.value=ab?0:voll;if(ab)blende(regler.gain,voll,.25);quelle=w.ac.createBufferSource();quelle.buffer=ton;quelle.connect(regler).connect(w.ac.destination);quelle.start(ac.currentTime+(ab?0:.03),ab,AUFTAKTENDE+AUFTAKTKLANG+.1-ab);a.ton=true;a.tonAb=ab};
  await binnen(tonAn(),900);if(zu)return;a.t0=t0=performance.now()+30;/* die übrigen Bildschirme fahren im selben Takt hoch, jeder auf seine Art */wandAuftakt(Date.now()+30);const S=AUFTAKTSCHLAG,m=AUF.maler,name=f.querySelector('b');
  /* der schlichte Name, auch mitten im Lauf, wenn das Bild für diesen Rechner zu schwer ist */
  const schlicht=t=>{f.classList.add('schlicht');um(Math.max(.02,S[8]-t),()=>name.classList.add('da'));um(AUFTAKTZERFALL-t,()=>name.classList.add('fort'))};
  if(m){auftaktKlang().then(b=>b&&m.klang(b));const mal=()=>{const t=(performance.now()-t0)/1e3;if(m.mal(t)===false){AUF.maler=null;m.weg();return schlicht(t)}bild=requestAnimationFrame(mal)};mal()}else schlicht(0);
  worte.forEach((w,i)=>um(S[10+i]-.04,()=>w.classList.add('da')));um(S[9]+.1,()=>f.querySelector('em').classList.add('an'));um(AUFTAKTZERFALL+.18,()=>f.querySelector('em').classList.add('fort'));
  um(AUFTAKTOFFEN,auf);um(AUFTAKTKERN,()=>auftaktKern());um(AUFTAKTSATZ,()=>frei('gut'));um(AUFTAKTENDE,()=>ende(300,AUFTAKTKLANG))})}

/* ---- Was danach gesagt und gezeigt wird ---- */
const auftaktKopf=()=>`${gruss()}${anrede()}. Willkommen${AUF.vorher?' zurück':''}.`,claudeWach=()=>bereit?Promise.resolve():new Promise(r=>{let n=0;const u=setInterval(()=>{if(bereit||++n>80){clearInterval(u);r()}},100)});
/* liest Listen, Kalender und Wetter schon während des Bildes */
function auftaktVorab(ruf){const listen=Promise.all([mitteilungen,fristen,aufgaben,erinnerungen].map(l=>l.fertig)).then(()=>binnen(kalLauf,3e3));let d=null;
 const neu=ruf||!berichtDa(),wetter=!neu?Promise.resolve(''):(kannHuelle('wetter.lesen')?Promise.resolve():claudeWach()).then(()=>wetterTag(undefined,1)).then(t=>{d=t?wetterMerk?.d||null:null;return t},()=>'')
 return{karten:()=>neu&&tagKarten(),
  async rest(kopf){await binnen(listen,2500);if(!neu)return kurzLage();const w=await binnen(wetter,6500)||'',an=WK.zug===zug,soll=!berichtDa()&&E.tagesbericht!=='aus';let t=w;if(soll){const b=await tagesText(false,kopf);berichtFertig(b.text,E.tagesbericht!=='vorlesen');if(E.tagesbericht==='vorlesen')t=b.text.slice(kopf.length).trim()}if(an)tagBild(d);return t}}}
/* wie antworte(), nur kommt der Rest nach, während der Gruß schon spricht */
async function sprichNach(kopf,nach){wechsel();const n=nr;neueBitte('',{fertig:true});neuerZug('');tat();WK.zug=zug;const M=strom=mundFuer(n,zug.u);letzteAntwort=kopf;M.setz(kopf+' ');const w=await Promise.resolve(nach()).catch(()=>'');if(n!==nr)return'';const t=w?kopf+' '+w:kopf;letzteAntwort=t;$('ansage').textContent=t;M.ende(t);return t}
/* beim Öffnen: Auftakt, Gruß und, einmal am Tag, der Tagesbericht dazu; sonst nur, was gleich ansteht */
function auftaktStart(){return AUF.start??=(async()=>{const v=auftaktVorab();LEBT.marke('Auftakt','läuft');const wie=await auftaktSpiel(v.karten).finally(()=>LEBT.marke('Auftakt',''));if(wie!=='gut'||auftaktStill())return;const kopf=auftaktKopf();let o='';const t=await sprichNach(kopf,async()=>{const r=await v.rest(kopf);o=ortFrage();return[r,o].filter(Boolean).join(' ')});if(!t)return;/* mehrmals geöffnet, ohne etwas zu fragen: Dann bleibt im Chat nur der letzte Gruß */const l=chat.zeilen().at(-1);chat.merke({t:Date.now(),i:'',e:t,k:!l?.i&&/^gruss/.test(l?.k)?l.k:'gruss~'+neueId()});if(o)ortAntwort()})().catch(e=>console.error(e)).finally(()=>AUF.start=null)}
/* nach der Einrichtung zum ersten Mal, gleich mit dem gewählten Lied */
const auftaktErst=satz=>{if(!auftaktDran())return antworte(satz);return auftaktSpiel().then(w=>w==='gut'?antworte(satz):'')};
/* auf Zuruf, so oft man mag */
async function auftaktRuf(){AUF.vorher=true;const v=auftaktVorab(true);if(await auftaktSpiel(v.karten)!=='gut')return'';const kopf=auftaktKopf();return{text:kopf,nach:()=>v.rest(kopf)}}
const auftaktStell=an=>{E.auftakt=an;sichere();const e=$('e-auftakt');if(e)e.checked=an;return an?'Gut. Bei jedem Öffnen fahre ich mit Bild und Klang hoch.':'Der Auftakt bleibt aus. Auf „Fahr hoch“ kommt er trotzdem.'};
zuerst(/^(?:(?:so|hallo|hey|hi|leo)[, ]+)*(?:ich bin (?:jetzt |nun )?(?:wieder )?(?:zurück|zu ?hause|daheim)(?: leo)?|ich bin wieder da|fahre? (?:(?:dich|das|den|alles|leo|system|systeme|rechner|bitte|mal|jetzt|wieder) )*hoch|(?:system(?:e)? |leo )?(?:bitte )?hochfahren|(?:starte?|spiele?|zeige?)(?: mir)?(?: bitte)?(?: (?:den|die|das|noch ?mal))* (?:auftakt|hochfahr\w*|startsequenz)|auftakt)$/i,()=>auftaktRuf());
zuerst(/^(?:kein(?:en)? auftakt(?: mehr)?|(?:schalte?|stelle?|mach) (?:den |bitte )*(?:auftakt|hochfahranimation|startsequenz) (?:bitte )?(aus|ab|an|ein)|(?:auftakt|startsequenz) (aus|an))$/i,m=>auftaktStell(/^(?:an|ein)$/i.test(m[1]||m[2]||'')));
/* Escape, Leertaste und Eingabe wirken hier und nicht darunter; wer losschreibt, will schreiben */
addEventListener('keydown',e=>{if(!/wartet|laeuft/.test(AUF.stand)||e.metaKey||e.ctrlKey||e.altKey)return;if(/^(?:Escape|Enter| )$/.test(e.key)){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)auftaktTipp(e.key==='Escape'?'ab':'los')}else if(e.key.length===1)auftaktTipp('ab')},true);
beimStart(()=>{
 /* Schalter in den Einstellungen, beim Tagesbericht */
 if(!$('e-auftakt')){const s=el('input',{id:'e-auftakt',type:'checkbox',on:{change:()=>auftaktStell(s.checked)}});$('tagfeld').append(el('label',{},el('span',{},'Auftakt',el('small',{text:'bei jedem Öffnen mit Bild und Klang hochfahren'})),s))}
 const zeig=()=>{$('e-auftakt').checked=!!E.auftakt},alt=einstNeu;einstNeu=()=>{alt();zeig()};zeig();
 /* Schwarz, bis feststeht, wie es losgeht: In der App sagt das Fenster, ob es klein ist, im Browser entscheidet, ob Ton sein darf. */
 const los=async ms=>{auftaktFeld();AUF.stand='schwarz';auftaktKlang();if(document.visibilityState==='hidden')await new Promise(r=>{const g=()=>{if(document.visibilityState==='hidden')return;document.removeEventListener('visibilitychange',g);r()};document.addEventListener('visibilitychange',g)});
  if(huelle)await schlafe(ms);const ton=await auftaktTonFrei();if(AUF.stand!=='schwarz')return;AUF.stand='';if(!auftaktDran())return auftaktRaus(200);if(ton)auftaktStart();else auftaktWarte()};
 if(auftaktDran())los(450);B.da='1';huelle?.an('fenster.auf',()=>{auftaktNeu();if(auftaktDran(false,true))los(150)});
 /* Im Browser und auf dem Handy lebt die Seite im Hintergrund weiter. Kommt sie nach vorn, ist das für den Nutzer dasselbe wie Öffnen; ein kurzer Blick woandershin zählt nicht. */
 if(!huelle){const vorn=e=>{if(document.visibilityState==='hidden'){AUF.fort=Date.now();return}const f=AUF.fort;AUF.fort=0;if(!e?.persisted&&(!f||Date.now()-f<1e4))return;auftaktNeu();if(auftaktDran())los(0)};document.addEventListener('visibilitychange',vorn,true);addEventListener('pageshow',e=>{if(e.persisted)vorn(e)})}});
