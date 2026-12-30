/* Das Hologramm ist die Hauptsache: Steht eines, treten Chat, Kalender, Ton und Mitteilungen nach drei Sekunden zurück.
   Maus, Taste oder Tipp holen sie sofort wieder. Was zum Hologramm gehört (rechts oben), bleibt; ohne Vorlesen bleibt auch der Chat, sonst käme keine Antwort an.
   Nur im breiten Fenster, wo das Hologramm zwischen den Feldern steht. */
(()=>{const RUHE=3200;let seit=0,sache=null,maus=0;
 document.head.append(el('style',{text:`
.sk{transition:opacity .7s var(--k),transform .7s var(--k)}
@media(min-width:1000px){body[data-weit] .sk:not(.sk-thema,.sk-voll){opacity:0;transform:scale(.985)}body[data-weit][data-stumm] .sk-chat{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.sk{transition:opacity .2s}body[data-weit] .sk{transform:none!important}}
`}));
 const steht=()=>!!B.h&&B.h!=='wirbel'&&!!HOLO.jetzt&&!HOLO.karten.length&&innerWidth>=1000,
  gebraucht=()=>'w'in B||'b'in B||document.querySelector('.sk-voll,.sk:focus-within')||Date.now()-maus<12e3&&document.querySelector('.sk:hover'),
  her=()=>{seit=Date.now();if('weit'in B)delete B.weit},
  takt=()=>{const j=HOLO.jetzt;if(!steht()||gebraucht())return her();if(sache!==j?.daten){sache=j?.daten;seit=Date.now()}if(stumm())B.stumm='';else delete B.stumm;if(Date.now()-seit>RUHE&&!('weit'in B))B.weit=''};
 setInterval(takt,250);let mx=-1,my=-1;
 addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&Math.abs(e.clientX-mx)+Math.abs(e.clientY-my)<3)return;mx=e.clientX;my=e.clientY;maus=e.pointerType==='mouse'?Date.now():0;her()},{passive:true});
 addEventListener('keydown',her);addEventListener('wheel',her,{passive:true});
 /* ein Tipp auf ein unsichtbares Feld zeigt es nur, er löst nichts aus */
 let schluck=0;addEventListener('pointerdown',e=>{const zu='weit'in B&&e.target.closest?.('.sk:not(.sk-thema)')&&!(('stumm'in B)&&e.target.closest('.sk-chat'));her();if(zu)schluck=Date.now()},true);
 addEventListener('click',e=>{if(Date.now()-schluck<600){schluck=0;e.preventDefault();e.stopPropagation()}},true);
})();
