/* Baukasten für alles, was in der Mitte steht und keine fotografierte Sache ist: Vergleich, Ablauf, Wissensnetz, Simulation, Zeitreise.
   koennen({name,sagt,felder,pflicht,passt,da,tu,alltag})  eine neue Fähigkeit, die Claude rufen kann; alltag: zeigt nichts in der Mitte
   zeigSzene({name,bau(N),lebt(t,dt,g),hz,schilder,tafel,regler,…})  Gestalt aus Daten oder Formeln, auf Wunsch bewegt
   punkteAuf(N,[{g,f,farbe,hell,normale}])  verteilt die Punkte auf Linien, Flächen und Körper
   tafel({titel,text,bilder,zeilen,punkte,legende,tabelle,quellen,stand,knoepfe})  das Feld rechts oben
   regler({name,von,bis,wert,an,…})  ein Schieber unter dem Hologramm
   Alles davon räumt sich selbst weg, sobald etwas anderes in der Mitte steht. */
const KOENNEN=[];
function koennen(k){if(KOENNEN.some(v=>v.name===k.name))throw Error('Diese Fähigkeit gibt es schon: '+k.name);KOENNEN.push(k);if(k.passt)PASST[k.name]=k.passt}

/* Jedes Teil bekommt Punkte nach seinem Gewicht g. f(u,v,w) → [x,y,z] mit u gleichmäßig von 0 bis 1, v und w zufällig. bereich[k]=[von,bis] sagt, wo es liegt. */
function punkteAuf(N,T0){const L=T0.filter(t=>t&&t.g>0&&t.f),S=L.reduce((a,t)=>a+t.g,0)||1,O=new Float32Array(N*3),F=new Float32Array(N*3),M=new Float32Array(N*3),H=new Float32Array(N),o={orte:O,farben:F,normalen:M,hell:H,bereich:[]},Z=Math.random;let i=0,s=0;
 /* einzeln schreiben statt set([…]): bei 147 456 Punkten achtmal so schnell */
 for(const t of L){const a=i;s+=t.g;const b=t===L.at(-1)?N:Math.min(N,Math.round(s/S*N)),n=b-a,ff=typeof t.farbe==='function',hf=typeof t.hell==='function',c0=ff?null:t.farbe||[.4,.72,1],h0=hf?0:t.hell??1;for(let k=i*3;i<b;i++,k+=3){const u=(i-a+Z())/n,v=Z(),w=Z(),p=t.f(u,v,w),c=c0||t.farbe(u,v,w,p),q=t.normale?t.normale(u,v,w,p):null;O[k]=p[0];O[k+1]=p[1];O[k+2]=p[2]||0;F[k]=c[0];F[k+1]=c[1];F[k+2]=c[2];if(q){M[k]=q[0];M[k+1]=q[1];M[k+2]=q[2]}H[i]=hf?t.hell(u,v,w,p):h0}o.bereich.push([a,b])}
 return o}

