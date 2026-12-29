/* Brücke zur eigenen App auf Mac und iPhone. Im Browser ist sie null, dann gelten die Wege der Webseite.
   Verzeichnis aller Aufrufe: apps/ion/ABSPRACHEN.md */
const huelle=(()=>{const n=self.__ionHuelle;if(!n)return null;const O={},los=(name,d)=>(O[name]||[]).slice().forEach(f=>{try{f(d)}catch(e){console.error(e)}});self.__ionEreignis=los;
 return{art:n.art,kann:new Set(n.kann||[]),tu:async(name,args={})=>{try{return await n.tu(name,args)}catch(q){const[,code,text]=String(q?.message||q).match(/^(\w+)\|([\s\S]*)$/)||[,'fehler',String(q?.message||q)];const e=Error(text);e.code=code;throw e}},an:(name,f)=>{(O[name]??=[]).push(f);return()=>O[name]=O[name].filter(g=>g!==f)}}})();
const kannHuelle=n=>!!huelle?.kann.has(n);
