/* Geht der Mac oder PC an, fährt L.E.O. über dem ganzen Bildschirm hoch. Das schwarze Bild darüber und dahinter stellt die App (start.*); diese Seite sagt ihr, wann das Intro beginnt und wann es vorbei ist. Danach gleitet das Bild weg, und L.E.O. steht im großen Fenster.
   Kommt kein Intro, sagt sie das gleich. Hängt etwas, geht das Bild nach wenigen Sekunden auch ohne sie. */
{
 const da=()=>kannHuelle('start.fertig'),will=()=>lies('startbild',true)!==false;
 beimStart(async()=>{if(!da())return;
  /* ohne Intro bliebe nur Schwarz */const sag=()=>huelle.tu('start.setze',{an:will()&&!!E.auftakt}).catch(()=>{});sag();
  const s=await huelle.tu('start.stand').catch(()=>null);if(!s?.laeuft)return;
  const t0=performance.now();let lief=0,aus=0;const ende=()=>{clearInterval(u);huelle.tu('start.fertig').catch(()=>{})},u=setInterval(()=>{const n=performance.now();if(AUF.stand==='laeuft'){if(!lief){lief=n;huelle.tu('start.spielt').catch(()=>{})}aus=0;return}
   /* erst wenn die Seite dahinter ganz da ist */if(auftaktOffen()&&!lief)return;aus||=n;if(n-aus>(lief?1100:n-t0<3e3?1500:300))ende()},80);
  huelle.an('start.weiter',()=>auftaktTipp())});
 zuerst(new RegExp(`^(?:(?:mach|mache|schalte?|stelle?) )?(?:(?:bitte|mal) )*(?:das |den |die )?(?:startbild(?:schirm)?|(?:vollbild|hochfahren) beim (?:an(?:schalten|melden)|(?:mac|pc|rechner)[- ]?start)) (?:(?:bitte|mal|wieder) )*(an|ein|aus|ab|weg)(?:schalten|machen)?$`,'i'),m=>{if(!da())return;const an=/^(?:an|ein)$/i.test(m[1]);leg('startbild',an);huelle.tu('start.setze',{an:an&&!!E.auftakt}).catch(()=>{});
  return an?E.auftakt?`Gut. Geht der ${RECHNER} an, fahre ich wieder über den ganzen Bildschirm hoch.`:`Gut. Dafür muss auch der Auftakt an sein, ${ds('sagen Sie','sag')} dazu „Auftakt an“.`:`Gut. Geht der ${RECHNER} an, bin ich still da und komme auf „Hey L.E.O.“.`});
}
