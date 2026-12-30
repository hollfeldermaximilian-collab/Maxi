/* Bildvorrat: eigene Bilddateien neben der Seite (bilder/), für Fassungen, in denen fremde Bilder gesperrt sind, und als Rückfall ohne Netz.
   bilder/inhalt.json beschreibt jedes Bild (Name, Rufnamen, Land, Zeile, Ort, Urheber, Lizenz, Quelle), bilder/flaggen.json enthält die Flaggen der Länder.
   Liegt kein Vorrat bei, bleibt alles beim Weg über Wikipedia. Was der Vorrat nicht kennt, zeigt er nicht. */
const BILDLAGER=(()=>{
 const A=[],N=new Map,V={da:false,A},wo=/^file:/.test(document.baseURI)?'':new URL('bilder/',document.baseURI).href;
 const hol=n=>!wo?Promise.resolve(null):fetch(wo+n,{cache:'no-cache'}).then(r=>r.ok?r.json():null).catch(()=>null),
  key=s=>String(s??'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').replace(/[^\p{L}\d]+/gu,' ').trim(),
  text=(v,n)=>String(v??'').replace(/[\p{Cc}\p{Cf}]+/gu,' ').slice(0,n),netz=u=>{try{const v=new URL(u);return/^https?:$/.test(v.protocol)?v.href:null}catch{return null}};
 /* Entfernung in Kilometern, für Orte in der Nähe genau genug */
 const km=(a,b)=>a&&b?Math.hypot(a[0]-b[0],((a[1]-b[1]+540)%360-180)*Math.cos((a[0]+b[0])*Math.PI/360))*111.2:Infinity;
 function lies(J){if(!Array.isArray(J?.bilder)||!Array.isArray(J.felder))return;for(const z of J.bilder){const o=Object.fromEntries(J.felder.map((f,i)=>[f,z[i]]));if(!/^[\w-]+$/.test(o.datei||'')||!o.name)continue;const q=o.quelle?netz(/^https?:/.test(o.quelle)?o.quelle:'https://www.flickr.com/photos/'+o.quelle):null;
   const e={name:text(o.name,60),ruf:(o.ruf||[]).map(r=>text(r,60)),land:text(o.land,40),zeile:text(o.zeile,90),ort:Array.isArray(o.ort)&&o.ort.length===2&&o.ort.every(isFinite)?o.ort:null,art:text(o.art,12),bild:{src:wo+o.datei+'.webp',w:+o.w||900,h:+o.h||600,autor:text(o.urheber,44),lizenz:text(J.lizenzen?.[o.lizenz]??o.lizenz,24),seite:q,wo:/\bflickr\.com$/.test(q?new URL(q).hostname:'')?'Flickr':''}};
   A.push(e);for(const n of[e.name,...e.ruf]){const k=key(n);if(k&&!N.has(k))N.set(k,e)}}V.da=A.length>0}
 /* bereit: der Vorrat ist gelesen oder es gibt keinen. Länger als drei Sekunden wartet darauf niemand. */
 V.bereit=Promise.race([hol('inhalt.json').then(lies).catch(()=>{}),new Promise(f=>setTimeout(f,3e3))]);
 V.finde=(name,formen=s=>[s])=>{for(const f of formen(String(name??'').trim())){const e=N.get(key(f));if(e)return e}return null};
 V.beiOrt=(ort,weit=30)=>A.filter(e=>e.ort&&e.art!=='ort'&&km(e.ort,ort)<=weit).sort((a,b)=>(km(a.ort,ort)>10)-(km(b.ort,ort)>10));
 /* ein Land: sein Wahrzeichen, die Hauptstadt und was es dort sonst zu sehen gibt */
 V.vonLand=(l,wahr)=>{const L=A.filter(e=>e.land===l.name),h=l.hauptstadt&&V.finde(l.hauptstadt),haupt=h?.land===l.name?h:null,w=wahr&&V.finde(wahr),eigen=w?.land===l.name?w:L.find(e=>e!==haupt&&e.art==='bauwerk')||L.find(e=>e!==haupt)||null;return{wahr:eigen,haupt:haupt===eigen?null:haupt,mehr:L.filter(e=>e!==haupt&&e!==eigen)}};
 let F=null;V.flagge=async land=>{F??=hol('flaggen.json');const J=await F;if(!J){F=null;return null}const f=J.flaggen?.[land];return Array.isArray(f)&&/^[\w+/=]+$/.test(f[2])?{src:'data:image/webp;base64,'+f[2],w:f[0],h:f[1],autor:'',lizenz:text(J.lizenz,24),seite:netz(J.quelle),wo:''}:null};
 V.km=km;return V})();
