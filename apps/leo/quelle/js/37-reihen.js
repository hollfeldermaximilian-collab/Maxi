/* Messreihen: ein Name, eine Einheit, Werte mit Zeit und Herkunft. Temperatur, Gewicht, Puls, Preise: alles, was man über die Zeit verfolgen will.
   REIHEN.trag(name,wert,{einheit,t,quelle,art}), REIHEN.letzter(name) → {t,w,q} oder null, REIHEN.zeig(name) stellt den Verlauf in die Mitte. */
const REIHEN=(()=>{
 const L=liste('messreihen',()=>{}),klein=t=>String(t??'').toLowerCase().trim(),MAX=400;
 const hol=n=>L.items.find(r=>klein(r.name)===klein(n))||null;
 function trag(name,wert,{einheit='',t=Date.now(),quelle='nutzer',art='',ort=''}={}){if(!name||!isFinite(wert))return null;const r=hol(name)||{name:String(name).slice(0,60),werte:[]},W=[...(r.werte||[]).filter(v=>Math.abs(v.t-t)>1e3||v.o!==ort),{t:+t,w:+wert,q:quelle,...(ort?{o:ort}:{})}].sort((a,b)=>a.t-b.t).slice(-MAX);return L.setze({...r,einheit:einheit||r.einheit||'',art:art||r.art||'',werte:W})}
 const letzter=n=>hol(n)?.werte?.at(-1)||null;
 function zeig(n,mehr={}){const r=typeof n==='string'?hol(n):n;if(!r?.werte?.length)return null;const Q=new Set(r.werte.map(v=>v.q)),orte=[...new Set(r.werte.map(v=>v.o||''))];return DIAGRAMM.zeig({art:'verlauf',titel:r.name,einheit:r.einheit,herkunft:[...Q].every(q=>q==='nutzer')?'nutzer':'netz',daten:r.werte.map(v=>({t:v.t,name:DIAGRAMM.tagT(v.t),wert:v.w,reihe:v.o||''})),...(r.ziel!=null?{linie:{wert:r.ziel,name:r.zielName||'Ziel'}}:{}),...(orte.length>4?{daten:r.werte.map(v=>({t:v.t,wert:v.w}))}:{}),...mehr})}
 return{L,hol,trag,letzter,zeig}})();