Object.assign(PFADE,{spiel:'M8 5.500v13l11-6.500z',halt2:'M8 5.500v13M16 5.500v13'});
const SZENE=(()=>{let uhr1=0,laeuft=null,reg=null;
 const steht=d=>HOLO.jetzt?.form==='szene'&&HOLO.jetzt.daten===d;
 /* Namen im Raum: immer sichtbar, nicht erst nach der Kartenfahrt */
 const namenVon=(d,t)=>(typeof d.schilder==='function'?d.schilder(t):d.schilder)?.map(m=>({raum:1,art:1,...m}));
 FORM.szene=d=>{if(!d?.bau)return null;const g=d.bau(KERN.seite?KERN.seite**2:KERN.N,d.stand);if(!g?.orte?.length)return null;if(d.ton!=null)g.ton=d.ton;d.g=g;return{f:g,wert:d.wert||'',zeile:d.zeile||'',koerper:1,greif:1,start:d.start??0,neig:d.neig??.15,pendel:d.pendel,dreht:d.dreht??0,marken:namenVon(d,0),bild:d.bild||null}};
 /* Bewegung: Die Zielpunkte wandern, der Schwarm folgt ihnen weich nach. Erst wenn die Form steht, damit der Aufbau nicht verwackelt. */
 function takt(d){clearInterval(uhr1);laeuft=d;if(!d.lebt||ruhig)return;let t=0,vor=performance.now();uhr1=setInterval(()=>{if(!steht(d)){clearInterval(uhr1);if(laeuft===d)laeuft=null;return}const n=performance.now(),dt=Math.min(.2,(n-vor)/1e3);vor=n;if(d.haelt||KERN.eis||document.hidden||KERN.morph<2.2)return;t+=dt*(d.tempo??1);d.t=t;if(d.lebt(t,dt*(d.tempo??1),d.g,d.stand)!==false)KERN.nach(d.g);if(typeof d.schilder==='function'){const L=d.schilder(t);HOLO.marken.forEach((m,i)=>{if(L[i])m.p=L[i].p})}},1e3/Math.min(20,d.hz||12))}
 /* true, wenn sie steht. Ohne Platz (kleines Fenster, Seite verdeckt) false: dann nur sprechen. */
 function zeige(d){HOLO.bau?.abort();HOLO.bau=null;HOLO.baut='';if(!holo('szene',d,1))return false;const h=HOLO;h.zug=zug;h.basis=h.davor;h.fest=true;h.sache={nr,form:'szene'};h.letzte={form:'szene',daten:d,zeit:Date.now()};h.fehl=null;takt(d);reglerWeg();if(d.regler)regler({...d.regler,fuer:d});if(d.tafel)tafel(typeof d.tafel==='function'?d.tafel():d.tafel);notiere('Hologramm: '+(d.name||'Szene'),'Hologramm','steht');return true}
 /* neu bauen, ohne dass es von vorn anfängt: für andere Werte derselben Szene */
 function anders(d,stand){if(!steht(d))return false;if(stand)d.stand={...d.stand,...stand};const g=d.bau(KERN.seite?KERN.seite**2:KERN.N,d.stand);if(!g?.orte?.length)return false;if(d.ton!=null)g.ton=d.ton;d.g=g;KERN.nach(g);if(d.schilder){/* gleich viele Namen: nur Ort und Text ändern, damit nichts flackert */const L=namenVon(d,d.t||0),M=HOLO.marken;if(M.length===L.length&&!L.some(m=>m.zeichen))M.forEach((m,i)=>{m.p=L[i].p;if(m.text!==L[i].text){m.text=m.e.textContent=L[i].text;m.w=m.e.offsetWidth}});else marken(L)}if(d.tafel)tafel(typeof d.tafel==='function'?d.tafel():d.tafel);HOLO.aktiv=Date.now();return true}

 /* ---- Schieber unter dem Hologramm ---- */
 document.head.append(el('style',{text:`
#regler{position:absolute;z-index:3;width:min(420px,72vw);display:grid;grid-template-columns:auto auto 1fr auto;align-items:center;gap:2px 12px;font-size:14px;color:var(--ink)}
#regler b{grid-column:1/-1;text-align:center;font-size:17px;font-weight:600;letter-spacing:-.015em;font-variant-numeric:tabular-nums}
#regler b,#regler input{min-width:0}#regler input{-webkit-appearance:none;appearance:none;width:100%;height:32px;margin:0;background:none;cursor:pointer}
#regler input::-webkit-slider-runnable-track{height:4px;border-radius:4px;background:linear-gradient(90deg,var(--akz) var(--voll,0%),rgba(255,255,255,.18) var(--voll,0%))}
#regler input::-moz-range-track{height:4px;border-radius:4px;background:linear-gradient(90deg,var(--akz) var(--voll,0%),rgba(255,255,255,.18) var(--voll,0%))}
#regler input::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px;margin-top:-10px;border-radius:50%;background:#f5f5f7;box-shadow:0 2px 8px rgba(0,0,0,.45)}
#regler input::-moz-range-thumb{width:24px;height:24px;border:0;border-radius:50%;background:#f5f5f7;box-shadow:0 2px 8px rgba(0,0,0,.45)}
#regler input:focus-visible{outline:2px solid var(--akz);outline-offset:3px;border-radius:8px}
#regler small{color:var(--matt);font-size:13px;font-variant-numeric:tabular-nums}
#regler button{display:grid;place-items:center;width:34px;height:34px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.1);color:var(--ink);cursor:pointer}#regler button svg{width:15px;height:15px}#regler .o{grid-column:1}#regler:not(:has(button)) small:first-of-type{grid-column:1/3}
@media(max-width:999px){#regler small{display:none}#regler input{grid-column:2/-1}#regler b{font-size:15px}}
/* Handy hochkant: Das Bild ist die Hauptsache, die Tafel beginnt darunter und lässt sich schieben. Quer bleibt der Schieber zwischen den Spalten. */
@media(max-width:559px),(max-width:999px) and (min-height:561px){body[data-h][data-wk=tafel] #app{--sk:clamp(190px,calc(43*var(--vh)),440px)}}
@media(min-width:560px) and (max-width:999px) and (max-height:560px){body[data-ls] #regler{width:calc(100vw - 2*var(--sb) - 60px)}body[data-ls][data-wk=tafel] :is(#hwert,#hzeile){max-width:calc(100vw - 2*var(--sb) - 48px);overflow:hidden;text-overflow:ellipsis}}
`}));
 function reglerWeg(){if(!reg)return;clearInterval(reg.uhr);reg.e.remove();reg=null}
 /* an(wert) wird beim Ziehen höchstens zehnmal je Sekunde gerufen. spielt: Sekunden für einen Durchlauf von selbst */
 function regler({name,von=0,bis=100,wert=von,schritt=1,text=v=>String(v),an,spielt=0,fuer}){reglerWeg();const b=el('b',{'aria-live':'polite'}),e=el('div',{id:'regler'}),i=el('input',{type:'range',min:von,max:bis,step:schritt,value:wert,'aria-label':name}),R=reg={e,fuer:fuer||HOLO.jetzt?.daten,von,wert,uhr:0,mal:1,spielt};let vor=0,spaet=0;
  const zeig=()=>{b.textContent=text(R.wert);i.setAttribute('aria-valuetext',b.textContent);i.style.setProperty('--voll',(bis>von?(R.wert-von)/(bis-von)*100:0)+'%')},sag=()=>{clearTimeout(spaet);const n=Date.now();if(n-vor<100){spaet=setTimeout(sag,100-(n-vor));return}vor=n;HOLO.aktiv=n;if(reg===R)an?.(R.wert)};
  R.setze=v=>{R.wert=klemm(+v,Math.min(von,bis),Math.max(von,bis));i.value=R.wert;zeig();sag()};i.addEventListener('input',()=>{halt();R.wert=+i.value;zeig();sag()});
  const bildT=(z,n)=>{if(!taste)return;taste.replaceChildren(icon(z));taste.setAttribute('aria-label',n)},taste=spielt?el('button',{type:'button','aria-label':'Abspielen'},icon('spiel')):null,halt=()=>{clearInterval(R.uhr);R.uhr=0;bildT('spiel','Abspielen')};R.halt=halt;R.spiel=()=>{if(R.uhr||!spielt)return;if(R.wert>=bis)R.setze(von);bildT('halt2','Anhalten');let z=R.wert;R.uhr=setInterval(()=>{z+=(bis-von)/spielt/10*R.mal;if(z>=bis){R.setze(bis);return halt()}R.setze(Math.round((z-von)/schritt)*schritt+von)},100)};taste?.addEventListener('click',()=>R.uhr?halt():R.spiel());
  e.append(b,...(taste?[taste]:[]),el('small',{text:text(von)}),i,el('small',{text:text(bis)}));$('app').append(e);zeig();stelle();return R}
 function stelle(){if(!reg)return;const K=KERN,j=HOLO.jetzt;if(!j||j.daten!==reg.fuer)return reglerWeg();/* zwischen den Spalten bleiben */if(reg.bei!==innerWidth){reg.bei=innerWidth;const l=[...document.querySelectorAll('.spalte')].map(e=>e.getBoundingClientRect()).filter(r=>r.width&&r.top<K.y).map(r=>r.left>K.x?r.left-K.x:K.x-r.right);reg.e.style.maxWidth=l.length?Math.max(120,Math.min(...l)*2-16)+'px':''}const w=reg.e.offsetWidth,h=reg.e.offsetHeight,unten=$('buehne').offsetTop+$('buehne').offsetHeight-h-4;reg.e.style.transform=`translate(${Math.round(K.x-w/2)}px,${Math.round(Math.min(unten,K.y+K.r*(innerWidth<1000?1.04:1.22)))}px)`;reg.e.style.left=reg.e.style.top='0'}

 /* ---- Tafel rechts oben ---- */
 document.head.append(el('style',{text:`
.ta-text{margin:4px 0 0;line-height:1.42}.ta-karte dl{margin-top:8px}.ta-leg{list-style:none;margin:9px 0 0;padding:0;display:grid;gap:6px}.ta-leg li{display:flex;align-items:center;gap:9px;font-size:14px}.ta-leg i{flex:none;width:11px;height:11px;border-radius:50%}
.ta-tab{width:100%;margin-top:9px;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}.ta-tab th,.ta-tab td{padding:6px 8px 6px 0;text-align:left;vertical-align:top;border-top:1px solid rgba(255,255,255,.08)}.ta-tab tr:first-child>*{border-top:0;color:var(--matt);font-weight:600}.ta-tab td+td,.ta-tab th+th{text-align:right;padding-right:0;padding-left:8px}.ta-tab.wort td,.ta-tab.wort th{text-align:left}
.ta-fo{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:12px;align-items:end;margin:9px 0 10px}.ta-fo figure{margin:0}.ta-fo img{display:block;width:100%;max-height:min(190px,calc(22*var(--vh)));object-fit:cover;border-radius:12px}.ta-fo img.ganz{width:auto;max-width:100%;max-height:min(150px,calc(17*var(--vh)));margin:0 auto;object-fit:contain;border-radius:8px}.ta-fo figcaption{margin-top:6px;font-weight:600}
.ta-kn{display:flex;flex-wrap:wrap;gap:8px;margin-top:11px}.ta-kn button{min-height:34px;padding:0 14px;border:0;border-radius:17px;background:rgba(255,255,255,.1);color:var(--ink);font:600 14px/1.1 inherit;font-family:inherit;cursor:pointer}
`}));
 let tafelFuer=null;
 function tafel({titel='',zeichen,text,bilder,zeilen,punkte,legende,tabelle,quellen,stand,knoepfe}={}){const da=l=>Array.isArray(l)&&l.length,Q=(quellen||[]).filter(q=>/^https:\/\//.test(q?.url||'')).slice(0,3),k=wkKarte(titel,zeichen,
   text?el('p',{class:'ta-text',text}):null,da(bilder)?el('div',{class:'ta-fo'},...bilder.slice(0,5).map(b=>el('figure',{},el('img',{src:/^(?:blob:|data:image\/)/.test(b.src)?b.src:'',alt:b.name,...(b.ganz?{class:'ganz'}:{})}),el('figcaption',{text:b.name})))):null,da(zeilen)?el('dl',{},...zeilen.filter(z=>z[1]!=null&&z[1]!=='').flatMap(([n,v])=>[el('dt',{text:n}),el('dd',{text:String(v)})])):null,
   da(punkte)?el('ul',{class:'wk-liste'},...punkte.slice(0,8).map(p=>el('li',{},el('span',{text:p})))):null,
   da(legende)?el('ul',{class:'ta-leg'},...legende.slice(0,10).map(l=>el('li',{},el('i',{style:`background:${/^#[\da-f]{3,8}$|^rgb\([\d ,.]+\)$/i.test(l.farbe)?l.farbe:'#72d0ff'}`}),el('span',{text:l.text})))):null,
   da(tabelle)?el('table',{class:'ta-tab'+(tabelle.wort?' wort':'')},...tabelle.slice(0,12).map((r,i)=>el('tr',{},...r.map(z=>el(i?'td':'th',{text:z==null?'nicht verfügbar':String(z)}))))):null,
   da(knoepfe)?el('div',{class:'ta-kn'},...knoepfe.slice(0,5).map(b=>{const t=el('button',{type:'button',text:b.text});t.addEventListener('click',()=>b.tu());return t})):null,
   stand||Q.length?el('p',{class:'wk-klein wk-quelle'},stand?el('span',{text:'Stand '+stand}):null,...Q.map(q=>{let d='';try{d=new URL(q.url).hostname.replace(/^www\./,'')}catch{}return el('a',{href:q.url,target:'_blank',rel:'noopener',text:q.titel||d})})):null);
  k.classList.add('ta-karte');const ok=seitenZeig('tafel',k);tafelFuer=ok&&(HOLO.jetzt?.form==='szene'||HOLO.jetzt?.daten?.ebenen?.welt||reg&&reg.fuer===HOLO.jetzt?.daten)?HOLO.jetzt.daten:null;return ok}
 const n0=KERN.nachForm;KERN.nachForm=dt=>{n0(dt);stelle()};
 return{zeige,anders,steht,regler,reglerWeg,tafel,get jetzt(){return HOLO.jetzt?.form==='szene'?HOLO.jetzt.daten:null},get schieber(){return reg},haelt:()=>!!tafelFuer&&HOLO.jetzt?.daten===tafelFuer}})();
const zeigSzene=d=>SZENE.zeige(d),tafel=o=>SZENE.tafel(o),regler=o=>SZENE.regler(o);
