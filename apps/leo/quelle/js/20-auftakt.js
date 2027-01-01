/* Auftakt: Bei jedem Öffnen fährt L.E.O. über den ganzen Bildschirm hoch, im Takt von klang/auftakt.mp3 (fehlt die Aufnahme, läuft alles stumm).
   Auch auf Zuruf („ich bin zurück“, „fahr hoch“). Erst schlägt das Lied ein paar Mal allein, dann grüßt L.E.O. in den Aufbau hinein und sagt das Wetter dort, wo der Nutzer gerade ist; danach stehen Kern und Felder da. Das Bild malt 20-auftakt-bild.
   Lässt der Browser ohne Berührung keinen Ton zu, steht bis zum ersten Tipp ein Ruhebild.
   Das Lied gehört zum Auftakt und hängt nicht an den Hinweistönen: Wer es nicht will, schaltet den Auftakt aus. */
E.auftakt??=true;KONTOFELDER.push('auftakt');
document.head.append(el('style',{id:'auftaktstil',text:`
#auftakt{position:fixed;inset:0;z-index:900;overflow:hidden;cursor:pointer;color:#f5f5f7;outline:0;user-select:none;-webkit-user-select:none;-webkit-app-region:no-drag;transition:opacity .4s}
#auftakt>*{position:absolute;pointer-events:none}#auftakt>.grund{inset:0;background:#050506;transition:opacity .8s cubic-bezier(.4,0,.3,1)}#auftakt>canvas{left:0;top:0;width:100%;height:100%}
#auftakt.offen{pointer-events:none}#auftakt.offen>.grund{opacity:0}#auftakt.weg{opacity:0;pointer-events:none}
#auftakt>p{left:0;right:0;bottom:max(9vh,calc(env(safe-area-inset-bottom,0px) + 44px));margin:0;text-align:center;font-size:17px;color:#b9bac1;opacity:0;transition:opacity .6s}#auftakt.wartet>p{opacity:1;animation:auftaktruht 2.6s ease-in-out .6s infinite alternate}@keyframes auftaktruht{to{opacity:.45}}
@media(prefers-reduced-motion:reduce){#auftakt.wartet>p{animation:none}}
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
/* die Aufnahme; gespielt werden höchstens die ersten neunzehn Sekunden */
const auftaktKlang=(()=>{let da=null;return Object.assign(()=>da??=(async()=>{if(/^file:/.test(document.baseURI))return null;const r=await fetch(new URL('klang/auftakt.mp3',document.baseURI).href);if(!r.ok||/html/.test(r.headers.get('content-type')||''))return null;return new(self.OfflineAudioContext||self.webkitOfflineAudioContext)(2,1,44100).decodeAudioData(await r.arrayBuffer())})().catch(()=>null).then(b=>{const t=b?auftaktTakt(b):null;if(JSON.stringify(t)!==JSON.stringify(lies('liedtakt',null)))leg('liedtakt',t);return b||(da=null)}),{/* die App hat das Lied eben erst gefunden */neu(){da=null}})})();
/* Die Einsätze der Aufnahme: Zu jedem Zeitpunkt in LIEDTAKT der deutlichste Anschlag in der Nähe, sonst bleibt es bei ihm. So sitzt das Bild auf der Musik, und die Länge ändert sich nicht. Gilt ab dem nächsten Öffnen, auch für die übrigen Bildschirme. */
function auftaktTakt(b){const d=b.getChannelData(0),h=Math.round(b.sampleRate*.01),n=Math.min(Math.floor(d.length/h),1750),E1=new Float32Array(n),E2=new Float32Array(n),f=new Float32Array(n);for(let i=0,j=1;i<n;i++){let a=0,c=0;for(const z=(i+1)*h;j<z;j++){a+=d[j]*d[j];c+=(d[j]-d[j-1])**2}E1[i]=Math.log(1e-4+a/h);E2[i]=Math.log(1e-5+c/h)}
 for(let i=4;i<n;i++)for(const x of[E1,E2])f[i]+=Math.max(0,x[i]-(x[i-1]+x[i-2]+x[i-3]+x[i-4])/4);const voll=[...f].sort((a,c)=>c-a)[Math.min(34,n-1)]||0,T=[];LIEDTAKT.forEach((g,k)=>{let t=g,best=voll*.3;for(let i=Math.max(4,Math.round(Math.max(g-.26,k?T[k-1]+.28:0)*100));i<=Math.min(n-1,Math.round((g+.26)*100));i++){const v=f[i]*Math.exp(-(((i/100-g)/.2)**2));if(v>best&&f[i]>voll*.3){best=v;t=i/100}}T.push(+t.toFixed(3))});return T}
/* Das Lied ist immer „Back in Black“. Die App sucht es selbst auf dem Gerät und behält davon den Anfang. Liegt es dort nicht, sagt L.E.O. es einmal. */
const liedSuche=()=>kannHuelle('auftakt.lied')?AUF.such??=huelle.tu('auftakt.lied',{tun:'suchen'}).then(r=>{if(r.neu)auftaktKlang.neu();if(r.da)leg('liedfehlt',0);else if(!lies('liedfehlt',0)){leg('liedfehlt',1);mitteile({id:'auftaktlied',quelle:'L.E.O.',rang:1,text:'Zum Hochfahren fehlt mir „Back in Black“. '+ds('Legen Sie','Leg')+' die Datei in den Ordner „Musik“, dann finde ich sie selbst.'})}return r}).catch(()=>null):Promise.resolve(null);
/* darf ohne Berührung Ton kommen? */
const auftaktTonFrei=async()=>{if(huelle)return true;try{tonwerk();if(ac.state!=='running')await binnen(ac.resume(),navigator.userActivation?.hasBeenActive?1500:350);return ac.state==='running'}catch{return false}};
/* gleich laut, ob die Aufnahme leise oder laut ausgesteuert ist */
const auftaktLaut=b=>{let s=0;for(let k=0;k<b.numberOfChannels;k++){const d=b.getChannelData(k);for(let i=0;i<d.length;i+=3)s=Math.max(s,Math.abs(d[i]))}return klemm(.95/(s||1),.5,3)};
/* wann sich das Bild öffnet, der Kern der Seite übernimmt und das Bild fort ist; danach klingt das Lied aus und ist weg, bevor darin gesungen wird */
const AUFTAKTOFFEN=AUFTAKTZERFALL+.02,AUFTAKTKERN=AUFTAKTZERFALL+.38,AUFTAKTENDE=AUFTAKTZERFALL+.84,AUFTAKTKLANG=.65,
 /* gegrüßt wird, sobald der Plan liegt. Ist das Wetter noch nicht da, wartet er darauf, höchstens bis zur Zündung. Unter der Stimme bleibt vom Lied so viel. */
 AUFTAKTGRUSS=9.9,AUFTAKTSPAET=15.6,AUFTAKTLEISE=.26;
/* die Mitte des Bildes und sein Maß in Bildschirmpunkten: Alles darin misst sich an h */
const auftaktOrt=()=>{const w=innerWidth,h=innerHeight;return{x:w/2,y:h*.46,h:Math.min(w*.207,h*.26,w*.135+24)}};
function auftaktFeld(wartet){AUF.feld?.remove();const f=AUF.feld=el('div',{id:'auftakt',role:'button',tabindex:'0','aria-label':wartet?'L.E.O. starten':'L.E.O. fährt hoch. Ein Klick überspringt.',class:wartet?'wartet':''},el('div',{class:'grund'}),el('canvas',{'aria-hidden':'true'}),el('p',{text:'Zum Starten tippen'}));f.addEventListener('click',()=>auftaktTipp());
 {const t=lies('liedtakt',null);AUFTAKTSCHLAG.splice(0,LIEDTAKT.length,...(Array.isArray(t)&&t.length===LIEDTAKT.length&&t.every((x,i)=>Math.abs(x-LIEDTAKT[i])<.3)?t:LIEDTAKT))}document.body.append(f);f.focus?.({preventScroll:true});AUF.maler=ruhig?null:auftaktMaler(f.querySelector('canvas'),auftaktOrt);/* Ohne Grafikchip und mit „Bewegung reduzieren“ bleibt es für die gute Sekunde beim schwarzen Grund: Das Einblenden über einem Standbild hält solche Macs minutenlang an. */if(!AUF.maler&&!(ruhig&&!KERN.gl))auftaktKlein(f);
 /* der Kern malt einmal im Verborgenen: Sonst übersetzt die Karte seine Schattierer erst mitten im Übergang */
 if(!ruhig&&!KERN.verdeckt){KERN.ort(0);KERN.male()}KERN.verdeckt=true;for(const id of['bild','schein'])if($(id))$(id).style.visibility='hidden';return f}
/* das kleine Bild, wenn die Grafik für das große nicht reicht oder weniger Bewegung gewünscht ist */
function auftaktKlein(f){f.classList.add('schlicht');f.querySelector('canvas')?.remove();const c=el('canvas',{'aria-hidden':'true'});f.querySelector('.grund').after(c);return AUF.maler=auftaktSchlicht(c,auftaktOrt)}
/* solange er wartet, atmet das Licht */
function auftaktWarte(){const f=AUF.feld||auftaktFeld();f.classList.add('wartet');f.setAttribute('aria-label','L.E.O. starten');AUF.stand='wartet';const t0=performance.now(),mal=()=>{if(AUF.stand!=='wartet'||AUF.feld!==f)return;requestAnimationFrame(mal);if(!document.hidden&&AUF.maler?.mal((performance.now()-t0)/1e3,true)===false){AUF.maler.weg();auftaktKlein(f)}};mal();
 const u=setInterval(()=>{if(AUF.stand!=='wartet')return clearInterval(u);if(B.z!=='ruhe'||B.form==='klein')auftaktTipp('ab')},150)}
/* wie: 'los' beginnt oder überspringt, 'ab' lässt ihn aus */
function auftaktTipp(wie='los'){if(AUF.stand==='wartet'){if(wie==='ab'){AUF.lief=true;return auftaktRaus()}try{tonwerk()}catch{}auftaktStart()}else AUF.lauf?.weiter()}
function auftaktRaus(ms=420){const f=AUF.feld,m=AUF.maler;AUF.stand='';AUF.lauf=AUF.feld=AUF.maler=null;auftaktKern(ms);if(!f)return;if(f.contains(document.activeElement))document.activeElement.blur();f.classList.add('weg');setTimeout(()=>{f.remove();m?.weg()},ms)}
/* Kern und Felder treten hervor, eines nach dem anderen */
function auftaktKern(ms=360){if(!KERN.verdeckt)return;KERN.verdeckt=false;for(const id of['bild','schein']){const e=$(id);if(!e)continue;e.style.visibility='';if(!ruhig)e.animate?.([{opacity:0},{}],{duration:ms,easing:'ease-out'})}if(ruhig)zeichne()}
function auftaktFelder(){if(!ruhig)for(const[q,delay]of[['#leiste',180],['#glasbild',180],['#insel',420]])document.querySelector(q)?.animate?.([{opacity:0},{}],{duration:760,delay,easing:'ease-out',fill:'backwards'});if(typeof SEITE==='object')SEITE.felderAn()}
/* spielt Bild und Klang; karten() ruft, wenn sich das Bild öffnet. wetter: worauf der Gruß wartet. ruf: Es spricht dasselbe Gespräch weiter, das ihn gerufen hat.
   Fertig mit 'gut', sobald gesprochen werden darf, oder mit 'weg', wenn jemand dazwischenkommt. AUF.offen und AUF.vorbei: wann das Bild aufgeht und wann es fort ist. */
function auftaktSpiel(karten,{wetter=null,ruf=false}={}){if(B.form==='klein'||AUF.lauf){karten?.();return Promise.resolve('gut')}
 let offenJa,vorbeiJa;AUF.offen=new Promise(r=>offenJa=r);AUF.vorbei=new Promise(r=>vorbeiJa=r);
 return new Promise(async ja=>{const f=AUF.feld||auftaktFeld(),n=nr,uhren=[],a=AUF.lauf={auf:false,frei:false,nr:ruf?n:null};let bild=0,quelle=null,regler=null,voll=1,pegel=1,redete=0,zu=false;AUF.stand='laeuft';AUF.lief=true;AUF.zuletzt=Date.now();f.classList.remove('wartet');f.setAttribute('aria-label','L.E.O. fährt hoch. Ein Klick überspringt.');
  holoWeg();seitenWeg(true);if(offenT())fensterZu();
  const still=s=>{if(!quelle)return;const q=quelle;quelle=null;try{blende(regler.gain,0,s);q.stop(ac.currentTime+s+.05)}catch{}},
   frei=wie=>{if(a.frei)return;a.frei=true;ja(wie)},
   /* solange er spricht, tritt das Lied zurück; ist er fertig, trägt es den Schluss wieder allein */
   leise=()=>{if(!regler||!quelle)return;const t=performance.now();if(/spricht|denkt/.test(B.z))redete=t;const p=redete&&t-redete<350?AUFTAKTLEISE:1;if(p===pegel)return;pegel=p;try{blende(regler.gain,voll*p,p<1?.3:.45)}catch{}},
   auf=()=>{if(a.auf)return;a.auf=true;f.classList.add('offen');auftaktFelder();try{karten?.()}catch(e){console.error(e)}offenJa()},
   ende=(ms,s)=>{if(zu)return;zu=true;uhren.forEach(clearTimeout);clearInterval(wache);still(s);auftaktRaus(ms);offenJa();setTimeout(()=>{cancelAnimationFrame(bild);vorbeiJa()},ms)};
  /* Klick oder Escape: sofort zu Seite und Begrüßung */
  a.weiter=()=>{auf();frei('gut');ende(420,.35);wandAuftakt()};
  const wache=setInterval(()=>{if(!a.frei){if(nr!==n||B.z==='hoert'){a.auf=a.frei=true;ja('weg');ende(260,.2)}return}
   /* er spricht schon: Wer jetzt etwas fragt, wird sofort bedient */if(a.nr==null){if(nr!==n)a.nr=nr}else if(nr!==a.nr||B.z==='hoert'&&live.trim()){a.auf=true;return ende(260,.2)}leise()},80),um=(s,g)=>uhren.push(setTimeout(g,s*1e3));
  if(ruhig){/* ein einziges stilles Bild */AUF.maler?.mal(AUFTAKTSCHLAG[17]+.25);um(1.1,auf);um(1.2,()=>frei('gut'));um(1.5,()=>ende(420,.2));return}
  /* erst steht das erste Bild wirklich da, dann beginnt die Zeit */
  await binnen(new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),600);if(zu)return;
  /* Bild und Ton beginnen zusammen. Braucht der Ton länger, setzt er später an der passenden Stelle ein. */
  let t0=0;a.ton=false;const tonAn=async()=>{if(auftaktStill())return;const ton=await auftaktKlang();if(!ton||zu||!await TONWEG.darf()||zu)return;tonart(true);const w=tonwerk();voll=auftaktLaut(ton);if(ac.state!=='running')await binnen(ac.resume(),3e3);const ab=t0?Math.max(0,(performance.now()-t0)/1e3):0;if(zu||a.frei||ab>AUFTAKTSCHLAG[8]||ac.state!=='running')return;
   regler=w.ac.createGain();regler.gain.value=ab?0:voll;if(ab)blende(regler.gain,voll,.25);quelle=w.ac.createBufferSource();quelle.buffer=ton;quelle.connect(regler).connect(w.ac.destination);quelle.start(ac.currentTime+(ab?0:.03),ab,AUFTAKTENDE+AUFTAKTKLANG+.1-ab);a.ton=true;a.tonAb=ab};
  await binnen(tonAn(),900);if(zu)return;a.t0=t0=performance.now()+30;/* die übrigen Bildschirme fahren im selben Takt hoch, jeder auf seine Art */wandAuftakt(Date.now()+30);let m=AUF.maler;
  if(m){auftaktKlang().then(b=>b&&m.klang?.(b));const mal=()=>{const t=(performance.now()-t0)/1e3;/* auch mitten im Lauf übernimmt das kleine Bild, wenn das große für diesen Rechner zu schwer ist */if(m?.mal(t)===false){m.weg();m=auftaktKlein(f)}bild=requestAnimationFrame(mal)};mal()}
  um(AUFTAKTOFFEN,auf);um(AUFTAKTKERN,()=>auftaktKern());um(AUFTAKTGRUSS,()=>wetter?wetter.then(()=>frei('gut'),()=>frei('gut')):frei('gut'));um(AUFTAKTSPAET,()=>frei('gut'));um(AUFTAKTENDE,()=>ende(300,AUFTAKTKLANG))})}

/* ---- Was er sagt und danach zeigt ---- */
const auftaktKopf=(wetter,ruf)=>[`${gruss()}${anrede()}.`,ruf?'Willkommen zurück.':AUF.vorher?'':'Willkommen.',wetter].filter(Boolean).join(' '),claudeWach=()=>bereit?Promise.resolve():new Promise(r=>{let n=0;const u=setInterval(()=>{if(bereit||++n>80){clearInterval(u);r()}},100)});
/* Liest Standort, Wetter, Listen und Kalender schon während des Bildes. Das Wetter sagt er bei jedem Öffnen, den Bericht einmal am Tag. wetter: fertig, sobald es gelesen ist; satz(): was davon bis dahin da ist. */
function auftaktVorab(ruf){const listen=Promise.all([mitteilungen,fristen,aufgaben,erinnerungen].map(l=>l.fertig)).then(()=>binnen(kalLauf,3e3)),app=kannHuelle('wetter.lesen');let d=null,satz='';
 const neu=ruf||!berichtDa(),liest=async()=>{if(app)return(await Promise.all([wetterTag(undefined,1),binnen(ortHolen(true),6e3)]))[0];await claudeWach();
   /* im Browser kostet das Lesen eine Suche: Was noch keine Stunde alt ist, gilt */
   const v=!wetterFrisch()&&wetterAlt('',36e5);if(v?.d.jetzt)wetterMerk={d:{...v.d,wo:hierOrt()},t:'',ort:hierName(),zeit:v.zeit};return wetterFrisch()?wetterMerk.d&&wetterKurz(wetterMerk.d)||wetterMerk.t:wetterTag(undefined,1)},
  wetter=liest().then(t=>{d=t?wetterMerk?.d||null:null;return satz=t&&d&&wetterGruss(d)||t||''}).catch(()=>'');
 return{karten:()=>neu&&tagKarten(),wetter,satz:()=>satz,
  async rest(kopf,mit){await binnen(listen,2500);const w=mit?'':await binnen(wetter,6500)||'',Z=zug,soll=!berichtDa()&&E.tagesbericht!=='aus';let t=w;if(!neu)return[w,kurzLage()].filter(Boolean).join(' ');
   if(soll){const b=await tagesText(false,kopf);berichtFertig(b.text,E.tagesbericht!=='vorlesen');if(E.tagesbericht==='vorlesen')t=b.text.slice(kopf.length).trim()}
   /* die Karte erst, wenn das Bild aufgeht */if(WK.zug===Z)Promise.resolve(AUF.offen).then(()=>{if(WK.zug===Z&&zug===Z)tagBild(d)});return t}}}
/* wie antworte(), nur kommt der Rest nach, während der Gruß schon spricht */
async function sprichNach(kopf,nach){wechsel();const n=nr;neueBitte('',{fertig:true});neuerZug('');tat();WK.zug=zug;const M=strom=mundFuer(n,zug.u);letzteAntwort=kopf;M.setz(kopf+' ');const w=await Promise.resolve(nach()).catch(()=>'');if(n!==nr)return'';const t=w?kopf+' '+w:kopf;letzteAntwort=t;$('ansage').textContent=t;M.ende(t);return t}
/* beim Öffnen: Auftakt, Gruß und, einmal am Tag, der Tagesbericht dazu; sonst nur, was gleich ansteht */
function auftaktStart(){return AUF.start??=(async()=>{const v=auftaktVorab();LEBT.marke('Auftakt','läuft');const wie=await auftaktSpiel(v.karten,{wetter:v.wetter});if(wie!=='gut'||auftaktStill())return;const w=v.satz?.()||'',kopf=auftaktKopf(w);let o='';const t=await sprichNach(kopf,async()=>{const r=await v.rest(kopf,!!w);o=ortFrage();return[r,o].filter(Boolean).join(' ')});if(!t)return;/* mehrmals geöffnet, ohne etwas zu fragen: Dann bleibt im Chat nur der letzte Gruß */const l=chat.zeilen().at(-1);chat.merke({t:Date.now(),i:'',e:t,k:!l?.i&&/^gruss/.test(l?.k)?l.k:'gruss~'+neueId()});if(o)ortAntwort()})().catch(e=>console.error(e)).then(()=>AUF.vorbei).finally(()=>{LEBT.marke('Auftakt','');AUF.start=null})}
/* nach der Einrichtung zum ersten Mal; das Lied dazu sucht die App vorher */
const auftaktErst=async satz=>{if(!auftaktDran())return antworte(satz);await binnen(liedSuche(),6e3);if(!auftaktDran())return antworte(satz);return auftaktSpiel().then(w=>w==='gut'?antworte(satz):'')};
/* auf Zuruf, so oft man mag */
async function auftaktRuf(){AUF.vorher=true;const v=auftaktVorab(true);if(await auftaktSpiel(v.karten,{wetter:v.wetter,ruf:true})!=='gut')return'';const w=v.satz?.()||'',kopf=auftaktKopf(w,true);return{text:kopf,nach:()=>v.rest(kopf,!!w)}}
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
 if(auftaktDran())los(450);B.da='1';if(huelle&&lies('eingerichtet',0))setTimeout(liedSuche,24e3);huelle?.an('fenster.auf',()=>{auftaktNeu();if(auftaktDran(false,true))los(150)});
 /* Im Browser und auf dem Handy lebt die Seite im Hintergrund weiter. Kommt sie nach vorn, ist das für den Nutzer dasselbe wie Öffnen; ein kurzer Blick woandershin zählt nicht. */
 if(!huelle){const vorn=e=>{if(document.visibilityState==='hidden'){AUF.fort=Date.now();return}const f=AUF.fort;AUF.fort=0;if(!e?.persisted&&(!f||Date.now()-f<1e4))return;auftaktNeu();if(auftaktDran())los(0)};document.addEventListener('visibilitychange',vorn,true);addEventListener('pageshow',e=>{if(e.persisted)vorn(e)})}});
