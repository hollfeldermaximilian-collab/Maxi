/* Was L.E.O. auf dem Bildschirm verändert hat: nachlesen, zurücknehmen, als Ablauf merken. Dazu, wie schnell seine Hand ist.
   Zurückgenommen wird nur, was sich zurücknehmen lässt und noch so dasteht, wie er es hinterlassen hat. */
const NACHWEIS=(()=>{
 const S=STEUER,{glatt,wandel}=S,wort=(t,n=40)=>{t=String(t||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t},da=()=>S.da();
 const WIE={belegt:'',sichtbar:'',offen:', gesehen habe ich die Wirkung nicht',anders:', aber anders als erwartet'};
 const nenne=w=>`${w.was}${w.programm?` in ${w.programm}`:''}${w.art==='text'?w.vorher?`, vorher stand dort „${wort(w.vorher)}“`:'':w.art==='schalter'&&w.vorher?`, vorher „${wort(w.vorher)}“`:''}${WIE[w.stand]??''}`;
 function liste(){const l=wandel.filter(w=>!w.weg);if(!l.length)return'Auf dem Bildschirm habe ich in dieser Sitzung nichts verändert.';const j=l.slice(-4),n=l.length-j.length;return`${n?`${n} frühere Änderungen, zuletzt: `:''}${aufzaehl(j.map(nenne))}.`}

 /* Erst hinsehen: Hat seitdem jemand anderes daran geändert, bleibt es, wie es ist. */
 /* Ist davor noch etwas zurückzunehmen, gilt das nächste „rückgängig“ dem */
 const weg1=w=>{w.weg=true;if(wandel.some(w=>!w.weg))zuletzt={art:'weg',zeit:Date.now(),rueck:()=>zurueck()}};
 function zurueck(){const w=[...wandel].reverse().find(w=>!w.weg);if(!w)return'Da ist gerade nichts zum Zurücknehmen.';if(!da())return S.kannNicht();
  if(w.art==='endgueltig')return`${gross(w.was)}: Das lässt sich von hier aus nicht zurücknehmen.`;
  const auf=`Nimm zurück: ${w.was}`,anders='Dort steht inzwischen etwas anderes. Ich lasse es so.';
  return S.fuehre(auf,async L=>{const b=await S.sehen(L,{neu:true,bild:false});if(b.gesperrt)return S.schluss(L,b.gesperrt,'abgelehnt');if(b.programm!==w.programm)return S.schluss(L,`Das war in ${w.programm}, vorn liegt ${b.programm||'etwas anderes'}. ${ds('Holen Sie','Hol')} es nach vorn und ${ds('sagen Sie','sag')} es noch einmal`,'angehalten');
   const e=S.wieder(b,w.feld),taste={tun:'taste',taste:WIN?'Strg Z':'Befehl Z'};
   if(w.art==='schritt'){const r=await S.tu(L,taste,b);if(r.frage)return S.schluss(L,'Hier heißt diese Taste etwas anderes, ich habe nichts gedrückt','abgelehnt');const n=await S.sehen(L,{bild:false});weg1(w);return S.schluss(L,S.anders(b,n)?'Zurückgenommen':'Rückgängig gedrückt, eine Wirkung sehe ich nicht','erledigt')}
   if(!e)return S.schluss(L,`${w.feld?.name?`„${w.feld.name}“`:'Das Feld'} ist gerade nicht zu sehen`,'gescheitert');if(glatt(e.wert)!==glatt(w.nachher))return S.schluss(L,anders,'angehalten');
   const z=w.art==='schalter'?{tun:'klick',nr:e.nr}:w.vorher?{tun:'tippen',nr:e.nr,text:w.vorher,ersetzen:true}:e.fokus?taste:null;
   const pruef=async(N,vor)=>{const n=await S.sehen(N,{bild:false}),f=S.wieder(n,w.feld),ok=f&&glatt(f.wert)===glatt(w.vorher);if(ok)weg1(w);return S.schluss(N,ok?w.art==='schalter'?`„${w.feld.name}“ steht wieder wie vorher`:'Es steht wieder da wie vorher':`Zurückgenommen habe ich es, aber dort steht jetzt „${wort(f?.wert)}“`,ok?'erledigt':'gescheitert')};
   if(!z){const k=await S.tu(L,{tun:'klick',nr:e.nr},b);if(k.frage)return S.schluss(L,'Das nehme ich lieber nicht ungefragt zurück','abgelehnt');const n=await S.sehen(L,{bild:false});await S.tu(L,taste,n);return pruef(L)}
   const r=await S.tu(L,z,b);return r.frage?S.frageJa(L,z,b,r,N=>pruef(N)):pruef(L)},{bild:false})}

 /* ---- Tempo der Hand ---- */
 const STUFEN=['bedächtig','ausgewogen','schnell'],SAGT={bedächtig:'Gut, ich klicke bedächtig.',ausgewogen:'Gut, ich klicke in normalem Tempo.',schnell:'Gut, ich klicke schnell.'};
 function tempo(k){const m=String(k).match(/^(?:(?:bitte|und|jetzt)\s+)*(?:(?:klicke?|arbeite?|bediene?|bewege? (?:dich|die maus|den zeiger))\s+(?:(?:bitte|mal|wieder|ab jetzt|etwas|ein bisschen|ein wenig|viel|doch|du)\s+)*|(?:das )?(?:klick|maus|zeiger)-?tempo\s*(?:auf|:)?\s*|tempo (?:der maus|beim klicken)\s*(?:auf|:)?\s*)(langsamer|langsam|bedächtig(?:er)?|gemächlich|schneller|schnell|flott(?:er)?|zügig(?:er)?|ausgewogen|normal|mittel)$/i);
  const n=m?m[1].toLowerCase():STEUER.laeuft()&&/^(?:(?:bitte|mach|geh|etwas|mal|ein bisschen|nicht so)\s+)*(langsamer|schneller|schnell)$/i.test(k)?(/nicht so schnell|langsamer/i.test(k)?'langsamer':'schneller'):'';if(!n)return undefined;if(!da())return S.kannNicht();
  const i=Math.max(0,STUFEN.indexOf(lies('klicktempo','ausgewogen'))),j=/er$/.test(n)?klemm(i+(/^(?:langsamer|bedächtiger)$/.test(n)?-1:1),0,2):/^(?:langsam|bedächtig|gemächlich)$/.test(n)?0:/^(?:ausgewogen|normal|mittel)$/.test(n)?1:2;leg('klicktempo',STUFEN[j]);return j===i&&/er$/.test(n)?`${j?'Schneller':'Langsamer'} geht es nicht.`:SAGT[STUFEN[j]]}
 /* Nur Gemessenes: Mitte und langsamster Fall der letzten Schritte */
 function messung(){const a={};for(const[n,ms]of S.mess)(a[n]??=[]).push(ms);const o={};for(const[n,l]of Object.entries(a)){const s=[...l].sort((x,y)=>x-y),q=p=>Math.round(s[Math.min(s.length-1,Math.floor(p*s.length))]);o[n]={zahl:s.length,mitte:q(.5),p95:q(.95)}}return o}
 function wieSchnell(){const o=messung(),s=v=>dez(v/1000)+' Sekunden';if(!o.tun)return'In dieser Sitzung habe ich noch nichts bedient.';return`Hinsehen dauert bei mir ${s(o.sehen.mitte)}${o.denken?`, überlegen ${s(o.denken.mitte)}`:''}, ein Handgriff ${s(o.tun.mitte)}. Gemessen an ${o.tun.zahl} ${o.tun.zahl===1?'Schritt':'Schritten'}.`}
 const dez=v=>v.toFixed(1).replace('.',',');

 /* ---- Abläufe: ein gelungener Weg zum Wiederholen ----
    Gemerkt werden Schritte mit Programm, Art und Namen des Elements, nie Bildpunkte. Vor jedem wird neu hingesehen, und alle Bremsen gelten wie beim ersten Mal. */
 const alle=()=>lies('ablaeufe',[]),namen=n=>glatt(n).replace(/^(?:den |das |die |mein(?:en|e)? )?(?:ablauf )?/,'');
 const hol=n=>{const s=schlicht(namen(n));return s?alle().find(a=>schlicht(a.name)===s):undefined},frisch=()=>{const w=S.weg();return!!w&&Date.now()-w.zeit<6e5},loesche=a=>{leg('ablaeufe',alle().filter(v=>v.name!==a.name));notiere(a.name,'Ablauf','gelöscht');seitenWeg();return`Gelöscht: Ablauf „${a.name}“.`},
  zeig=a=>{tafel({titel:a.name,zeichen:'liste',punkte:a.schritte.map((s,i)=>`${i+1}. ${gross(schritt(s))}`),knoepfe:[{text:'Starten',tu:()=>frage2(`Starte ${a.name}`,()=>starte(a.name,''))},{text:'Löschen',tu:()=>frage2(`Lösch den Ablauf ${a.name}`,()=>loesche(a))}]});return`„${a.name}“, auf dem Bildschirm: ${aufzaehl(a.schritte.slice(0,4).map(schritt))}${a.schritte.length>4?' und so weiter':''}.`};
 const schritt=s=>s.tun==='tippen'?`tippe „${wort(s.text,24)}“${s.name?` in „${wort(s.name,30)}“`:''}`:s.tun==='programm'?`öffne ${s.name}`:s.tun==='taste'?`drücke ${s.taste}`:s.tun==='scrollen'?'blättere':`${/^doppel/.test(s.tun)?'öffne':'klicke'} „${wort(s.name,30)}“`;
 function merkAblauf(name){const w=S.weg();if(!frisch())return`Dafür muss ich gerade etwas auf dem Bildschirm erledigt haben. ${ds('Lassen Sie','Lass')} es mich einmal tun, dann merke ich es mir.`;const l=w.spur.filter(s=>s.tun!=='warten');if(l.some(s=>s.punkt||s.tun==='ziehen'||/klick$/.test(s.tun)&&!s.name))return'Bei diesem Weg musste ich nach dem Bild klicken. Das würde beim nächsten Mal nicht sicher passen, deshalb merke ich ihn mir nicht.';
  if(l.some(s=>s.text&&geheimnis(s.text)))return'Darin steckt etwas Geheimes. Das merke ich mir nicht.';name=wort(name,40);const da=!!hol(name)||!!ABLAEUFE.hol(name);
  return fragJa(`Ich merke mir „${name}“ mit ${l.length===1?'einem Schritt':l.length+' Schritten'}: ${aufzaehl(l.slice(0,6).map(schritt))}${l.length>6?' und so weiter':''}.${da?' Den alten gleichen Namens ersetze ich.':''} Passt das?`,()=>{const g=ABLAEUFE.hol(name);if(g)ABLAEUFE.ablaeufe.loesche(g.id);leg('ablaeufe',[...alle().filter(a=>namen(a.name)!==namen(name)),{name,auftrag:w.auftrag,schritte:l,zeit:Date.now(),fassung:1}].slice(-30));notiere(`Ablauf „${name}“ gemerkt`,'Bildschirm','erledigt');return`Gemerkt. ${ds('Sagen Sie','Sag')} „Starte den Ablauf ${name}“.`},'Gut, dann nicht.')}
 function starte(name,mit){const a=hol(name);if(!a)return`Einen Ablauf „${name}“ kenne ich nicht.`;if(!da())return S.kannNicht();
  const felder=a.schritte.filter(s=>s.tun==='tippen'),neu=mit?mit.split(/\s*(?:,|\sund\s)\s*/).filter(Boolean):[];if(neu.length&&neu.length!==felder.length)return fragText(`Darin tippe ich ${felder.length===1?'an einer Stelle':`an ${felder.length} Stellen`}: ${aufzaehl(felder.map(s=>`„${s.name||s.text}“`))}. Was soll dort stehen, mit Komma getrennt?`,t=>starte(name,t));
  if(neu.some(geheimnis))return{text:`Passwörter und Zahlungsdaten ${ds('tippen Sie','tippst du')} bitte selbst.`,geheim:true};const schritte=a.schritte.map(s=>({...s}));let i=0;for(const s of schritte)if(s.tun==='tippen'&&neu.length){s.text=neu[i++]}
  return freigabe('steuern',{satz:`Soll ich dafür den Bildschirm übernehmen?`,tun:()=>S.fuehre(`Ablauf „${a.name}“${neu.length?` mit ${neu.join(', ')}`:''}`,L=>lauf(L,a,schritte,0),{bild:false})})}
 async function lauf(L,a,l,ab){MODUS.arbeite(true);let b=await S.sehen(L,L.id?{bild:false}:{neu:true,bild:false});
  for(let i=ab;i<l.length;i++){const s=l[i];if(b.gesperrt)return S.schluss(L,b.gesperrt,'abgelehnt');let z={...s};delete z.programm;delete z.rolle;if(s.tun!=='programm')delete z.name;
   /* Öffnet sich etwas langsam, sieht er noch zweimal hin, bevor er aufgibt */
   if(s.tun!=='programm'){const da=()=>b.programm===s.programm&&(!s.name||b.elemente.some(e=>e.rolle===s.rolle&&e.name===s.name&&!e.aus));for(let m=0;m<2&&!da();m++){await schlafe(400);b=await S.sehen(L,{bild:false});if(b.gesperrt)return S.schluss(L,b.gesperrt,'abgelehnt')}
    if(!da())return S.schluss(L,`Bei Schritt ${i+1} von ${l.length} sieht es anders aus als beim letzten Mal: ${s.name?`„${wort(s.name)}“ fehlt`:`vorn liegt ${b.programm||'etwas anderes'}`}`,'gescheitert')}
   if(s.name&&s.tun!=='programm')z.nr=S.wieder(b,{rolle:s.rolle,name:s.name,x:0,y:0}).nr;MODUS.setze('',`Schritt ${i+1} von ${l.length}: ${schritt(s)}`);
   const r=await S.tu(L,z,b);if(r.frage)return S.frageJa(L,z,b,r,N=>lauf(N,a,l,i+1));const n=await S.sehen(L,{bild:false}),st=n.gesperrt?'offen':S.belege(z,r.e,b,n);if(!n.gesperrt)S.merke(L,z,r.e,b,n,st);
   if(st==='offen'&&s.tun!=='scrollen')return S.schluss(L,`Schritt ${i+1} von ${l.length} blieb ohne sichtbare Wirkung: ${schritt(s)}`,'gescheitert');b=n}
  return S.schluss(L,`„${a.name}“ ist durch, alle ${l.length} Schritte haben gewirkt`,'erledigt')}

 /* ---- Sätze ---- */
 const SAETZE=[[/^(?:(?:mach|mache|nimm|stell|stelle)\s+)(?:(?:bitte|mal)\s+)*(?:deine |die )?(?:letzte|vorige) (?:änderung|eingabe)(?: auf dem bildschirm| am bildschirm)?(?: wieder)? (?:rückgängig|zurück)$|^stell(?:e)? (?:das|es) wieder so (?:ein|hin)?,? ?wie (?:es )?vorher(?: war)?$/i,()=>wandel.length?zurueck():undefined],
  [/^was hast du (?:(?:da|gerade|eben|alles|jetzt|auf dem bildschirm|am bildschirm|dort)\s+)*(?:geändert|verändert|umgestellt|verstellt)$|^zeig(?:e)? mir,? was du (?:(?:da|gerade|eben|alles|auf dem bildschirm)\s+)*(?:geändert|verändert) hast$/i,()=>liste()],
  [/^wie schnell (?:bist|warst|klickst) du(?: beim (?:bedienen|klicken))?$/i,(m,t)=>S.mess.length||/klick|bedien/i.test(t)?wieSchnell():undefined],
  [/^(?:merk|merke|speicher|speichere) (?:dir )?(?:(?:bitte|mal)\s+)*(?:das|diesen ablauf|den ablauf|diesen weg|das so)(?: bitte)? (?:als ablauf|als|unter dem namen|unter)\s+(.+)$/i,/* war der letzte Weg einer auf dem Bildschirm, ist er gemeint; sonst die letzten Sätze (42-koennen) */(m,t)=>{const n=m[1].replace(/^ablauf\s+/i,'');return frisch()?merkAblauf(n):/ablauf/i.test(t)?ABLAEUFE.ausLetzten(5,n):undefined}],
  [/^(?:starte?|mach(?:e)?|führ(?:e)?|spiel(?:e)?|wiederhol(?:e)?)\s+(?:(?:bitte|mal)\s+)*(?:den |meinen )?ablauf\s+(.+?)(?:\s+(?:aus|ab|durch))?(?:\s+mit\s+(.+))?$/i,m=>hol(m[1])?starte(m[1],m[2]||''):m[2]&&hol(`${m[1]} mit ${m[2]}`)?starte(`${m[1]} mit ${m[2]}`,''):undefined]]; /* Zeigen, Aufzählen und Vergessen gelten für alle Abläufe zugleich und stehen in 42-koennen */
 GANZES.unshift([/^/,(m,t,roh)=>{if(dialog)return undefined;const k=ohneAnrede(String(roh||t).trim()).replace(/[„“”"]/g,'').replace(/[\s.,!?…]+$/,'').replace(/\s+/g,' ');for(const[re,f]of SAETZE){const v=k.match(re);if(v){const r=f(v,k);if(r!==undefined)return r}}return undefined}]);
 return{liste,zurueck,tempo,messung,alle,hol,zeig,loesche,starte,merkAblauf}})();
