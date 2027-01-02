/* Was L.E.O. sagt, solange ein Bereich die Seite füllt: eine Zeile über den Knöpfen. Fragt er etwas, steht die Antwort als Knopf daneben, und die Zeile bleibt, bis sie beantwortet ist. */
{
 document.head.append(el('style',{text:`
#b-wort{position:absolute;left:50%;bottom:168px;transform:translateX(-50%);z-index:2;display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap;justify-content:flex-end;width:max-content;max-width:min(720px,calc(100% - 28px));padding:15px 17px 15px 23px;border-radius:28px;background:rgba(16,24,37,.93);-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px);font-size:16.5px;line-height:1.4;animation:b-an .3s var(--k)}#b-wort[hidden]{display:none}
#b-wort>p{margin:0;flex:1 1 260px;text-wrap:pretty;max-height:32vh;overflow-y:auto}#b-wort>div{display:flex;gap:8px;flex-wrap:wrap}#b-wort>div:empty{display:none}#b-wort .haupt{box-shadow:none}
body[data-bereich] #tat{display:grid;justify-items:center}body[data-bereich] #tat>.taste{width:auto;min-width:150px;background:var(--ink);color:#0b0b0d;box-shadow:none}`}));
 const p=el('p'),k=el('div'),e=el('div',{id:'b-wort',role:'status',hidden:''},p,k);$('bereich').append(e);let bis=0,uhr=0,frag=null,war='';
 /* steht darunter ein Knopf wie „Öffnen“, rückt die Zeile darüber */
 const rueck=()=>{const t=$('tat').firstElementChild?.getBoundingClientRect();e.style.bottom=t?.height?Math.max(168,$('bereich').getBoundingClientRect().bottom-t.top+12)+'px':''};
 const knopf=(t,f,haupt)=>el('button',{class:'b-knopf'+(haupt?' haupt':''),text:t,on:{click:f}}),
  tasten=()=>{if(frag===dialog)return;frag=dialog;k.replaceChildren(...(!frag?[]:frag.art==='ja'?[knopf('Nein',()=>frage('Nein')),knopf('Ja',()=>frage('Ja'),true)]:frag.art==='wahl'?frag.opt.slice(0,6).map(([n,v])=>knopf(n,()=>{const d=frag;frage2(n,()=>{dialog=null;return d.dann(v)})})):[]))},
  sieh=()=>{tasten();rueck();if(!BEREICH.da()||Date.now()>bis&&!k.childElementCount){e.hidden=true;clearInterval(uhr);uhr=0}},
  neu=()=>{const t=BEREICH.da()&&[...$('log').querySelectorAll('.er')].at(-1)?.textContent.trim();if(!t||t===war&&!e.hidden)return;war=t;p.textContent=t.replace(/(\d) (?=(?:[KMGT]B|%|Euro|Uhr|Grad|Minuten?|Stunden?)(?![\p{L}]))/gu,'$1\u00a0');bis=Date.now()+4500+t.length*55;e.hidden=false;tasten();rueck();uhr||=setInterval(sieh,250)};
 new MutationObserver(neu).observe($('log'),{childList:true,subtree:true,characterData:true});/* wer weitertippt, hat es gelesen */$('bereich').addEventListener('pointerdown',v=>{if(!e.contains(v.target)&&!k.childElementCount)e.hidden=true});new MutationObserver(rueck).observe($('tat'),{childList:true});
}
