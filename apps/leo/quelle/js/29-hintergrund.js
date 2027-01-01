/* Der lebendige Hintergrund auf Mac und PC: an, aus, Motive wechseln, dazu der Zustand von Leo für die Bilder. Gezeichnet wird er in wand.js, die Anzeigen darauf in wandfelder.js.
   L.E.O. selbst steht immer auf dem linken Bildschirm. Bei mehreren Bildschirmen wechseln deshalb nur die Motive der anderen. */
let wandAn=()=>Promise.resolve('');
/* Der Auftakt läuft auf allen Bildschirmen zugleich. um: wann das Lied beginnt; ohne Angabe: übersprungen. */
let wandAuftakt=()=>{};
{
 const da=()=>kannHuelle('hintergrund.setze'),MOTIV=[['das Hologramm',/hologramm|kern|kugel(?!n)/],['die Seide',/seide|wellen?|band|bänder|strom/],['die Erde',/erde|welt|globus|planet/],['das Gebirge',/gebirge|berge?|tal|landschaft/],['die Glaskugeln',/glas|kugeln|blasen/]];
 const nur=()=>`Den Bildschirmhintergrund ${ds('Ihres Rechners','deines Rechners')} kann nur meine eigene App für Mac und Windows ersetzen.`;
 let zuletzt='';const pegel=()=>B.z==='spricht'?stimmPegel()||0:B.z==='hoert'?ohrPegel()??0:0;
 const sag=immer=>{const d={art:'leo',z:B.z||'ruhe',pegel:Math.round(klemm(pegel())*50)/50,/* steht er groß im Fenster, tritt er dahinter zurück: Es gibt ihn nur einmal */fenster:B.form!=='klein'&&document.visibilityState==='visible'},t=JSON.stringify(d);if(!immer&&t===zuletzt)return;zuletzt=t;huelle.tu('hintergrund.sag',d).catch(()=>{})};
 const wo=n=>n>1?` auf ${['','','zwei','drei','vier','fünf','sechs'][n]||n} Bildschirmen, jeder mit einem eigenen Motiv`:'';
 let schalter=null;const zeig=s=>{if(schalter)schalter.checked=!!s?.an;return s};
 async function stelle(an){if(!da())return nur();try{const s=zeig(await huelle.tu('hintergrund.setze',{an}));if(an)sag(true);return!an?`Der Hintergrund ist aus, ${ds('Ihr','dein')} eigener ist wieder da.`:s.zeigt?`Der Hintergrund läuft${wo(s.zeigt)}.`:s.grund||'Er erscheint, sobald der Schreibtisch bereit ist.'}catch(e){zeig(await huelle.tu('hintergrund.stand').catch(()=>null));return e.message}}
 wandAn=async()=>{if(!da())return nur();const s=await huelle.tu('hintergrund.stand').catch(()=>null);if(s&&!s.an){const t=await stelle(true);if(!/läuft/.test(t))return t}return''};
 /* n: ein bestimmtes Motiv, ohne Angabe das nächste. Mit einem Bildschirm liegt es dort, sonst auf dem zweiten: Der linke gehört L.E.O. */
 async function wechsle(n){if(!da())return nur();const f=await wandAn();if(f)return f;const s=await huelle.tu('hintergrund.stand').catch(()=>null),viele=s?.schirme?.length>1,alt=(lies('wand',{}).dreh|0)%5,d=n??(viele?(alt||1)%4+1:(alt+1)%5);leg('wand',{dreh:d});sag(true);
  if(viele&&!d)return`Das Hologramm bleibt auf ${ds('Ihrem','deinem')} linken Bildschirm.`;return`${gross(MOTIV[d][0])} ${d===4?'liegen':'liegt'} jetzt auf ${viele?'Bildschirm 2, ich bleibe links':ds('Ihrem','deinem')+' Bildschirm'}.`}
 beimStart(()=>{if(!da())return;
  schalter=el('input',{type:'checkbox',id:'e-wand',on:{change:()=>stelle(schalter.checked).then(t=>/läuft|ist aus/.test(t)||toast(t,0,0,8e3))}});
  ($('e-name')?.closest('.gruppe')||document.querySelector('.tafel[data-t="Einstellungen"]>*'))?.before(el('div',{class:'gruppe',id:'wandfeld'},el('label',{},el('span',{},'Lebendiger Hintergrund',el('small',{text:'L.E.O. auf dem linken Bildschirm, daneben eigene Motive'})),schalter),el('button',{id:'wandneu',on:{click:()=>wechsle().then(t=>toast(t))}},el('span',{text:'Motive wechseln'})),...(self.wandfeldSchalter?.()||[])));
  huelle.tu('hintergrund.stand').then(zeig,()=>{});sag(true);wandAuftakt=um=>{huelle.tu('hintergrund.sag',{art:'auftakt',um:um||0,weiter:!um}).catch(()=>{})};document.addEventListener('visibilitychange',()=>sag());let uhr=0;const lauf=()=>{sag();if(B.z==='ruhe'){clearInterval(uhr);uhr=0}};
  new MutationObserver(()=>{sag();if(B.z!=='ruhe'&&!uhr)uhr=setInterval(lauf,70)}).observe(document.body,{attributes:true,attributeFilter:['data-z','data-form']})});
 const BITTE='(?:(?:bitte|mal|jetzt|wieder|mir|einfach|leo) )*',DER='(?:(?:den|die|das|meinen?|einen?|ein) )?(?:(?:lebendigen?|animierten?|bewegten?|neuen?|anderen?|anderes|neues) )*',HG='(?:(?:windows|desktop|pc|mac(?:book)?)[- ]?|(?:bild)?schirm|schreibtisch)?(?:hinterg(?:rund|ründe)(?:bild(?:er)?|motive?)?|wallpaper)';
 REGELN.unshift(
  [new RegExp(`^(?:(?:mach|mache|schalte?|stelle?|dreh) ${BITTE})?${DER}${HG} ${BITTE}(an|ein|aus|ab|weg)(?:schalten|machen|stellen)?(?: bitte)?$|^(starte?|beende|stopp?e?|entferne?|zeige?|aktiviere?|deaktiviere?) ${BITTE}${DER}${HG}$`,'i'),m=>{const w=(m[1]||m[2]).toLowerCase();return stelle(!/^(?:aus|ab|weg|beende|stopp|entfern|deaktiv)/.test(w))}],
  [new RegExp(`^(?:(?:wechsle|wechsel|ändere?|tausche?|nimm|gib|mach|zeige?|ich (?:will|möchte|hätte gern)) ${BITTE})?(?:(?:den|die|das|einen?|ein|meinen?) )?(?:(?:nächste[rsn]?|andere[rsn]?|neue[rsn]?) )?${HG}(?: ${BITTE}(?:wechseln|ändern|tauschen|aus|haben))?(?: bitte)?$|^(?:nächstes|anderes|neues) motiv$|^(?:wechsle|wechsel|tausche?) ${BITTE}(?:das motiv|die motive)$`,'i'),(m,t)=>/wechs|änder|tausch|nächst|ander|neue/i.test(t)?wechsle():undefined],
  [new RegExp(`^(?:(?:mach|mache|nimm|stelle?|zeige?|leg|ich (?:will|möchte)) ${BITTE})?(?:(?:den|die|das) )?([a-zäöüß]+) (?:als|auf den|in den|im|auf dem) ${HG}(?: ${BITTE}(?:haben|sehen|legen))?$|^${HG} ([a-zäöüß]+)$`,'i'),m=>{const w=(m[1]||m[2]).toLowerCase(),n=MOTIV.findIndex(x=>x[1].test(w));return n<0?undefined:wechsle(n)}]);}
