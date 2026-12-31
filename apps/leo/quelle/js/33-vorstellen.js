/* Vorstellen: Fragt jemand nach einer Sache, einem Ort, einem Menschen oder einem Begriff, ist der Ablauf immer derselbe:
   erst das Bild und „Das hier ist …“, dann Fakten, die Herkunft auf der Weltkugel, der Name und etwas Besonderes. In der Mitte formt sich dabei die Sache,
   rechts oben steht das echte Foto mit Stichpunkten. Eine Führung wie jede andere (33-rundgang), nur dass Bild und Text getrennt fertig werden:
   „Das hier ist“ sagt L.E.O. erst, wenn wirklich etwas zu sehen ist. */
const VORSTELLEN=(()=>{
 const{nur,eben}=WISSNETZ.hilf,laeuft=G=>FUEHRUNG.jetzt===G,gilt=l=>l?.length===2&&l.every(isFinite)&&Math.abs(l[0])<=90&&Math.abs(l[1])<=180&&!!(l[0]||l[1]),paare=w=>(Array.isArray(w)?w:[]).map(z=>[nur(z?.[0],26),nur(z?.[1],40)]).filter(z=>z[0]&&z[1]).slice(0,4);
 const auftrag=(t,n,o)=>`Stelle «${t}» vor, gesprochen: lebendig, genau, kurze Sätze, keiner über sechzehn Wörter.${o.dies?` Gerade zu sehen ist «${o.dies}». Meint «${t}» genau das, stelle «${o.dies}» vor.`:''} Trägt mehreres diesen Namen, nimm das Bekannteste. Kennst du es nicht sicher, gib nur {"unbekannt":true}.
Je Abschnitt eine Zeile, in dieser Folge:
{"teil":"vorab","titel":"Überblick","ding":"genauer Name der einen sichtbaren Sache, die man dazu zeigt; bei Land oder Stadt das Wahrzeichen, bei Unsichtbarem das, was am besten dafür steht; nur der Name, wie der Artikel in der Wikipedia heißt, ohne Ort und Beschreibung","teile":["bis zu zwölf sichtbare Teile davon, je ein Wort"],"satz":"ein Satz, was es ist, ohne ein Bild zu erwähnen"}
{"teil":"bild","titel":"Aussehen","satz":"beginnt mit „Das hier ist“ und dem Namen, dann in ein bis zwei Sätzen, wie es aussieht und was daran besonders ist; bei Land und Stadt das Land oder die Stadt selbst, ohne das Wahrzeichen zu nennen","ohne":"dieselbe Beschreibung für den Fall, dass kein Bild da ist; beginnt mit dem Namen, nie mit „Das hier“ oder „Hier“","punkte":["…"]}
{"teil":"fakten","titel":"Fakten","satz":"zwei bis drei Sätze mit den eindrucksvollsten Angaben","werte":[["Name, höchstens zwei Wörter","Wert mit Einheit"]]}
{"teil":"ort","titel":"Herkunft","ort":"Ort","land":"Land auf Deutsch","breite":44.53,"laenge":10.86,"satz":"wo es gebaut, erfunden, gefunden oder geboren wurde, woher es stammt oder wo es liegt","punkte":["…"]}
{"teil":"name","titel":"Der Name","satz":"warum es so heißt","punkte":["…"]}
{"teil":"mehr","titel":"Besonderes","satz":"etwas, das kaum jemand weiß","punkte":["…"]}
punkte: ein bis zwei Stichpunkte, je höchstens fünf Wörter. werte: zwei bis vier. Weißt du Ort oder Namen nicht sicher, lass die Zeile weg. Geht es um Leid, Krieg oder Tod, bleib sachlich und ohne Begeisterung.`;

 /* ---- Was zu sehen ist ---- */
 const halte=G=>{const h=HOLO,j=h.jetzt;if(!laeuft(G))return;h.zug=zug;h.basis=h.davor;h.fest=true;h.aktiv=Date.now();if(!j)return;h.sache={nr,form:j.form};if(j.form!=='wirbel')h.letzte={form:j.form,daten:j.daten,zeit:Date.now()}},
  mitte=G=>{const d=HOLO.jetzt?.daten;return!!d&&(d===G.d||d===G.karte||d===G.land)},
  foto=G=>!!G.foto&&BILDER.G.fuer===G.foto&&!!BILDER.steht(),bildDa=G=>foto(G)||mitte(G)&&HOLO.jetzt.daten!==G.karte,
  steht=G=>mitte(G)||!!G.baut||foto(G)||WK.art==='bild'&&!!G.feld?.isConnected,
  /* hält das Bild, solange er selbst spricht; hat jemand anders das Wort, entscheidet zuruf() */
  puls=G=>{if(!laeuft(G))return clearInterval(G.puls);if(nr===G.nr&&G.stand!=='fertig'&&holoDarf())halte(G)},
  bis=async(G,f,ms)=>{const n=nr,ab=Date.now();while(laeuft(G)&&nr===n&&!f()&&Date.now()-ab<ms)await schlafe(80);return!!f()};
 /* ist die Sache fertig geformt, während die Karte steht, wartet sie, bis der Satz zum Ort vorbei ist */
 const frei=async G=>{const ab=Date.now();while(laeuft(G)&&G.karte&&G.stand!=='fertig'&&G.S[G.i]?.teil==='ort'&&Date.now()-ab<2e4)await schlafe(100);if(laeuft(G)&&G.karte){await ruhe(G,G.S.find(s=>s.seit));/* auf langsamen Rechnern braucht die Karte länger, bis man sie erkennt */const j=HOLO.jetzt;if(j?.karte&&j.daten===G.karte&&await geformt(j))await schlafe(1200);G.karte=null}},
  /* eine Karte zeigen, ohne den Bau dahinter abzubrechen */karte=(form,d)=>{const h=HOLO,b=h.bau;h.bau=null;const r=karteZeigen(form,d);h.bau=b;return r};
 async function baue(G,a){const j=HOLO.jetzt,name=gross(a.name||a.bauen);G.foto=name;if(j?.form==='ding'&&schlicht(j.daten.name)===schlicht(name)){G.d=j.daten;G.foto=j.daten.wunsch?`${j.daten.name}, ${j.daten.wunsch}`:j.daten.name;if(j.daten.foto)BILDER.foto(j.daten.foto,G.foto).catch(()=>{});return halte(G)}
  if(FUND.warum()){G.ohneBild=true;holoWeg();return}G.baut=a;const r=G.r=await holoBaue(a,{sig:G.c.signal,platz:()=>frei(G)}).catch(()=>null);G.baut=0;if(!laeuft(G))return;const k=HOLO.jetzt;if(r?.gut&&k?.form==='ding')G.d=k.daten;else if(r?.gut&&k)G.land=k.daten;halte(G);
  /* hat das Wort selbst keine Gestalt, steht die Sache dafür, die Claude genannt hat */if(!r?.gut&&!r?.foto){if(!G.ersatz&&G.ding&&schlicht(G.ding)!==schlicht(name)){G.ersatz=1;return baue(G,{bauen:schlicht(G.ding),name:G.ding})}G.wartetAufDing=!G.ding;G.ohneBild=!!G.ding;return spaeter(G,a)}}
 /* macht die Bildquelle nur Pause, kommt das Bild eben etwas später nach, einmal */
 async function spaeter(G,a){const P=()=>Math.max(BILDER.G.voll,BILDER.G.sperre)-Date.now();if(G.nochmal||P()<=0||P()>3e4)return;G.nochmal=1;while(laeuft(G)&&P()>0)await schlafe(200);await frei(G);/* hat der Nutzer inzwischen etwas anderes gefragt, bleibt es dabei */if(laeuft(G)&&nr===G.nr&&!bildDa(G)&&!G.baut)return baue(G,a)}
 /* zu Land und Stadt gehört die Karte in die Mitte und das Wahrzeichen als Foto nach rechts */
 async function wahrzeichen(G){if(FUND.warum())return;const name=gross(G.ding);G.foto=name;let da=null;try{const r=await FUND.suche(name,{sig:G.c.signal,zuerst:v=>{if(laeuft(G)&&!da)da=BILDER.foto(v,name)}});if(!da&&r?.foto&&laeuft(G))await BILDER.foto(r.foto,name)}catch{}}
 function los(G,o){Object.assign(G,{name:G.thema,zeigen:!!o.zeigen,a:o.a||null,foto:'',d:null,karte:null,land:null,flog:false,baut:0,teile:[],zu:WK.zu});G.puls=setInterval(()=>puls(G),250);const a=G.a;if(a?.form){if(karteZeigen(a.form,a.daten)){G.land=HOLO.jetzt.daten;/* was die App über das Land schon weiß, steht vor der Antwort da */const l=HOLO.jetzt.land;if(l&&eben(l.name)===eben(G.name)&&!(WK.art&&WK.von===zug)&&landKarte(l))G.vorab=KK.vorab.werte}halte(G)}else if(a?.bauen)baue(G,a);else if(!o.dies&&HOLO.jetzt)holoWeg()}
 function jede(G,x){if(x.unbekannt){G.fremd=true;return true}/* jeden Abschnitt gibt es einmal, auch wenn Claude zwei Orte oder zwei Namen schickt */if(/^(?:vorab|bild|ort|name)$/.test(x.teil)&&G.S.some(s=>s.teil===x.teil))return true;if(!x.ding||G.ding)return false;G.ding=nur(x.ding,60);G.teile=(Array.isArray(x.teile)?x.teile:[]).map(eben).filter(v=>v.length>2).slice(0,12);
  if(G.dies){/* „Erzähl mir was über das Auto“ */G.name=G.thema=gross(G.ding);baue(G,G.a={bauen:schlicht(G.ding),name:G.ding})}else if(!G.a)baue(G,G.a={bauen:schlicht(G.ding),name:G.ding});else if(G.a.form)wahrzeichen(G);else if(G.wartetAufDing){G.wartetAufDing=false;if(schlicht(G.ding)===schlicht(G.foto)){G.ohneBild=true;spaeter(G,G.a)}else{G.ersatz=1;baue(G,{bauen:schlicht(G.ding),name:G.ding})}}return false}

 /* ohne Bild kein Zeigen, auch wenn Claude es trotzdem so schreibt: Ein bloßes „Das hier ist der Eiffelturm.“ entfällt, sonst bleibt „Das ist“ */
 const ungesehen=t=>t.replace(/^(?:Das hier|Hier) (?:ist|sind|siehst du|sehen Sie)(?: [^\s.!?]+){1,5}[.!] (?=\S)/,'').replace(/^(?:Das hier|Hier) (ist|sind)/,'Das $1');
 /* ---- Reihenfolge ---- was noch nicht zu sehen ist, wartet; solange kommt etwas anderes dran */
 async function vor(G,i,wartet){const S=G.S,nimm=async re=>{for(let k=i+1;;k++){const x=await wartet(G,k);if(!x||!laeuft(G))return false;if(re.test(x.teil)){S.splice(i,0,...S.splice(k,1));return true}}};
  for(let n=0;n<5&&laeuft(G);n++){const s=S[i];if(!s)return;
   if(s.teil==='vorab'&&bildDa(G)&&await wartet(G,i+1)){S.splice(i,1);continue}
   if(s.teil==='bild'&&!bildDa(G)){if(!G.ohneBild&&await bis(G,()=>bildDa(G)||G.ohneBild,G.vorgezogen?9000:4500))continue;if(!G.ohneBild&&!G.vorgezogen){G.vorgezogen=true;if(await nimm(/^fakten$/))continue}s.satz=ungesehen(s.ohne||s.satz);return}
   /* ist das Bild vorgestellt und die Sache formt sich noch, zeigt die Mitte solange schon ihre Herkunft, sobald die feststeht */const da=HOLO.jetzt?.form==='ding';if(G.baut&&!da&&/^(?:fakten|name|mehr)$/.test(s.teil)&&S.slice(0,i).some(v=>v.teil==='bild')&&!S.slice(0,i).some(v=>v.teil==='ort')){const k=S.findIndex((v,k)=>k>i&&v.teil==='ort'&&gilt(v.lage));if(k>0)S.splice(i,0,...S.splice(k,1))}
   /* steht sie schon und wird nur noch geprüft, fliegt niemand weg */else if(G.baut&&da&&s.teil==='ort')await bis(G,()=>!G.baut,12e3);
   return}}
 /* ---- Weltkugel ---- erst der Blick auf die Erde, dann hinunter zum Ort; danach steht wieder die Sache da */
 /* Eine einzige Karte und eine einzige Fahrt: Kugel und Land sind dieselbe Form, der Ort steht nur einmal da. Kommt der Abschnitt nach einer Zwischenfrage noch einmal, liegt die Karte gleich da. */
 function flug(G,s){const h=HOLO,l=(s.land?landVon(s.land):null)||landBei(s.lage),name=s.ort||l?.name||G.name,n=G.land?{...G.land,flug:1}:l&&{name:l.name,ort:name,lage:s.lage,flug:1},da=!!G.karte&&h.jetzt?.daten===G.karte;if(da)return;
  const d=n&&karte('land',n)?n:{hin:s.lage,ebenen:{orte:[{name,lage:s.lage}]}};if(d!==n&&!karte('globus',d))return;G.karte=d;if(h.jetzt.karte&&!ruhig){if(G.flog)h.nah=1;else h.weit=2.3}if(!G.flog)s.seit=Date.now();G.flog=true;halte(G)}
 function heim(G){if(!G.karte||HOLO.jetzt?.daten!==G.karte)return;const d=G.d,l=G.land;if(d?holo('ding',d,1):l&&karteZeigen('land',l)){G.karte=null;halte(G)}}
 /* Bild und Hologramm hängen nicht am Text. Blieb er aus oder war er nicht zu lesen, laufen sie zu Ende wie bei „Zeig mir …“, und L.E.O. sagt, was daraus wurde. */
 function leer(G,satz){const n=nr,dazu=G.zeigen?'':ds('Zu sehen ist es, nur die Antwort dazu kam gerade nicht an. Fragen Sie mich gleich noch einmal.','Zu sehen ist es, nur die Antwort dazu kam gerade nicht an. Frag mich gleich noch einmal.'),danach=(a,sonst)=>{holoBaue(a,{laut:sonst?undefined:()=>true}).then(r=>{const t=r.gut||sonst&&r.foto?dazu:sonst;if(t&&nr===n)holoSag(t,n)},()=>{});return''};
  halte(G);clearInterval(G.puls);if(G.baut)return danach(G.baut);if(bildDa(G))return G.r&&!G.r.gut&&G.r.foto?nurFoto():dazu;return G.a||G.ding||FUND.warum()?satz:danach({bauen:schlicht(G.name),name:G.name},satz)}
 /* Kam gewöhnlicher Text statt der Zeilen, ist das eine Antwort wie jede andere: Er wird gesprochen, seine Stichpunkte kommen ins Feld, und was aus dem Hologramm wird, sagt L.E.O. danach. */
 function prosa(G,roh){let t=rangWeg(String(roh||'')).replace(/[*#`]+/g,'').replace(/\s+/g,' ').trim();if(!t||/[{}]/.test(t))return null;if(t.length>690)t=t.slice(0,690).replace(/[^.!?]*$/,'')||t.slice(0,690);const k=karteAus(roh);if(k)antwortKarte(k);
  if(G.baut)holoBaue(G.baut,{laut:()=>true});else if(G.zeigen&&G.r&&!G.r.gut&&G.r.foto)t+=' '+nurFoto();return{teil:'mehr',titel:G.name,satz:t}}
 function zeig(G){const s=G.S[G.i];halte(G);if(s.teil==='ort'&&gilt(s.lage))flug(G,s);else heim(G);feld(G);return true}
 /* rechts oben: Werte und Stichpunkte wachsen mit, das Foto steht darüber */
 function feld(G){const S=G.S.slice(0,G.i+1).filter(s=>s.gesagt),jetzt1=G.S[G.i],W1=S.flatMap(s=>s.werte).slice(0,4),V=G.vorab||[],/* jede Angabe einmal, die der Antwort gilt */W=[...V.map(z=>W1.find(y=>eben(y[0])===eben(z[0]))||z),...W1.filter(y=>!V.some(z=>eben(z[0])===eben(y[0])))].slice(0,6),P=S.flatMap(s=>s.punkte.map(t=>({t,neu:s===jetzt1&&!s.gezeigt}))).slice(-(W.length?Math.max(2,6-W.length):6)),Q=[...new Map(S.filter(s=>s.url).map(s=>[s.quelle||s.url,s])).values()].slice(0,2);/* hat er das Feld geschlossen, bleibt es zu */if(!W1.length&&!P.length||WK.zu!==G.zu)return;
  const k=wkKarte(G.name,null,W.length?el('dl',{class:'vs-werte'},...W.flatMap(([n,v])=>[el('dt',{text:n}),el('dd',{text:v})])):null,P.length?el('ul',{class:'wk-punkte vs-liste'},...P.map(p=>el('li',{class:p.neu?'vs-neu':'',text:gross(p.t)}))):null,Q.length?el('p',{class:'wk-klein wk-quelle'},...Q.map(s=>el('a',{href:s.url,target:'_blank',rel:'noopener',text:s.quelle||'Quelle'}))):null);
  const e=k.querySelector('ul,dl');if(!seitenZeig('bild',k))return;G.feld=e;jetzt1.gezeigt=true;const r=e.closest('.rolle');if(r)r.scrollTop=r.scrollHeight}
 async function fertig(G){await schlafe(2600);if(laeuft(G)&&G.stand==='fertig'&&nr===G.nr)heim(G)}
 /* den Flug zum Ort sieht man zu Ende, auch wenn der Satz kürzer war oder der Rechner langsam zeichnet */
 const ruhe=async(G,s)=>{let da=0;const h=HOLO,weg=()=>Date.now()-s.seit;while(laeuft(G)&&nr===G.nr&&s?.seit&&weg()<16e3){if(!da&&(!h.jetzt?.karte||h.jetzt.daten!==G.karte||h.nah>=1))da=weg();if(da&&weg()>Math.max(8200,da+1800))break;await schlafe(120)}};
 const zeile=G=>{const s=G.S[G.i],alles=G.S.filter(s=>s.gesagt).map(s=>s.satz).join(' ').slice(0,1500);return G.stand==='fertig'?`ZULETZT VORGESTELLT: „${G.name}“. ${alles} Fragt er dazu nach, antworte kurz und wiederhole nichts davon.`:s?`GERADE LÄUFT: Du stellst „${G.name}“ vor, eben: ${s.satz} Fragt er dazwischen, antworte in höchstens drei Sätzen. Danach geht es von selbst weiter, kündige das nicht an.`:''};
 Object.assign(FUEHRUNG.ART,{portraet:{n:6,wort:'Abschnitt',frei:true,kopf:()=>FUND.da()?reihum('portraet',['Moment, das zeige ich dir.','Gern, sieh dir das an.','Das zeige ich dir am besten.']).replace('dir',ds('Ihnen','dir')).replace('sieh dir',ds('sehen Sie sich','sieh dir')):'Gern.',auftrag,los,jede,vor,zeig,leer,prosa,steht,feld,fertig,ruhe,zeile,
  haelt:(G,fuer)=>!!fuer&&fuer===G.foto&&(/^(?:laeuft|frage)$/.test(G.stand)||mitte(G)||!!G.baut),/* nennt der Satz ein anderes Land oder einen anderen Ort, gehört die Mitte dessen Karte */anderswo:(G,roh)=>{let a=null;try{a=sacheVon(roh)}catch{}return!!a?.form&&!gleich(G,a.daten?.ort||a.name||'')},neues:(G,roh)=>{const w=wovon(roh);if(w)return!gleich(G,w.name);return willSehen(roh)&&!!sacheVon(roh)&&!teilVon(G,sacheVon(roh).bauen||'')}}});
 const gleich=(G,w)=>[G.name,G.ding,G.foto].some(n=>n&&eben(n)===eben(w)),teilVon=(G,w)=>!!w&&w.split(' ').some(v=>{const q=eben(v);return q.length>2&&G.teile?.some(t=>t===q||q.length>4&&(t.startsWith(q)||q.startsWith(t)))});

 /* ---- Wann ---- nur, was kein anderer Befehl für sich genommen hat (siehe unten) */
 const NICHT=/(?<!\p{L})(?:nur|kurz|unterschied\p{L}*|vergleich\p{L}*|witz\p{L}*|märchen|rätsel|nachricht\p{L}*|neuigkeit\p{L}*|neues|neueste\p{L}*|aktuell\p{L}*|heute|gestern|morgen|gerade|derzeit|momentan|kurs\p{L}*|preis\p{L}*|kostet\p{L}*|wetter\p{L}*|sekunden|anleitung|rezept\p{L}*|bilder|fotos|videos?|gute[rsnm]?|einfacher|genauer|kürzer|ausführlicher|langsamer|anders|besser)(?!\p{L})|^(?:und )?was (?:ist|war) mit /u,
  ROLLE=/(?:kanzler|präsident|könig|papst|minister|trainer|meister|gewinner|sieger|bürgermeister|vorsitzende|chef|kapitän)\p{L}*$/u,ART1='(?:(?:der|die|das|den|dem|ein|eine|einen|einem|einer)\\s+)?',
  VORSTELL=new RegExp(`^(?:(?:bitte|leo|kannst du|könntest du|können sie|und|jetzt|mal)\\s+)*stell\\p{L}* (?:mir|uns) (?:(?:bitte|mal|doch|kurz)\\s+)*${ART1}(\\p{L}.*?) vor$`,'u'),
  DAZU=/^(?:(?:bitte|und|dann|jetzt|kannst du|leo)\s+)*(?:erzähl|sag|erklär)\p{L}* (?:(?:mir|uns|bitte|mal|doch|noch)\s+)*(?:(?:etwas|was|mehr|alles)\s+)*(?:dazu|darüber|davon)$/u,
  UEBERX=new RegExp(`^erzähl mir über ${ART1}(\\p{L}.*)$`,'u'),WASIST=new RegExp(`^(?:was|wer) (?:ist|sind|war|waren) (?:(?:denn|eigentlich|genau) )*${ART1}(\\p{L}.*)$`,'u'),ERKLAER=new RegExp(`^(?:erklär|beschreib)\\p{L}* (?:(?:mir|uns|bitte|mal|doch)\\s+)*(?:was )?${ART1}(\\p{L}.*?)(?: (?:ist|sind|war|waren))?$`,'u');
 /* worum es geht: {name, a: was die Mitte zeigt, dies: was gerade dasteht und gemeint sein kann} oder nichts */
 function wovon(roh){roh=String(roh||'').trim();const s=schlicht(roh);if(!s||roh.length>140||/^dokument „/i.test(roh)||NICHT.test(s))return;let m,w='';const j=HOLO.jetzt,da=j?.form==='ding'?j.daten.name:'';
  if(DAZU.test(s))return da?{name:da,a:{bauen:j.daten.bauen||schlicht(da),name:da}}:undefined;
  const zeig=/^(?:zeig|will|möchte)/.test(sachFrage(roh))&&willSehen(roh);
  if(m=s.match(VORSTELL))w=m[1];else if(m=gleichesMit(s))w=m[1].replace(new RegExp('^'+ART1),'');else{if(WISSEN.PERSOENLICH.test(s)||BEFEHL_SATZ.test(s)||ZEITFRAGE.test(s)||WETTER.test(s)&&!wetterDing(roh))return;const f=sachFrage(roh);
   if(m=f.match(UEBERX))w=m[1];else if(!MEISTE.test(f)&&((m=f.match(WASIST))||(m=f.match(ERKLAER)))){w=m[1];if(w.split(' ').length>4||/(?<!\p{L})(?:von|vom|in|im|für|zwischen|und|oder|mit|wenn|dass|wie|zu|bei|nach|passiert|los)(?!\p{L})/u.test(w))return}
   else if(zeig){const a=sacheVon(roh);if(!a?.bauen)return;/* Flüsse, Gebiete und Grenzen gehören auf eine Karte */try{const k=kartenLesen('zeig mir '+a.name);if(k&&(k.neu.length||k.zu!=null||k.frei))return}catch{}/* ein Teil dessen, was dasteht, holt Claude heran */const G=FUEHRUNG.jetzt;if(j?.form==='ding'&&(G?.A.frei?teilVon(G,a.bauen):/(?<!\p{L})(?:der|die|das|den|dem)(?!\p{L})/u.test(s)&&!/ /.test(a.bauen)))return;return{name:a.name,a,zeigen:true}}
   else return}
  w=hintenAb(w).trim();if(w.length<3||w.length>60||KEINBAU.test(w)||BLOSS.test(w)||ROLLE.test(w)||eigenName(w)||!hauptwort(roh,w))return;const wer=/^(?:und )?wer /.test(s),name=geschrieben(roh,w);let a=null;try{a=sacheVon(roh)}catch{}
  /* „das Auto“, während eins dasteht: Claude entscheidet, ob es genau dieses ist */if(da&&!wer&&!/ /.test(w)&&schlicht(da)!==w&&/(?<!\p{L})(?:das|den|die|dem|der|diese\p{L}*) /u.test(s))return{name,dies:da};
  if(a?.form&&!/^(?:land|globus)$/.test(a.form))return;if(!a&&wer)a={bauen:w,name};return{name:a?.name||name,a}}
 function satz(roh){/* ohne Netz: der gewohnte Weg sagt es sofort und merkt sich die Frage */if(navigator.onLine===false||!sample||dialog||dolmetsch||telefonat||mitschrift||!holoDarf())return;const v=wovon(roh);return v&&WISSEN.los('portraet',v.name,v)}
 /* ganz hinten: erst wenn weder Dialog noch Befehl den Satz genommen haben */
 beimStart(()=>{const alt=bordFolge,nach=(r,roh)=>{if(r!=null)return r;try{return satz(roh)??r}catch(e){console.warn('Vorstellen: '+(e.stack||e.message));return r}};bordFolge=roh=>{const r=alt(roh);return r?.then?r.then(x=>nach(x,roh)):nach(r,roh)}});
 document.head.append(el('style',{text:'.sk-thema .wk-punkte li.vs-neu{animation:s-an .7s var(--k) both}@media(prefers-reduced-motion:reduce){.sk-thema .wk-punkte li.vs-neu{animation:none}}/* Foto, Werte und Stichpunkte zugleich: Das Feld wird so hoch, wie es dafür nötig ist */@media(min-width:1000px){.sk-heute.sk-thema:has(.vs-werte,.vs-liste){flex:0 1 auto;max-height:100%}}'}));
 return{satz,wovon,paare}})();
