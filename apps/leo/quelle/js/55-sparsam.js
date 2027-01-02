/* Sparsames Hologramm: Auf Akku, im Stromsparmodus und neben einem laufenden Spiel zeichnet der Kern weniger Bilder, halb so viele Punkte und etwas gröber. Am Netz und ohne Spiel bleibt jeder Punkt, wie er ist.
   Woher er es weiß: lage.neu mit akku und sparsam (ABSPRACHEN.md), im Browser der Akku des Geräts. */
{
 const WEIL={spiel:'gerade ein Spiel läuft',akku:'das Gerät auf Akku läuft',modus:'der Stromsparmodus an ist'};
 const grund=()=>{const l=RUHE.lage;return E.sparHolo===false?'':l.spiel||l.spielt?'spiel':l.akku||!huelle&&akku?.charging===false?'akku':l.sparsam?'modus':''},pruef=()=>{const g=grund();KERN.spare(g==='spiel'?2:g?1:0)};
 beimStart(()=>{setInterval(pruef,3e3);if(huelle){huelle.an('lage.neu',pruef);huelle.an('spiele.laeuft',()=>setTimeout(pruef,0))}});
 const stelle=an=>{E.sparHolo=an;sichere();pruef();return an?'Gut. Auf Akku und neben einem Spiel zeichne ich sparsamer.':'Gut. Das Hologramm läuft immer mit voller Kraft, auch auf Akku und neben einem Spiel.'};
 const H='(?:das |dein |beim |am )?(?:hologramm|holo|animation(?:en)?|die animation(?:en)?)';
 zuerst(new RegExp(`^(?:bitte )?(?:zeige?|zeichne|lass|mach|stelle?|halte?) ${H} (?:bitte |auch |auf akku |beim spielen )*(?:immer|stets|trotzdem) (?:flüssig|in voller (?:qualität|güte|auflösung)|mit voller kraft|scharf|voll)(?: laufen| zeichnen)?$|^(?:spare?) (?:bitte )?nicht (?:mehr )?${H}$|^${H} (?:immer|stets) (?:flüssig|in voller (?:qualität|güte|auflösung)|mit voller kraft)$`,'iu'),()=>stelle(false));
 zuerst(new RegExp(`^(?:bitte )?spare?(?: bitte| wieder| ruhig)* ${H}(?: .{0,30})?$|^${H} (?:darf|soll) (?:wieder )?(?:strom |akku )?sparen$|^(?:zeichne|mach) ${H} (?:wieder )?spars?amer$`,'iu'),()=>stelle(true));
 zuerst(new RegExp(`^(?:warum|wieso|weshalb) (?:ruckelt|stockt|läuft|ist) ${H}(?: (?:so|gerade|denn|heute|etwas))*(?: (?:langsam|ruckelig|grob|unscharf|sparsam))?$`,'iu'),()=>{const g=grund();return g?`Weil ${WEIL[g]}, zeichne ich mit weniger Bildern und Punkten. Soll es immer voll laufen, ${ds('sagen Sie','sag')}: „Hologramm immer flüssig“.`:undefined});
}
