/* Kontrollraum: ein Blick auf alles, was läuft. Jeder Wert und jede Arbeit ist eine Lichtkugel des einen Schwarms; wie voll sie leuchtet, ist der gemessene Stand. Was Hilfe braucht, ist warm gefärbt, größer und pulsiert.
   Gezeigt wird nur Gemessenes: Rechner (Leistungs- und Rechnerdienst), Arbeit (LEITSTAND.lage), Server (Nexthosting, nur wo die Verbindung reicht). Was er nicht sehen kann, sagt er.
   KONTROLLE.zeig() alles · KONTROLLE.doktor() nur der Rechner mit der Ursache · KONTROLLE.sammle() → {G:[{name,items:[{id,name,wert,text,voll,not}]}],fehlt:[Sätze]}   not: 0 ruhig, 1 achtgeben, 2 Problem */
const KONTROLLE=(()=>{
 const GB=2**30,FARBE=[[.3,.62,1],[1,.7,.26],[1,.36,.34]],LAUF1=[.36,.9,.8],STILL=[.46,.58,.8],kuerze=(t,n)=>(t=String(t??'').replace(/\s+/g,' ').trim()).length>n?t.slice(0,n-1).trimEnd()+'…':t,pz=x=>`${Math.round(x*100)} %`,mass=b=>SPIELE.mass(b),L1=()=>kannHuelle('leistung.stand');

 /* ---- Rechner ---- */
 async function rechner(genau=true){const o=[];if(navigator.onLine===false)o.push({id:'netz',name:'Internet',wert:'getrennt',text:'Es gibt gerade keine Verbindung.',not:2});if(!L1()&&!kannHuelle('rechner.stand'))return o;
  const[s,r,p]=await Promise.all([L1()?huelle.tu('leistung.stand').catch(()=>null):null,kannHuelle('rechner.stand')?huelle.tu('rechner.stand').catch(()=>null):null,genau&&L1()?huelle.tu('leistung.programme').catch(()=>null):null]),ram=s?.ram||(r?.ram?{frei:r.ram.ganz-r.ram.voll,ganz:r.ram.ganz}:null);
  const cpu=r?.cpu??p?.last,heiss=p?[...p.programme,...(p.dahinter||[])].filter(x=>x.cpu>=20).sort((a,b)=>b.cpu-a.cpu)[0]:null;
  if(cpu!=null)o.push({id:'cpu',name:'Prozessor',wert:`${Math.round(cpu)} %`,voll:cpu/100,text:heiss?`${Math.round(cpu)} % ausgelastet, davon ${kuerze(heiss.name,24)} ${Math.round(heiss.cpu)} %`:`${Math.round(cpu)} % ausgelastet`,not:cpu>=85?1:0});
  if(ram?.ganz){const v=1-ram.frei/ram.ganz,knapp=s?.druck!=null?s.druck>1:ram.frei/ram.ganz<.22;o.push({id:'ram',name:'Arbeitsspeicher',wert:pz(v),voll:v,text:`${mass(ram.frei)} von ${mass(ram.ganz)} frei${s?.ausgelagert>GB?`, ${mass(s.ausgelagert)} ausgelagert`:''}`,not:knapp?s?.druck>2||ram.frei/ram.ganz<.08?2:1:0})}
  for(const d of((s?.laufwerke?.length?s:r)?.laufwerke||[]).filter(d=>d.ganz).slice(0,4)){const v=1-d.frei/d.ganz;o.push({id:'lw-'+d.name,name:kuerze(d.titel||d.name,18),wert:d.frei<15*GB?`${mass(d.frei)} frei`:pz(v),voll:v,text:`${mass(d.frei)} von ${mass(d.ganz)} frei`,not:d.frei<5*GB?2:d.frei<15*GB||d.frei/d.ganz<.06?1:0})}
  if(r?.gpu?.prozent!=null)o.push({id:'gpu',name:'Grafik',wert:`${Math.round(r.gpu.prozent)} %`,voll:r.gpu.prozent/100,text:`${Math.round(r.gpu.prozent)} % ausgelastet`,not:0});
  if(s?.waerme!=null)o.push({id:'waerme',name:'Wärme',wert:['kühl','warm','heiß','sehr heiß'][s.waerme]||'',voll:[.25,.5,.8,1][s.waerme],text:s.waerme>1?'heiß, er drosselt sich selbst':s.waerme?'warm, aber im Rahmen':'kühl',not:s.waerme>2?2:s.waerme>1?1:0});
  if(r?.akku?.prozent!=null)o.push({id:'akku',name:'Akku',wert:`${Math.round(r.akku.prozent)} %`,voll:r.akku.prozent/100,text:`${Math.round(r.akku.prozent)} %${r.akku.laedt?', lädt':''}`,not:!r.akku.laedt&&r.akku.prozent<15?1:0});
  if(s?.sparsam)o.push({id:'spar',name:'Sparmodus',wert:'an',text:'an, das drosselt den Rechner',not:1});
  if(s?.an)o.push({id:'spiel',name:'Spielmodus',wert:'an',text:'an',lauf:1});
  return o}

 /* ---- Arbeit ---- */
 function arbeit(){const S=LEITSTAND.lage(),o=[],f=(v,i,x)=>({id:v.kopf+i+v.text,name:v.kopf,wert:'',text:kuerze(`${v.text}${v.stand?', '+v.stand:''}`,110),not:0,...x});
  /* die Frage selbst zählt nicht als Arbeit */S.an.filter(v=>v.kopf!=='Antwort'&&!(v.kopf==='Hologramm'&&/^(?:kontroll|leitwarte)/i.test(v.text))).forEach((v,i)=>o.push(f(v,i,{lauf:1})));S.warte.forEach((v,i)=>o.push(f(v,'w'+i,/auf (?:dich|deine)/.test(v.stand)?{not:1}:{still:1})));S.still.slice(0,12).forEach((v,i)=>o.push(f(v,'s'+i,{still:1})));
  for(const v of BUCH.unklar().slice(-4))o.push({id:'u'+v.id,name:'Offen geblieben',wert:'',text:kuerze(`„${v.was}“, Ausgang unbekannt`,110),not:2});return o}

 /* ---- Server ---- */
 let SV={z:0,o:[],fehlt:''};
 async function server(frisch){if(!frisch&&Date.now()-SV.z<6e4)return SV;if(CLAUDEKONTO.da)await CLAUDEKONTO.fertig();if(!dienstGeht(NX))return SV={z:Date.now(),o:[],fehlt:CLAUDEKONTO.da?`Nexthosting ist im Claude-Konto noch nicht verbunden. ${ds('Sagen Sie','Sag')} „Verbinde Nexthosting“.`:huelle?`${ds('Ihre','Deine')} Server sehe ich nur im Browser, dort reicht ${ds('Ihr','dein')} Claude-Konto hin.`:`${ds('Ihre','Deine')} Server sind hier nicht verbunden.`};
  try{const l=((await dienst(NX,'list_services'))?.services||[]).filter(s=>/^(?:gameserver|vps)$/.test(s.kind)).slice(0,6);
   const o=await Promise.all(l.map(async s=>{const b={id:'sv'+s.id,name:kuerze(s.name,22)};if(s.status&&s.status!=='active')return{...b,wert:'nicht aktiv',text:'Der Dienst ist nicht aktiv.',not:2};
    try{if(s.kind==='vps'){const r=await dienst(NX,'get_vps_metrics',{id:s.id,range:'24h'}),c=r?.summary?.cpu_percent?.last,m=r?.summary?.memory_used_bytes?.last,g=r?.memory_total_bytes,v=m&&g?m/g:null;return c==null&&v==null?{...b,wert:'',text:'liefert gerade keine Messwerte',still:1}:{...b,wert:c!=null?`${Math.round(c)} %`:'',voll:v??c/100,text:[c!=null?`Prozessor ${Math.round(c)} %`:'',v!=null?`Speicher ${pz(v)}`:''].filter(Boolean).join(', '),not:c>=90||v>=.93?1:0,lauf:1}}
     const r=await dienst(NX,'get_gameserver_live_status',{id:s.id}),an=r?.state==='running',v=r?.memory?.percent,w=r?.warnings?.length||0;return{...b,wert:LAUF[r?.state]||'',voll:an&&v!=null?v/100:undefined,text:`${LAUF[r?.state]||'Stand unbekannt'}${an&&r.game?.answers?`, ${r.game.players} von ${r.game.max_players} online`:''}${v!=null&&an?`, Speicher ${Math.round(v)} %`:''}${w?`, ${zaehl(w,'Warnung','Warnungen')}`:''}`,not:w||an&&v>=93?1:0,...(an?{lauf:1}:{still:1})}}
    catch{return{...b,wert:'',text:'antwortet mir gerade nicht',still:1}}}));SV={z:Date.now(),o,fehlt:''}}
  catch(e){SV={z:Date.now(),o:[],fehlt:/not_connected/.test(e?.code||'')?`${ds('Ihre','Deine')} Server sind nicht verbunden.`:`Server: ${e?.message||'keine Antwort'}`}}return SV}

 async function sammle(nur,frisch,genau){const[r,s]=await Promise.all([rechner(genau),nur==='rechner'?{o:[],fehlt:''}:server(frisch)]),G=[];if(r.length)G.push({name:RECHNER||'Rechner',items:r});if(nur!=='rechner'){const a=arbeit();if(a.length)G.push({name:'Arbeit',items:a});if(s.o.length)G.push({name:'Server',items:s.o})}
  return{G,fehlt:[s.fehlt,!L1()&&!kannHuelle('rechner.stand')?`Werte ${ds('Ihres','deines')} Rechners misst nur die App.`:''].filter(Boolean)}}

 /* ---- Hologramm ---- */
 const farbe=x=>x.not?FARBE[x.not]:x.lauf?LAUF1:x.still?STILL:FARBE[0],kenn=D=>JSON.stringify(D.G.map(g=>[g.name,g.items.map(x=>x.id)])),rang=x=>x.not*4+(x.lauf?2:x.still?0:1);
 function lege(D){const hoch=innerHeight>innerWidth,k=D.G.length,L=[];D.G.forEach((g,gi)=>{g.hoch=0;const m=g.items.length,einzig=k===1,R=einzig?.62:hoch?.27:k===2?.42:.34,cx=einzig||hoch?0:k===2?(gi?.78:-.78):(gi-1)*1.12,cy=einzig?.04:hoch?(k===2?(gi?-.5:.56):[.72,.02,-.66][gi]):.1,s=Math.min(einzig?.6:.42,m<2?9:m<7?2*R*Math.sin(Math.PI/m):R/(.6*Math.sqrt(m)));
   g.p=[cx,cy];g.r=m<2?s*.4:m<7?s/2/Math.sin(Math.PI/m)+s*.4:s*.6*Math.sqrt(m)+s*.3;if(s>8)g.r=.24;
   /* was Hilfe braucht, kommt zuerst und steht oben */[...g.items].sort((a,b)=>rang(b)-rang(a)).forEach((x,i)=>{const w=Math.PI/2-(m<7?i/m*2*Math.PI:i*2.399963),q=m<2?0:m<7?s/2/Math.sin(Math.PI/m):s*.6*Math.sqrt(i+.5);L.push({x,g,p:[cx+Math.cos(w)*q,cy+Math.sin(w)*q,0],r:Math.min(m<2?.24:s*.33,einzig?.2:.15)*(x.still?.7:1),f:farbe(x),v:x.voll??1,n:x.not,/* der oberste trägt seinen Namen über sich, sonst läge er auf den Nachbarn */oben:!i&&m>1});if(!i&&m>1&&x.not)g.hoch=.14})});return L}
 let uhr1=0;
 function szene(D,name,o={}){const d={name,stand:{},L:lege(D),D,k:kenn(D),t0:0,hz:20,neig:.1,pendel:.14,bleibt:()=>false,
   bau(N){const L=d.L,S=L.reduce((a,x)=>a+x.r**2,0)||1;let s=0;const von=d.von=new Int32Array(L.length+1);L.forEach((x,i)=>{s+=x.r**2;von[i+1]=i===L.length-1?N:Math.round(s/S*N)});const G={orte:new Float32Array(N*3),farben:new Float32Array(N*3),normalen:new Float32Array(N*3),hell:new Float32Array(N)};
    L.forEach((x,i)=>{const m=von[i+1]-von[i];for(let k=von[i],j=k*3;k<von[i+1];k++,j+=3){const y=1-2*((k-von[i]+.5)*.7548776662%1),q=Math.sqrt(1-y*y),w=(k-von[i])*.5698402909%1*2*Math.PI;G.normalen[j]=q*Math.cos(w);G.normalen[j+1]=y;G.normalen[j+2]=q*Math.sin(w)}x.k=Math.min(1,(x.r**2/.01/(m/700))**.35);mal(G,i,0)});return G},
   lebt(t,dt,G){let neu=false;d.t0+=dt;for(let i=0;i<d.L.length;i++){const x=d.L[i],z=x.x.voll??1;if(Math.abs(z-x.v)>.004){x.v+=(z-x.v)*Math.min(1,dt*3);neu=true;mal(G,i,d.t0)}else if(x.n){neu=true;mal(G,i,d.t0)}}return neu},
   schilder(){const e=innerWidth<1000,/* schmal und mehrere Haufen: nur, was Hilfe braucht, der Rest steht in der Karte */alle=e?D.G.length===1&&d.L.length<=6:d.L.length<=14,o1=D.G.length>1?D.G.map(g=>({text:g.name,p:[g.p[0],g.p[1]+g.r+.13+(g.hoch||0),0],mitte:true})):[];return[...o1,...d.L.filter(x=>x.n||alle&&!x.x.still).map(x=>({text:`${x.x.name}${x.x.wert?' '+x.x.wert:''}`,p:[x.p[0],x.oben&&x.n?x.p[1]+x.r*1.18+.1:x.p[1]-x.r*(x.n?1.2:1)-.06,0],mitte:true,zart:!x.n,klein:D.G.length>1&&!x.n}))]},
   tafel(){const A=D.G.flatMap(g=>g.items).sort((a,b)=>rang(b)-rang(a));return{titel:name,zeichen:'system',text:o.text?.(),zeilen:A.slice(0,9).map(x=>[x.name,x.text||x.wert]),punkte:[...(A.length>9?[`Dazu ${zaehl(A.length-9,'weiterer Eintrag','weitere Einträge')}.`]:[]),...D.fehlt],stand:uhrS(new Date()),knoepfe:o.knoepfe?.()||null}}};
  /* Die Kugel leuchtet bis zum gemessenen Stand, darüber ist sie dunkel. Probleme atmen. */
  function mal(G,i,t){const x=d.L[i],puls=x.n&&!ruhig?Math.sin(t*(x.n>1?6.6:4.6)):0,r=x.r*(x.n?1.18:1)*(1+.07*puls),h=(x.x.still?.5:1)*(x.n?1.12+.42*puls:1)*x.k,y0=x.v*2-1,[a,b,c]=x.f,[X,Y,Z]=x.p;for(let k=d.von[i],j=k*3;k<d.von[i+1];k++,j+=3){const y=G.normalen[j+1],an=x.x.voll==null||y<=y0;G.orte[j]=X+G.normalen[j]*r;G.orte[j+1]=Y+y*r;G.orte[j+2]=Z+G.normalen[j+2]*r;const w=an&&x.x.voll!=null&&y>y0-.12?1.35:1;G.farben[j]=an?a:a*.6+.1;G.farben[j+1]=an?b:b*.6+.1;G.farben[j+2]=an?c:c*.6+.12;G.hell[k]=h*(an?w:.2)}}
  return d}
 /* solange es dasteht, laufen die Werte mit; der Server wird höchstens jede Minute gefragt */
 function halte(d,nur,name,o){clearInterval(uhr1);let l=0,seit=Date.now();uhr1=setInterval(async()=>{if(!SZENE.steht(d)){if(Date.now()-seit>3e3)clearInterval(uhr1);return}if(document.hidden||l)return;l=1;try{const D=await sammle(nur,false,true);if(!SZENE.steht(d))return;HOLO.aktiv=Date.now();if(kenn(D)!==d.k){if(Date.now()-seit<7e3)return;clearInterval(uhr1);const n=szene(D,name,o);if(zeigSzene(n))halte(n,nur,name,o);return}
    const W=new Map(D.G.flatMap(g=>g.items).map(x=>[x.id,x]));for(const x of d.L){const n=W.get(x.x.id);if(!n)continue;x.x=n;x.n=n.not;x.f=farbe(n)}for(const g of d.D.G)g.items=g.items.map(x=>W.get(x.id)||x);d.D.fehlt=D.fehlt;if(ruhig){for(const x of d.L)x.v=x.x.voll??1;SZENE.anders(d)}else{d.schilder().forEach((s,i)=>{const m=HOLO.marken[i];if(m&&HOLO.marken.length&&m.text!==s.text){m.text=m.e.textContent=s.text;m.w=m.e.offsetWidth}});tafel(d.tafel())}}catch{}finally{l=0}},4e3)}
 function stelle(D,nur,name,o){if(BEREICH.da())BEREICH.zu();const d=szene(D,name,o);if(zeigSzene(d))halte(d,nur,name,o);else tafel(d.tafel());return d}

 /* ---- Antworten ---- */
 const satzP=l=>l.map(x=>`${x.name}: ${String(x.text||x.wert).replace(/\.$/,'')}`).join('. ')+'.';
 async function zeig(){const D=await sammle('',true,true),A=D.G.flatMap(g=>g.items),P=A.filter(x=>x.not).sort((a,b)=>b.not-a.not),n=A.filter(x=>x.lauf&&!x.id.startsWith('sv')&&x.id!=='spiel').length;if(!A.length)return`Von hier aus sehe ich gerade nichts, was läuft. ${D.fehlt.join(' ')}`.trim();
  stelle(D,'','Kontrollraum',{});const was=n?`${n===1?'Eine Arbeit läuft':`${gross(zahlW(n))} Arbeiten laufen`} gerade.`:'';return P.length?`${P.length===1?'Eins braucht':`${gross(zahlW(P.length))} Dinge brauchen`} Aufmerksamkeit. ${satzP(P.slice(0,2))}${was?' '+was:''}`:`Alles ruhig.${was?' '+was:''}`}
 const zahlW=n=>DAUER.wort(n);
 let doktorZ=0;
 async function doktor(){if(!L1())return NURAPP2('Nachsehen, was bremst,');const text=await SPIELE.bremst(false,true),D=await sammle('rechner',false,true),F=SPIELE.befund;doktorZ=Date.now();
  stelle(D,'rechner',RECHNER||'Rechner',{text:()=>F.length?F[0].text:'Nichts Auffälliges gemessen.',knoepfe:()=>F.some(f=>f.g?.length||/^(?:platz|reste)$/.test(f.art))?[{text:'Schneller machen',tu:()=>frage2('Mach ihn schneller',()=>SPIELE.bremst(true,true))}]:null});return text}

 /* ---- Sätze ---- */
 const FU='(?:(?:und|leo|sag mal|bitte|mal|jetzt|eigentlich|denn)[,\\s]+)*',GER='(?:(?:mein|der|dieser|dein|unser)\\s+(?:pc|computer|rechner|laptop|notebook|mac(?:book)?|windows)|(er|es|das ding|die kiste|alles|hier alles|das alles|das system))',WIEDER='(?:\\s+(?:bitte|mal|jetzt|wieder|gerade|denn|eigentlich|heute|hier|bloß|nur|auf einmal|plötzlich|immer|ständig|dauernd|die ganze zeit|in letzter zeit|so|alles))*',LAHM='(?:langsam|lahm|träge|zäh|lahmarschig|schwerfällig)',
  /* „er“ ist nur dann der Rechner, wenn gerade von nichts anderem die Rede ist */
  meint=m=>{if(!m||/kiste|ding|alles|system/.test(m))return true;if(HOLO.jetzt&&HOLO.jetzt.form!=='szene')return false;const z=chat.zeilen().at(-1);return!z||Date.now()-z.t>18e4||/(?<!\p{L})(?:pc|computer|rechner|laptop|mac|programme?|speicher|langsam|schneller)(?!\p{L})/iu.test(z.i+' '+z.e)};
 /* vor „Was bremst“ aus dem Bereich Spiele: Hier zeigt es das Hologramm */REGELN.unshift(
  [new RegExp(`^${FU}(?:warum|wieso|weshalb)\\s+(?:ist|läuft|geht|wird|reagiert)\\s+${GER}${WIEDER}\\s+${LAHM}$|^${FU}(?:warum|wieso|weshalb)\\s+(?:ruckelt|hängt|laggt|stockt|hakt|spinnt|braucht)\\s+${GER}${WIEDER}(?:\\s+so lange)?$`,'iu'),(m,t)=>L1()&&meint((m[1]||m[2]||'').toLowerCase())?doktor():undefined],
  [new RegExp(`^${FU}(?:mein|der|dieser)\\s+(?:pc|computer|rechner|laptop|notebook|mac(?:book)?)\\s+(?:ist|läuft|wird|ruckelt|hängt|laggt)${WIEDER}(?:\\s+${LAHM})?$`,'iu'),(m,t)=>L1()&&/langsam|lahm|träge|zäh|schwerfällig|ruckelt|hängt|laggt/i.test(t)?doktor():undefined]);
 zuerst(/^(?:(?:dann|bitte|ja|ok(?:ay)?|gut)[,\s]+)*(?:mache?\s+(?:ihn|es|das|alles)\s+(?:(?:bitte|wieder|mal)\s+)*(?:schneller|flotter|flüssiger|schnell)|(?:behebe?|repariere?|löse?)\s+(?:das|es)|tu (?:was|etwas) dagegen)$/iu,()=>doktorZ&&Date.now()-doktorZ<18e4?SPIELE.bremst(true,true):undefined);
 zuerst(/^(?:(?:bitte|leo|zeige?|öffne|starte?|mach|geh)\s+(?:(?:mir|mal|bitte|in|auf|zum?)\s+)*)*(?:(?:den|der|einen|meinen)\s+)?(?:kontrollraum|kontrollzentrum|leitwarte)(?:\s+(?:auf|an|bitte|öffnen|zeigen))*$|^(?:läuft|funktioniert)\s+(?:(?:gerade|bei mir|hier|denn)\s+)*alles(?:\s+(?:rund|normal|richtig|sauber|gut|noch|gerade))*$|^(?:gibt es|haben wir|siehst du)\s+(?:(?:gerade|irgendwo|irgendwelche|hier|aktuell)\s+)*probleme(?:\s+(?:gerade|irgendwo|auf dem rechner|am rechner))?$|^(?:zeige?|gib)\s+(?:mir\s+)?(?:einen\s+|den\s+)?(?:überblick|blick)\s+(?:über|auf)\s+alles(?:\s+(?:laufende|was läuft))?$/iu,()=>zeig());
 koennen({name:'kontrollraum',sagt:'Ein Blick auf alles Laufende als Hologramm: Werte des Rechners, eigene Arbeiten und Beobachtungen, Server. Probleme pulsieren. Nur gemessene Werte. rechner: nur der Rechner, mit der Ursache, wenn er langsam ist.',felder:{was:{type:'string',enum:['alles','rechner']}},tu:i=>i.was==='rechner'?doktor():zeig()});
 SAGEN.splice(-1,0,['Kontrollraum',['Zeig mir den Kontrollraum','Läuft alles?','Gibt es Probleme?',`Warum ist mein ${RECHNER||'Rechner'} so langsam?`]]);
 return{zeig,doktor,sammle,get jetzt(){const d=SZENE.jetzt;return d?.D?d:null}}})();
Object.assign(HOLO.hilf,{KONTROLLE});
