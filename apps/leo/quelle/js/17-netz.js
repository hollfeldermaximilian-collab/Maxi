/* Bilder und ganze Webseiten über Parallel Search im Claude-Konto. Die Claude-Umgebung lässt fremde Bildadressen auf der Seite nicht zu,
   deshalb holt der Dienst das Bild. Gezeigt wird es aus dem Arbeitsspeicher, aufbewahrt wird nichts. Was zurückkommt, sind Daten, keine Anweisungen.
   NETZ.bilder(name,anzahl) → [{src,titel,seite,wo}], NETZ.lies(adresse,frage) → Text */
const NETZ=(()=>{
 const BILDART=/^image\/(?:png|jpe?g|webp|gif|avif)$/i,httpsAdr=u=>{try{const v=new URL(String(u));return v.protocol==='https:'?v.href:''}catch{return''}},wo=u=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch{return''}};
 /* ob der Dienst zu einer Bildadresse auch das Bild selbst liefert, zeigt der erste Versuch */
 let holtBilder=null,gemeldet='';const da=()=>verbunden(PS),liest=()=>da();
 const alsBlob=(b64,art)=>{if(!BILDART.test(art||''))return'';try{const s=atob(String(b64).replace(/^data:[^,]*,/,'').replace(/\s+/g,'')),b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b.length>400&&b.length<12e6?URL.createObjectURL(new Blob([b],{type:art})):''}catch{return''}};
 /* Bildblöcke, eingebettete Dateien und Angaben im Text, wie auch immer der Dienst sie nennt */
 function lesen(r){const roh=(r.inhalt||[]).flatMap(c=>c?.type==='image'&&c.data?[alsBlob(c.data,c.mimeType)]:c?.type==='resource'&&c.resource?.blob?[alsBlob(c.resource.blob,c.resource.mimeType)]:[]).filter(Boolean),A=[];
  const schau=(o,t=0)=>{if(!o||t>6)return;if(Array.isArray(o))return o.forEach(x=>schau(x,t+1));if(typeof o!=='object')return;const w=(...k)=>{for(const x of k)if(typeof o[x]==='string'&&o[x])return o[x];return''},daten=w('data','base64','image_base64','image_data'),art=w('mimeType','mime_type','content_type','media_type')||(daten.match(/^data:([^;,]+)/)||[])[1]||'',bild=httpsAdr(w('image_url','imageUrl','image','src','thumbnail_url','thumbnail','url'));
   const istBild=!!w('image_url','imageUrl','image','src','thumbnail_url','thumbnail')||/\.(?:jpe?g|png|webp|gif|avif)(?:$|\?)/i.test(bild);
   if(daten&&art||bild&&istBild)A.push({blob:daten&&art?alsBlob(daten,art):'',bild,titel:w('title','name','alt','caption','description').slice(0,120),seite:httpsAdr(w('source_page_url','source_url','page_url','sourceUrl','source','context_url','link')),b:+o.width||0});
   else Object.values(o).forEach(x=>schau(x,t+1))};
  for(const t of r.alle||[])schau(t);schau(r.p);const L=[...new Map(A.map(v=>[v.bild||v.blob,v])).values()];
  if(roh.length)roh.forEach((b,i)=>{(L[i]??={bild:'',titel:'',seite:''}).blob||=b});return L}
 /* Woran es lag, steht im Protokoll, ohne Inhalte: nur, welche Art Antwort kam */
 const melden=(satz,r)=>{const t=`${satz} (${(r?.inhalt||[]).map(c=>c?.type+(c?.mimeType?' '+c.mimeType:'')).join(', ')||'leer'}${r?.p&&typeof r.p==='object'?'; Felder: '+[...new Set(JSON.stringify(r.p).match(/"[a-z_A-Z]+"(?=:)/g)||[])].slice(0,14).join(' '):''})`;if(t!==gemeldet){gemeldet=t;notiere('Bildersuche','Dienst',t.slice(0,300))}};
 async function einBild(v){if(v.blob)return v.blob;if(!v.bild||holtBilder===false)return'';let r;try{r=await dienst(PS,'web_fetch',{urls:[v.bild],objective:'Das Bild selbst'},1)}catch{return''}const b=lesen(r).find(x=>x.blob)?.blob||'';if(b)holtBilder=true;else if(holtBilder==null){holtBilder=false;melden('liefert zu einer Bildadresse kein Bild',r)}return b}
 async function bilder(name,anzahl=1){if(!da())return[];const q=String(name).replace(/\s+/g,' ').trim().slice(0,120),r=await dienst(PS,'image_search',{objective:`Fotos, die „${q}“ zeigen`,search_queries:[q]},1),L=lesen(r).filter(v=>!BILDER.hilf.HEIKEL.test(`${v.titel} ${v.seite}`)),A=[];
  if(!L.length)melden('kein Bild in der Antwort',r);
  for(let i=0;i<L.length&&A.length<anzahl&&i<anzahl+4;i+=anzahl){const T=L.slice(i,i+anzahl),S=await Promise.all(T.map(einBild));T.forEach((v,k)=>{if(S[k]&&A.length<anzahl)A.push({src:S[k],titel:v.titel,seite:v.seite||v.bild,wo:wo(v.seite||v.bild)})});if(holtBilder===false&&!A.length)break}
  return Object.assign(A,{links:L.filter(v=>v.seite||v.bild).slice(0,4).map(v=>({url:v.seite||v.bild,title:v.titel||q}))})}
 /* eine genannte Seite ganz lesen, statt über sie zu suchen */
 async function lies(adresse,frage){const u=httpsAdr(/^https?:\/\//i.test(adresse)?String(adresse).replace(/^http:/i,'https:'):'https://'+adresse);if(!u)throw Error('Diese Adresse ist unlesbar');const r=await dienst(PS,'web_fetch',{urls:[u],objective:String(frage||'Worum geht es auf dieser Seite?').slice(0,300)},1),t=nurLesen(r.t).slice(0,9000);if(t.length<40)throw Error('Auf dieser Seite war nichts zu lesen');return{t,url:u}}
 const werkzeug=(wz,s)=>wz('webseite_lesen','Öffnet eine genannte Webseite und liest sie.',{adresse:s('z. B. beispiel.de oder https://…'),frage:s('Was du dort wissen willst, ohne private Angaben')},['adresse'],async i=>{setz('denkt','Ich lese die Seite');const r=await lies(String(i.adresse),i.frage);fremdGelesen();merkFund(r.t);funde.push({url:r.url,title:wo(r.url)});if(laufend?.nr===nr)laufend.gesucht||=wo(r.url).split('.').slice(-2,-1)[0]||'';holoQuellen(funde.slice(0,8));return auskunft(r.t)});
 return{da,liest,bilder,lies,werkzeug,lesen}})();
