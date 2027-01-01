/* In welcher Sprache L.E.O. zuhört: Vorgabe Deutsch, auf Wunsch eine andere („Hör ab jetzt auf Englisch“). Der Dolmetscher und das Rollenspiel gehen vor.
   Leos eigenes Gehör auf dem Gerät kennt nur Deutsch; dann wird nichts umgestellt, sondern gesagt. Die Sofortbefehle bleiben deutsch, alles andere versteht Claude. */
const OHRSPRACHE=(()=>{KONTOFELDER.push('hoersprache');
 const name=c=>SPRACHEN[c]?.[0]||c,WAHL1=()=>Object.keys(SPRACHEN).filter(c=>LOKAL[c]),von=n=>{const q=String(n||'').toLowerCase().trim();return WAHL1().find(c=>SPRACHEN[c].some(x=>x.toLowerCase()===q))||WAHL1().find(c=>SPRACHEN[c].some(x=>x.toLowerCase()===q.replace(/e[nrs]?$/,'')))||''},
  aktuell=()=>{const c=E.hoersprache;return c&&c!=='de'&&SPRACHEN[c]&&hoertSprache(c)?c:''};
 function setze(c){if(!SPRACHEN[c])return'';if(c!=='de'&&OHRAPP&&WIN){return`${name(c)} kann ich hier nicht hören. Das Gehör der PC-App versteht nur Deutsch.`}if(c!=='de'&&!hoertSprache(c)){return ohrDa()?`${name(c)} kann ich hier nicht hören. Mein eigenes Gehör auf diesem Gerät versteht nur Deutsch.`:'Dafür brauche ich das Mikrofon, und das ist hier gerade nicht frei.'}
  E.hoersprache=c==='de'?'':c;sichere();ohrPflege();return c==='de'?'Ich höre wieder auf Deutsch zu.':`Ab jetzt höre ich auf ${name(c)} zu. Kurzbefehle verstehe ich weiter nur auf Deutsch.`}
 /* der Browser kennt die eingestellte Sprache doch nicht: zurück auf Deutsch, statt taub zu bleiben */
 function kannNicht(){const c=E.hoersprache;if(!c||dolmetsch||HAKEN.ohr?.())return false;E.hoersprache='';sichere();toast(`${name(c)} versteht dieses Gehör nicht. Ich höre wieder auf Deutsch zu.`);return true}
 huelle?.an('ohr.stand',d=>{if(d?.grund==='sprache')kannNicht()});
 GANZES.unshift([/^/,(m,t,roh)=>{if(dialog||t.length>90)return;const s=ohneAnrede(roh||t).replace(/[.!?]+$/,'').trim();let x;
  if(x=s.match(/^(?:(?:bitte|leo)[,\s]+)*(?:hör(?:e|st du)?|versteh(?:e)?)(?: mir| mich)?(?: (?:bitte|mal|ab jetzt|jetzt|ab sofort|künftig|wieder))* (?:auf|in) (\p{L}+)(?: zu)?$/iu)||s.match(/^(?:stell|setz|schalt)\w* (?:bitte |mal )*(?:das |dein |die )?(?:gehör|spracherkennung|hörsprache|zuhören)(?: wieder| jetzt)* auf (\p{L}+)(?: um| ein)?$/iu)||s.match(/^(?:hörsprache|gehör)[:\s]+(\p{L}+)$/iu)||s.match(/^ich (?:spreche|rede) (?:ab jetzt|jetzt|ab sofort|künftig|wieder)(?: wieder| nur| mit dir)* (?:auf )?(\p{L}+)(?: mit dir)?$/iu)){const c=von(x[1]);return c?setze(c):undefined}
  if(/^(?:in|auf) welcher sprache hörst du(?: (?:gerade|mir|eigentlich))*(?: zu)?$|^welche sprache (?:hörst|verstehst) du gerade$/i.test(s)){const c=aktuell();return c?`Auf ${name(c)}. „Hör wieder auf Deutsch“ stellt es zurück.`:'Auf Deutsch.'}}]);
 beimStart(()=>{SAGEN.splice(-1,0,['Zuhören',['Hör ab jetzt auf Englisch','Hör wieder auf Deutsch']])});
 return{jetzt:aktuell,setze,kannNicht}})();
