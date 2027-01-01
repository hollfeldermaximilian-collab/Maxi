/* Zeigen und reden: „mach das größer“, „was ist das?“, „färb das rot“, „das weg“, „das da zerlegen“. „Das“ ist die Stelle, auf die beim Wort gezeigt wurde, nicht die am Ende des Satzes.
   Gezeigt wird mit der Hand vor der Kamera, mit der Maus oder mit dem Finger auf dem Bildschirm (js/38-haende.js merkt sich den Weg). Was mit der Stelle geschieht, entscheidet die Regie (js/30-regie.js):
   Hier wird nur aus „das“ die Stelle und das Wort „hier“. Auf Feldern der Seite geht dasselbe: größer, weg, erledigt, vorlesen.
   DEUTEN.ziel(zeit)  worauf um diese Zeit gezeigt wurde · DEUTEN.befehl(satz)  Antwort oder undefined · DEUTEN.hoer(worte)  Wörter mit der Zeit, zu der sie fielen */
const DEUTEN=(()=>{const h=HOLO,K=KERN,H=HAENDE;
 document.head.append(el('style',{text:`
#app>#hpunkt{position:absolute;left:-20px;top:-20px;width:40px;height:40px;margin:0;z-index:31;border-radius:50%;pointer-events:none;background:radial-gradient(circle,rgba(226,242,255,.98) 0 3.5px,rgba(120,196,255,.42) 5px 10px,rgba(90,175,255,.12) 14px,transparent 20px);opacity:0;scale:.7;transition:opacity .28s,scale .35s var(--k)}#app>#hpunkt.sieht{opacity:.5;scale:.8}#app>#hpunkt.da{opacity:1;scale:1}
@media(prefers-reduced-motion:reduce){#app>#hpunkt{transition:none}}
`}));
 /* so lange braucht das Gehör etwa, bis ein Wort ankommt; so lange spricht man etwa an einem Buchstaben */
 const GEHOER=350,BUCHSTABE=62;
 const ZEIGWORT=/^(?:das|dies|dieses|diese|diesen|dieser|hier|da|dort|hierhin|dahin|dorthin)$/;

 /* ---- Worauf wird gezeigt? ---- */
 const feldBei=(x,y)=>{if(x<0||y<0||x>innerWidth||y>innerHeight)return null;const e=document.elementFromPoint(x,y);if(!e||FELDSICHT.aus&&e.closest('.sk')&&getComputedStyle(e.closest('.sk')).visibility==='hidden')return null;const f=e.closest('.sk,#log .karte,#meldung');return f?{e:f,id:SEITE.IDS&&Object.values(SEITE.IDS).concat('ton').find(i=>f.classList.contains('sk-'+i))||'',zeile:e.closest('.sk-z,.cer,.cich')}:null};
 /* {x,y,wie,rege: wirklich gerade gezeigt, form:{i,p}|null, feld|null} oder null */
 function ausStelle(s,t){if(!s)return null;const alter=t-s.zeit,feld=feldBei(s.x,s.y),nah=!feld&&!!H.steht()&&Math.hypot(s.x-K.x,s.y-K.y)<K.r*1.45;return{x:s.x,y:s.y,wie:s.wie,zeit:Date.now(),rege:s.art==='zeigt'||s.wie==='touch'||s.wie==='pen'||s.wie==='mouse'&&alter<4500,form:nah?REGIE.treffe(s.x,s.y):null,nah,feld,daten:h.jetzt?.daten}}
 const ziel=(t=Date.now())=>ausStelle(H.stelleUm(t),t);

 /* ---- Mithören: Zu jedem Zeigewort gehört die Stelle, die in diesem Augenblick gezeigt wurde ---- */
 let W=[],lauf=null;const gesehen=new Set,Z=[];
 function hoer(a,o){const n=Date.now();if(o!==lauf){lauf=o;gesehen.clear()}
  /* kamen mehrere Wörter auf einmal, liegen sie in Wirklichkeit hintereinander */
  W=a.map((x,i)=>{let rest=0;for(let j=i+1;j<a.length&&a[j].zeit-x.zeit<40;j++)rest+=a[j].w.length+1;return{w:schlicht(x.w),k:`${x.i}.${x.k}`,zeit:x.zeit-rest*BUCHSTABE}});
  for(const x of W){if(!ZEIGWORT.test(x.w)||gesehen.has(x.k+x.w)||n-x.zeit>6e3)continue;gesehen.add(x.k+x.w);const z=ziel(x.zeit-GEHOER);if(!z)continue;Z.push({...z,w:x.w,wort:x.zeit});if(Z.length>6)Z.shift();if(z.rege&&(z.form||z.feld))merke(z)}}
 {const alt=hoerWorte;hoerWorte=(a,o)=>{try{if(a.length&&(hoert||frei||einmal))hoer(a,o)}catch(e){console.warn('Zeigen: '+e.message)}return alt(a,o)}}
 /* die gezeigte Stelle gilt auch für alles andere, was die Regie mit „hier“ anfangen kann */
 const merke=z=>{if(z.form)REGIE.zeige({...z.form});punktAn(z)};
 /* zum gesprochenen Satz: die Stelle beim letzten Zeigewort. Zum getippten: worauf zuletzt gezeigt wurde, denn die Maus liegt jetzt am Eingabefeld. */
 function fuerSatz(s){const w=s.split(' ').filter(v=>ZEIGWORT.test(v)),n=Date.now();if(!getippt){const z=Z.findLast(z=>n-z.wort<14e3&&w.includes(z.w));if(z)return z}
  const a=H.stelle(6e4);if(!getippt)return ziel(n)||ausStelle(a,n);const klick=letzterKlick&&n-letzterKlick.zeit<2e4&&(!a||letzterKlick.zeit>a.zeit)?letzterKlick:null;return ausStelle(klick||a,n-8e3<(klick||a)?.zeit?(klick||a).zeit:n)}
 /* Feld angeklickt oder angetippt: zählt als gezeigt. Die Maus über Feldern wird nur für den Rückblick gemerkt, nicht als Stelle am Hologramm. */
 let letzterKlick=null;addEventListener('pointermove',e=>{if(e.pointerId<900)H.spur(e.clientX,e.clientY,e.pointerType||'mouse')},{passive:true});addEventListener('pointerdown',e=>{if(e.pointerId>=900)return;H.spur(e.clientX,e.clientY,e.pointerType||'mouse');if(e.target.closest?.('.sk,#log .karte')&&!e.target.closest('input,textarea,form'))letzterKlick={x:e.clientX,y:e.clientY,wie:e.pointerType||'mouse',zeit:Date.now()}},{passive:true,capture:true});

 /* ---- Der Lichtpunkt: ruhig, dort, wo L.E.O. mich zeigen sieht. Auf der Form haftet er am Punkt und dreht sich mit. ---- */
 let P=null,E=null,sucht=0;const punktE=()=>E??=$('app').appendChild(el('i',{id:'hpunkt','aria-hidden':'true'}));
 const punktAn=(z,ms=4200)=>{P={z,bis:Date.now()+ms,fest:true};setzP()},punktWeg=()=>{P=null;E?.classList.remove('da','sieht')};
 function setzP(){const z=P?.z;if(!z)return;let x=z.x,y=z.y;if(z.form&&REGIE.koerper()){const q=K.wo(z.form.p);x=q[0];y=q[1]}const e=punktE();e.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;e.classList.toggle('da',P.fest);e.classList.toggle('sieht',!P.fest)}
 {const alt=K.nachForm;K.nachForm=dt=>{alt(dt);const n=Date.now();if(P&&(n>P.bis||P.z.form&&!h.jetzt))punktWeg();
  /* solange zugehört wird und jemand auf die Form zeigt, sieht er schon vor dem Wort, wo das ankommt */
  if(hoert&&!P?.fest&&h.jetzt&&n-sucht>110){sucht=n;const s=H.stelleUm(n,260,0),z=s&&(s.art==='zeigt'||s.wie==='touch'||s.wie==='mouse'&&n-s.zeit<2500)?ausStelle(s,n):null;if(z?.form)P={z,bis:n+500};else if(P)punktWeg()}
  if(P)setzP()}}

 /* ---- Der Satz: aus „das“ wird „hier“ ---- */
 const D='(?:(?:das|dies|dieses?|diesen|dieser)(?: (?:teil|stelle|ding|stück|ecke|ende|bereich|feld|karte|zeile|eintrag|aufgabe|termin|mitteilung))?|die stelle|das (?:teil|stück|ding|feld)|hier|da|dort)(?: (?:hier|da|dort|drüben|vorne?|hinten|oben|unten))*',FUELL=/(?<!\p{L})(?:mal|bitte|doch|jetzt|einfach|leo|kurz|eben|gern|gerne|noch|etwas|viel|ein bisschen|ein stück|ganz|mir|nochmal)(?!\p{L})/gu,
  W1=(...a)=>new RegExp(`^(?:${a.join('|')})$`,'u'),
  ART=[
   ['weg',W1(`(?:(?:mache?|nimm|tu|räume?|wische?|schiebe?|schaffe?) )?${D} (?:wieder )?(?:(?:kann|soll|muss) )?(?:weg|raus|fort|wegmachen|wegnehmen|löschen|entfernen|wegräumen)`,`(?:lösche?|entferne?|streiche?) ${D}(?: (?:weg|raus|heraus))?`,`weg (?:mit (?:dem|der|das|dies\\p{L}*|hier)(?: (?:teil|stück|ding|feld|hier|da|dort))*|damit)`)],
   ['teile',W1(`(?:zerlege?|zerteile?) ${D}(?: in (?:seine )?(?:einzel)?teile)?`,`(?:nimm|baue?|ziehe?) ${D} auseinander`,`${D} (?:zerlegen|zerteilen|auseinandernehmen|auseinanderbauen|auseinanderziehen|auseinander)`)],
   ['gross',W1(`(?:(?:mache?|zeige?|hole?|ziehe?) )?${D} (?:größer|groß|näher|ran|heran|vergrößern|rangeholt|aus der nähe|im detail)(?: (?:machen|haben|zeigen|sehen|ran|heran))?`,`(?:vergrößere?|vergrößre) ${D}`,`(?:zoome?|gehe?|gehen) (?:es )?(?:näher )?(?:auf|an|in|zu)? ?${D}(?: (?:ran|heran|rein|hinein|zoomen))?`,`näher (?:an|auf) ${D}(?: ran| heran)?`)],
   ['klein',W1(`(?:mache? )?${D} (?:wieder )?(?:kleiner|klein|zu|zumachen|schließen)`,`(?:schließe?|verkleinere?) ${D}`)],
   ['fertig',W1(`${D} (?:ist |habe ich |hab ich )?(?:schon )?(?:erledigt|fertig|abgehakt|bezahlt|gemacht|abhaken)`,`hake? ${D} ab`)],
   ['licht',W1(`(?:leuchte?|strahle?) ${D}(?: an| ab)?`,`licht (?:auf )?${D}`)],
   ['daneben',W1(`(?:zeige?|stelle?|hole?) ${D} (?:daneben|extra|vergrößert daneben|heraus|raus)`)],
   ['lies',W1(`(?:lies|lese) ${D}(?: vor)?`,`was steht ${D}(?: (?:drin|drauf|geschrieben))?`,`(?:was|wer) ist (?:denn )?${D}(?: (?:denn|für ein(?:e|en)? \\p{L}+))?`)]],
  FARBE=new RegExp(`^(?:(mache?|färbe?|male?|streiche?|lackiere?) )?${D} (?:(?:in|ganz|zu) )*(\\p{L}+)(?: (?:färben|machen|anmalen|lackieren|an|streichen))?$`,'u'),
  STARK=/(?<!\p{L})(?:hier|da|dort|dies\p{L}*|stelle|teil|stück|ding|feld|zeile|eintrag)(?!\p{L})/u;
 const farbe=w=>{const n=w.replace(/^(?:hell|dunkel|knall)/,'').replace(/(?:e[nmrs]?)$/,'');return!/^(?:licht|neon|metall|stahl)$/.test(n)&&!!(STOFF[w]||STOFF[n])};
 function lese(t){let s=(' '+schlicht(t)+' ').replace(FUELL,' ').replace(/\s+/g,' ').trim().replace(/^(?:(?:und|okay|ok|so|kannst du|könntest du|ich will|ich möchte) )+/u,'');if(!s||s.split(' ').length>9)return null;for(const[art,re]of ART)if(re.test(s))return{art,s,stark:STARK.test(s)};const m=s.match(FARBE);return m&&farbe(m[2])?{art:'farbe',s,ton:m[2],stark:STARK.test(s)}:null}

 /* ---- Auf dem Hologramm ---- */
 const LANDNAME=z=>{const O=ZEIGER.ort(z.x,z.y);return O&&LAND.landBei([O.la,O.lo])?.name};
 function amHolo(b,z){const sag=t=>{const r=REGIE.befehl(t);return r};if(b.art==='lies')return undefined;/* „Was ist das?“ beantwortet der Telepointer (js/38-zeiger.js) */
  if(!REGIE.koerper()){if(b.art==='gross'){const l=LANDNAME(z);if(l)return bord(`Zeig mir ${l} auf der Karte`)??undefined;H.groesse(2);return'Größer.'}return undefined}
  if(!z.form)return undefined;const st=h.jetzt.daten.stuecke;merke(z);
  if(b.art==='gross')return sag('zoome auf hier');if(b.art==='weg')return sag('hier weg');if(b.art==='teile')return sag('zerlege hier');if(b.art==='licht')return sag('lichtstrahl auf hier');if(b.art==='daneben')return sag('hole hier heraus');
  if(b.art==='farbe'){const r=sag('färbe hier '+b.ton),um=x=>typeof x==='string'?x.replace(/^Teil \d+ in (.+)\.$/,st?'$&':'Diese Stelle in $1.'):x;return r?.then?r.then(um):um(r)}
  return undefined}

 /* ---- Auf einem Feld der Seite ---- */
 const zeilenText=(e,n=220)=>{const k=e.cloneNode(true);k.querySelectorAll('button,.icon,svg,input,form').forEach(x=>x.remove());return[...k.childNodes].map(x=>x.textContent.replace(/\s+/g,' ').trim()).filter(Boolean).join(', ').slice(0,n)};
 function amFeld(b,z){const f=z.feld,{e,id,zeile}=f,name=id?SEITE.karten[id].name:'';punktAn(z,2600);
  if(b.art==='gross'){if(!id||id==='ton')return id?'Das Feld zeigt nur den Ton, größer wird es nicht.':undefined;if(SEITE.offen!==id)SEITE.gross(id);return`${name}, größer.`}
  if(b.art==='klein'){if(SEITE.offen){SEITE.zu();return'Wieder klein.'}return undefined}
  if(b.art==='fertig'){const k=zeile?.querySelector('.sk-h:not(.an)');if(!k)return zeile?'Das lässt sich nicht abhaken.':undefined;const t=zeilenText(zeile,80);k.click();return`Abgehakt: ${t}.`}
  if(b.art==='weg'){if(e.id==='meldung'){e.hidden=true;return'Weg.'}if(e.classList.contains('karte')){e.remove();return'Weg.'}if(e.classList.contains('sk-thema')){seitenWeg();return'Weg.'}
   const k=zeile?.querySelector('.weg1');if(k){const t=zeilenText(zeile,80);return fragJa(`„${t}“ löschen?`,()=>{k.click();return'Gelöscht.'},()=>'Dann bleibt es.')}
   if(SEITE.offen===id&&id){SEITE.zu();return'Wieder klein.'}return'Dieses Feld gehört fest zur Seite. Größer und kleiner geht.'}
  if(b.art==='lies'){const q=zeile||e.querySelector('.rolle')||e,t=zeile?zeilenText(zeile):[...q.children].slice(0,3).map(x=>zeilenText(x,90)).filter(Boolean).join('. ');if(id==='ton')return`Das zeigt, wie laut ${ds('Sie sprechen','du sprichst')} und wann ich spreche.`;return zeile?`${name?name+': ':''}${t.replace(/[.,\s]+$/,'')}.`:`Das ist ${name?`das Feld „${name}“`:'eine Karte'}. ${t?t.replace(/[.,\s]+$/,'')+'.':'Gerade steht nichts darin.'}`}
  if(b.art==='farbe')return'Die Felder bleiben schwarz. Färben kann ich das Hologramm.';return undefined}

 /* ---- Regel ganz vorn ---- */
 /* der Satz galt dem, was zu sehen ist: Es bleibt stehen */
 let wartet=null;const bleib=()=>{if(!h.jetzt)return;h.zug=zug;h.basis=h.davor;h.fest=true;h.sache={nr,form:h.jetzt.form};h.aktiv=Date.now()};
 function befehl(t){if(typeof t!=='string'||t.length>90)return;const b=lese(t);if(!b)return;const z=fuerSatz(b.s);
  if(z&&(z.rege||b.stark||getippt&&z.form)){if(z.feld){const r=amFeld(b,z);if(r!==undefined){bleib();return r}}else if(z.nah||z.form){const r=amHolo(b,z);if(r!==undefined){/* getan: Der Punkt darf gehen */if(P)P.bis=Math.min(P.bis,Date.now()+1300);return r}}}
  /* nichts gezeigt, aber „das da“ gesagt: auf die Stelle warten, statt zu raten */
  if(b.stark&&H.steht()&&REGIE.koerper()&&!/^(?:lies|fertig|klein)$/.test(b.art)&&!z?.form&&!z?.feld){if(b.art==='teile')return REGIE.befehl('zerlege es');bleib();wartet={b,bis:Date.now()+2e4};return'Zeig mir die Stelle: tipp sie an.'}}
 {let ab=null;$('buehne').addEventListener('pointerdown',e=>{ab=[e.clientX,e.clientY]});addEventListener('pointerup',e=>{const w=wartet,a=ab;ab=null;if(!w||!a||Math.hypot(e.clientX-a[0],e.clientY-a[1])>9)return;wartet=null;if(Date.now()>w.bis||!H.steht())return;const z=ausStelle({x:e.clientX,y:e.clientY,wie:'touch',zeit:Date.now()},Date.now());if(!z?.form)return;h.gezogen=true;setTimeout(()=>h.gezogen=false,40);const r=amHolo(w.b,z),sag=x=>{if(x)holoSag(x)};r?.then?r.then(sag):sag(r)})}
 REGELN.unshift([/^.{4,90}$/s,(m,t)=>{try{return befehl(t)}catch(e){console.warn('Zeigen: '+e.message)}}]);vornAn++;
 SAGEN.splice(-1,0,['Zeigen und reden',['Mach das größer (dabei darauf zeigen)','Färb das rot','Das weg','Das da zerlegen','Was ist das?']]);
 return{ziel,hoer,befehl,lese,fuerSatz,punktAn,punktWeg,get punkt(){return P},get worte(){return W},get gemerkt(){return Z},get wartet(){return wartet}}})();
Object.assign(HOLO.hilf,{DEUTEN});
