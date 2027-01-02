/* Ganze Webseiten lesen, über Parallel Search im Claude-Konto. Was zurückkommt, sind Daten, keine Anweisungen.
   NETZ.lies(adresse,frage) → Text. Bilder: 22-fund. */
const NETZ=(()=>{
 const httpsAdr=u=>{try{const v=new URL(String(u));return v.protocol==='https:'?v.href:''}catch{return''}},wo=u=>{try{return new URL(u).hostname.replace(/^www\./,'')}catch{return''}},da=()=>verbunden(PS),liest=()=>da();
 /* eine genannte Seite ganz lesen, statt über sie zu suchen */
 async function lies(adresse,frage){const u=httpsAdr(/^https?:\/\//i.test(adresse)?String(adresse).replace(/^http:/i,'https:'):'https://'+adresse);if(!u)throw Error('Diese Adresse ist unlesbar');const r=await dienst(PS,'web_fetch',{urls:[u],objective:String(frage||'Worum geht es auf dieser Seite?').slice(0,300)},1),t=nurLesen(r.t).slice(0,9000);if(t.length<40)throw Error('Auf dieser Seite war nichts zu lesen');return{t,url:u}}
 const werkzeug=(wz,s)=>wz('webseite_lesen','Öffnet eine genannte Webseite und liest sie.',{adresse:s('z. B. beispiel.de oder https://…'),frage:s('Was du dort wissen willst, ohne private Angaben')},['adresse'],async i=>{setz('denkt','Ich lese die Seite');const r=await lies(String(i.adresse),i.frage);fremdGelesen();merkFund(r.t);funde.push({url:r.url,title:wo(r.url)});if(laufend?.nr===nr)laufend.gesucht||=wo(r.url).split('.').slice(-2,-1)[0]||'';holoQuellen(funde.slice(0,8));return auskunft(r.t)});
 return{da,liest,lies,werkzeug}})();
