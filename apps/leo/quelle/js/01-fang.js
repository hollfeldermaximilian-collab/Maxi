/* Abgefangene Fehler: Wer einen Fehler fängt, schreibt ihn mit console.error oder console.warn hin. Hier geht jeder davon zusätzlich in die Fehlerliste (57-fassung), dort nur als Art, Kennung und Stelle im Code, nie mit Inhalt. Steht so früh, damit auch Fehler beim Aufbau der Seite ankommen.
   FANG.programm(e): ein Fehler, den eine Bordregel in einen Satz verwandelt. Gezählt wird er nur, wenn er vom Programm kommt und nicht als Auskunft gemeint war. */
const FANG=(()=>{let warten=[],nimm=null;const neu=a=>{try{nimm?nimm(a):warten.length<20&&warten.push(a)}catch{}};
 for(const k of['error','warn']){const alt=console[k].bind(console);console[k]=(...a)=>{alt(...a);neu(a)}}
 return{programm:e=>{if(/^(?:Type|Reference|Range|Syntax)Error$/.test(e?.name||''))neu([e])},leite(f){nimm=f;const w=warten;warten=[];w.forEach(neu)}}})();
