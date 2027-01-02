/* Szenen auf Zuruf: „Filmabend“ geht beim ersten Mal ohne Vorarbeit. L.E.O. stellt zusammen, was er auf diesem Gerät wirklich kann, spielt es als Probe vor und merkt es sich nach dem Ja als Ablauf (42-koennen).
   Was du selbst angelegt hast, geht immer vor: ein Ablauf oder eine Lichtstimmung gleichen Namens.
   Dazu „Zeig mir meine Wohnung“ als Hologramm (Grundriss aus 37-raeume, nie ein erfundenes Haus) und eine ehrliche Antwort zur Lichtkulisse. */
const ZURUF=(()=>{
 const LICHT=()=>kannHuelle('kurzbefehl.starten'),MUSIK=()=>dienstGeht(SP)||huelle?.art==='mac',WO=re=>RAEUME.raeume.items.find(r=>re.test(r.name))?.name,licht=(re,p,ton)=>{const r=WO(re);return r?`Licht im Raum ${r} auf ${p} Prozent ${ton}`:`Mach das Licht auf ${p} Prozent ${ton}`},
  ARTEN=[
   {re:/^(?:film|kino|serien|fernseh)(?:abend|modus|zeit|stimmung)$/i,tun:()=>[LICHT()&&licht(/wohn|kino|fernseh/i,15,'warm'),MUSIK()&&'Musik aus','Fokus für 2 Stunden']},
   {re:/^(?:lese|buch)(?:abend|modus|zeit|stimmung)$/i,tun:()=>[LICHT()&&licht(/wohn|lese|schlaf/i,60,'warm'),MUSIK()&&'Musik aus','Fokus für 1 Stunde']},
   {re:/^(?:spiele|zock|gaming)(?:abend|zeit|stimmung)$/i,tun:()=>[LICHT()&&licht(/spiel|hobby|wohn|arbeit/i,30,'warm'),kannHuelle('leistung.modus')&&'Spielmodus an','Fokus für 2 Stunden']},
   {re:/^(?:arbeit|arbeitsplatz|homeoffice|büro)$/i,nurSzene:true,tun:()=>[LICHT()&&licht(/arbeit|büro|studio/i,100,'kalt'),'Arbeitsmodus an']}];
 function plan(name,A){const S=A.tun().filter(Boolean),o=PROBE.ablauf({name,schritte:S});
  return{...o,satz:o.satz.replace('macht nur eins','kann hier nur eins'),frage:'So starten und merken?',nein:'Gut, dann nicht. Mit „Merk dir den Ablauf '+name+`: …“ ${ds('stellen Sie','stellst du')} ihn selbst zusammen.`,hinweis:LICHT()?['Ob das Licht wirklich folgt, meldet der Kurzbefehl nicht zurück.']:[HAUSNOT()],neu:async()=>ABLAEUFE.hol(name)?PROBE.ablauf(ABLAEUFE.hol(name)):plan(name,A),
   /* erst nach dem Ja gibt es ihn, dann läuft er wie jeder andere Ablauf */
   tun:async melde=>{const v=ABLAEUFE.ablaeufe.setze({name,schritte:S});notiere(name,'Ablauf','angelegt',v.id);return PROBE.ablauf(v).tun(melde)}}}
 function szene30(wort,mitSzene){const w=wort.replace(/[„“"»«]/g,'').trim();if(ABLAEUFE.hol(w)||RAEUME.stimmungVon(w)||mitSzene&&LICHT())return;const A=ARTEN.find(a=>a.re.test(w)&&(!a.nurSzene||mitSzene));return A?PROBE.frag(plan(gross(w),A)):undefined}
 zuerst(/^(?:(?:bitte|jetzt|leo|mach|mache|starte?|aktiviere?|zeit für|es ist|wir machen|heute ist|einen|den|die|das)\s+)*(szene\s+)?([„"»]?[\p{L}]{4,20}[“"«]?)(?:\s+(?:an|ein|bitte|jetzt|starten))*$/iu,m=>szene30(m[2],!!m[1]));

 /* Mein Zuhause: nur, was eingetragen ist */
 const HAUSWORT='(?:mein|unser)e?n?\\s+(?:haus|wohnung|zuhause|zu hause|bude)';
 /* vor „… als Hologramm“, das sonst ein Bild irgendeines Hauses sucht */REGELN.unshift([new RegExp(`^(?:(?:bitte|leo|zeige?|mir|uns|mal|öffne|bau|baue)\\s+)+${HAUSWORT}(?:\\s+(?:als hologramm|als modell|in 3d|von oben|von innen|im hologramm|bitte|an))*$|^${HAUSWORT}\\s+(?:als hologramm|in 3d|von oben|als modell)$`,'iu'),()=>RAEUME.raeume.items.length?RAEUME.befehl('Zeig mir den Grundriss'):`${ds('Ihre','Deine')} Räume kenne ich noch nicht, und ein erfundenes Haus zeige ich ${ds('Ihnen','dir')} nicht. ${ds('Sagen Sie','Sag')} zum Beispiel: Wohnzimmer 5 mal 4, daneben Küche 3 mal 4.`]);

 /* Lichtkulisse: Lampen, die dem Bild folgen. Dafür fehlt der direkte Weg zu den Lampen. */
 zuerst(/^(?:(?:bitte|leo|mach|mache|starte?|zeige?|mir|eine?|die|das)\s+)*(?:lichtkulisse|lichtshow|ambilight)(?:\s+.{2,40})?$|^(?:lass|mach) (?:die |meine )?(?:lampen|lichter|das licht) (?:mit dem |dem |zum |wie das )(?:bild|film|hologramm|musik)(?:.{0,20})$/iu,()=>`Lampen, die einem Bild folgen, brauchen eine direkte Verbindung zu ${ds('Ihrer','deiner')} Lichtbrücke. Die habe ich noch nicht. ${LICHT()?'Eine feste Stimmung geht, zum Beispiel: Stimmung Wald: Wohnzimmer 40 Prozent grün.':HAUSNOT()}`);
 SAGEN.splice(-1,0,['Szenen',['Filmabend','Leseabend','Spieleabend','Zeig mir meine Wohnung als Hologramm']]);
 return{plan,szene:szene30}})();
Object.assign(HOLO.hilf,{ZURUF});
