/* Probelauf: L.E.O. spielt eine Änderung erst als Hologramm vor, sagt sie in einem Satz und fragt. Erst nach dem Ja geschieht sie wirklich, danach sieht er nach und zeigt, was tatsächlich angekommen ist.
   Jedes Ding (Datei, Programm, Termin, Schritt) ist ein Lichtpunkt des einen Schwarms, jeder Ort ein Haufen. Matt heißt vorgespielt, hell heißt nachgesehen. „Rückgängig“ geht denselben Weg zurück.
   PROBE.frag({name,satz,frage,nein,dinge:[{name,neu,von,nach,g,rang}],merkmal,neu:async()=>dasselbe noch einmal|null,tun:async melde=>({text,dort:[ja|nein|null je Ding],stand,zeilen}),zurueck:async()=>({text,dort}),nachsehen:async()=>({dort,stand}),hinweis,fach,art,still})
     → die Frage als Text. von===nach: bleibt liegen. dort fehlt oder null: ausgeführt, aber nicht bestätigt; dann bleibt der Punkt matt.
     neu rechnet den Plan beim Ja noch einmal. Weicht sein merkmal ab, gilt das Ja nicht mehr und die Frage kommt neu. melde(i,ja) lässt Ding i in dem Augenblick wandern, in dem es wirklich geschieht.
   PROBE.steht() → läuft oder steht gerade eine Probe */
const PROBE=(()=>{
 const WEISS=[.7,.83,1],TON=[[.3,.62,1],[.36,.86,.74],[.98,.74,.4],[.74,.56,1],[1,.52,.56],[.46,.84,1],[.68,.88,.46],[1,.62,.84],[.56,.66,1],[.88,.84,.56],[.5,.94,.88]],DICHT=.593,DAUER1=1,NAMEN=8,STUFE=n=>Math.min(.24,1.3/Math.max(1,n)),cb=Math.cbrt,
  weich=x=>x*x*(3-2*x),rein=t=>String(t??'').replace(/\s+/g,' ').trim(),kuerze=(t,n)=>(t=rein(t)).length>n?t.slice(0,n-1).trimEnd()+'…':t,eng=()=>innerWidth<1000;

 /* m Plätze in einem runden Haufen, Abstand etwa 1, von innen nach außen */
 const MERK=new Map(),plaetze=m=>{if(MERK.has(m))return MERK.get(m);const P=[];if(m<2)P.push([0,0,0]);else if(m<7){const r=.5/Math.sin(Math.PI/m);for(let i=0;i<m;i++){const w=Math.PI/2+i/m*2*Math.PI;P.push([r*Math.cos(w),r*Math.sin(w),0])}}
  else{const R=DICHT*cb(m);for(let i=0;i<m;i++){const r=R*cb((i+.5)/m),y=1-2*(i*.7548776662%1),q=Math.sqrt(1-y*y),w=i*.5698402909%1*2*Math.PI;P.push([r*q*Math.cos(w),r*y,r*q*Math.sin(w)])}
   /* auseinanderrücken, wo zwei sich berühren */if(m<260)for(let k=0;k<16;k++)for(let i=0;i<m;i++){const a=P[i];for(let j=i+1;j<m;j++){const b=P[j],x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],l=Math.hypot(x,y,z)||.01;if(l<1){const s=(1-l)/l*.5;a[0]-=x*s;a[1]-=y*s;a[2]-=z*s;b[0]+=x*s;b[1]+=y*s;b[2]+=z*s}}a[0]*=.985;a[1]*=.985;a[2]*=.985}
   P.sort((a,b)=>Math.hypot(...a)-Math.hypot(...b))}
  if(MERK.size>40)MERK.clear();MERK.set(m,P);return P};

 /* Wo welcher Haufen steht: ein Ausgangsort in der Mitte, die Ziele ringsum; bei zweien nebeneinander */
 function ordne(D){const von=[...new Set(D.map(d=>d.von))],namen=[...von,...new Set(D.map(d=>d.nach).filter(n=>!von.includes(n)))],H=namen.map(name=>({name,vor:0,dann:0,x:0,y:0})),h=n=>H[namen.indexOf(n)];for(const d of D){h(d.von).vor++;h(d.nach).dann++}
  const mitte=von.length===1&&H.length>2,ring=mitte?H.slice(1):H,k=ring.length,benannt=D.length<=NAMEN,spalte=benannt&&H.length===2,hoch=innerHeight>innerWidth;
  ring.forEach((q,i)=>{if(k===1)return;if(spalte){/* rechts neben jedem Punkt steht sein Name */q.x=i?.42:-.98;return}if(k===2){const x=mitte?1.05:.62;if(hoch){q.y=i?-.56:.56}else q.x=(i?x:-x)*(hoch?.86:1);return}const w=Math.PI/2+(k%2?0:Math.PI/k)-i/k*2*Math.PI;q.x=Math.cos(w)*(hoch?.74:1.08);q.y=Math.sin(w)*(hoch?.86:.74)+.06});
  const rk=k<3?.36:Math.min(.27,(hoch?.8:.94)*Math.sin(Math.PI/k)*.62),M=Math.max(...ring.map(q=>Math.max(q.vor,q.dann)));let s=benannt?.2:.15;s=Math.min(s,rk/(DICHT*cb(M)),mitte?.32/(DICHT*cb(D.length)):1);
  const g=D.map(d=>d.g||0),gm=g.reduce((a,x)=>a+x,0)/D.length,L=D.map(d=>({d,a:0,z:0,h:1,hz:1,ab:0,r:Math.min(spalte?.085:benannt?.065:1,s*.4)*(gm?klemm(cb((d.g||0)/gm),.62,1.5):1),v:h(d.von),n:h(d.nach),still:d.von===d.nach,rang:d.rang??0,ton:d.von===d.nach?WEISS:TON[Math.max(0,namen.indexOf(d.nach)-von.length)%TON.length]}));
  /* wer bleibt, liegt innen; in der Spalte zählt die Reihenfolge */
  const reihe=(l,q,k0)=>{const P=spalte?l.map((_,i)=>[0,((l.length-1)/2-i)*1,0]):plaetze(l.length),f=spalte?STUFE(l.length):s;if(spalte)l.sort((a,b)=>a.rang-b.rang);l.forEach((o,i)=>{o[k0]=[q.x+P[i][0]*f,q.y+P[i][1]*f,P[i][2]*f]})};
  for(const q of H){const b=L.filter(o=>o.still&&o.v===q);reihe([...b,...L.filter(o=>!o.still&&o.v===q)],q,'p0');reihe([...b,...L.filter(o=>!o.still&&o.n===q)],q,'p1');q.um=n=>spalte?STUFE(n)*Math.max(0,n-1)/2+.06:s*(n<2?.4:n<7?.5/Math.sin(Math.PI/n)+.4:DICHT*cb(n)+.4);q.r=q.um(q.vor)}
  return{H,L,spalte,benannt}}

 function szene(o){
  const N0=KERN.seite?KERN.seite**2:KERN.N,alle=o.dinge.map((d,i)=>({...d,i})),platz=Math.max(60,Math.floor(N0/26)),je=Math.max(1,Math.ceil(alle.length/platz)),
   /* mehr Dinge als Platz: ein Punkt steht für mehrere, und das steht auch da */
   D=je>1?[...alle].sort((a,b)=>a.von.localeCompare(b.von)||a.nach.localeCompare(b.nach)).filter((_,i)=>i%je===0):alle,O=ordne(D),{H,L}=O,wahr=(q,k)=>alle.reduce((a,d)=>a+(d[k]===q.name?1:0),0);
  for(const q of H){q.wv=wahr(q,'von');q.wn=wahr(q,'nach');q.zahl=q.wv}
  const wo=(o,p)=>{const e=weich(klemm(o.a)),b=o.still?0:Math.sin(Math.PI*e),A=o.p0,Z=o.p1,x=Z[0]-A[0],y=Z[1]-A[1];p[0]=A[0]+x*e-y*b*.12;p[1]=A[1]+y*e+x*b*.12;p[2]=A[2]+(Z[2]-A[2])*e+b*.24;return p},P=[0,0,0];let von=null,off=null;
  const d={name:o.name,stand:{},o,L,H,phase:'frage',u:0,hz:20,neig:O.spalte?0:.12,pendel:O.spalte?.06:.16,start:0,laeuft:0,je,
   bau(N){const n=L.length;von=new Int32Array(n+1);const g=L.map(o=>o.r**2),S=g.reduce((a,x)=>a+x,0);let s=0;for(let i=0;i<n;i++){s+=g[i];von[i+1]=i===n-1?N:Math.round(s/S*N)}
    off=new Float32Array(N*3);const G={orte:new Float32Array(N*3),farben:new Float32Array(N*3),normalen:new Float32Array(N*3),hell:new Float32Array(N)};
    for(let i=0;i<n;i++){const r=L[i].r,m=von[i+1]-von[i];/* viele Punkte auf wenig Platz überstrahlen: gleiche Helligkeit bei fünf wie bei fünfhundert Dingen */L[i].k=Math.min(1,(r*r/.0036/(m/400))**.5);for(let k=von[i];k<von[i+1];k++){/* ein Lichtpunkt: innen dicht, nach außen weich */const y=1-2*((k-von[i]+.5)*.7548776662%1),q=Math.sqrt(1-y*y),w=(k-von[i])*.5698402909%1*2*Math.PI,j=k*3,h=r*((k-von[i]+.5)/m)**.7*1.12;off[j]=q*Math.cos(w)*h;off[j+1]=y*h;off[j+2]=q*Math.sin(w)*h}}
    schreib(G);return G},
   lebt(t,dt,G){d.u+=dt;let neu=false;for(const o of L){if(o.a!==o.z&&d.u>=o.ab){o.a=o.z>o.a?Math.min(o.z,o.a+dt/DAUER1):Math.max(o.z,o.a-dt/DAUER1);neu=true}const h=o.a===o.z?o.hz:.95,x=(h-o.h)*Math.min(1,dt*5);if(Math.abs(h-o.h)>.012){o.h+=x;neu=true}}
    for(const q of H){const z=q.um(q.da??q.vor);q.r+=(z-q.r)*Math.min(1,dt*4)}
    if(!neu){if(d.ruht!==d.phase){d.ruht=d.phase;zaehle()}return false}schreib(G);zaehle();return true},
   schilder(){const e=eng(),l=H.map(q=>({text:`${q.name} ${q.zahl}`,p:[q.x,O.spalte?q.y+q.r+.17:q.y-q.r-(e?.13:.085),0],mitte:true,zart:H.length>7||e}));
    if(O.benannt&&!e)for(const o of L){wo(o,P);l.push(O.spalte?{text:'  '+wieHeisst(o),p:[P[0]+gross1+.05+breite(wieHeisst(o))/2,P[1],P[2]],mitte:true,zart:true,klein:true}:{text:wieHeisst(o),p:[P[0],P[1]+o.r+.02,P[2]],seit:true,zart:true,klein:true})}return l},
   tafel(){const f=d.phase==='frage',m=d.erg||{};/* die Zahlen stehen schon an den Haufen */return{titel:o.name,zeichen:'liste',text:f?'Noch ist nichts geschehen, das ist nur die Vorschau.':d.phase==='laeuft'?'Läuft gerade.':m.stand||'',zeilen:f?o.zeilen:m.zeilen,punkte:f?[...(o.hinweis||[]),...(je>1?[`Ein Punkt steht für ${je}.`]:[])]:[],
     knoepfe:f?[{text:'Ja',tu:()=>antwort('Ja',q=>q.ja())},{text:'Nein',tu:()=>antwort('Nein',q=>typeof q.nein==='function'?q.nein():q.nein)}]:d.phase==='fertig'&&o.zurueck&&zuletzt?.probe===d?[{text:'Rückgängig',tu:()=>frage2('Rückgängig',()=>{const r=zuletzt?.probe===d&&zuletzt.rueck;if(!r)return'Das lässt sich nicht mehr zurücknehmen.';zuletzt=null;return r()})}]:null}},
   /* Die Vorschau bleibt stehen, bis die Frage beantwortet ist, und beim Zurücknehmen */
   bleibt:()=>!!d.laeuft||dialog?.probe===d||zuletzt?.probe===d&&(RUECK.test(ohneAnrede(zug?.ich||''))||HEIM.test(ohneAnrede(zug?.ich||'')))};
  const gross1=Math.max(0,...L.map(o=>o.r)),wieHeisst=o=>kuerze(o.a>.5&&o.d.neu||o.d.name||'',O.spalte?24:20),stift=document.createElement('canvas').getContext('2d'),breite=t=>{stift.font=`500 11.5px ${getComputedStyle(document.body).fontFamily||'sans-serif'}`;return stift.measureText(t).width/(KERN.r||200)};
  /* Die Knöpfe gelten nur für die Frage, zu der sie gehören */
  const antwort=(t,f)=>frage2(t,()=>{const q=dialog;if(q?.probe!==d)return'Diese Frage gilt nicht mehr.';dialog=null;return f(q)});
  function schreib(G){const{orte,farben,hell}=G;for(let i=0;i<L.length;i++){const o=L[i],b=von[i+1];wo(o,P);const e=klemm(o.a),k0=o.k,r=WEISS[0]+(o.ton[0]-WEISS[0])*e,g=WEISS[1]+(o.ton[1]-WEISS[1])*e,c=WEISS[2]+(o.ton[2]-WEISS[2])*e,x=P[0],y=P[1],z=P[2],h=o.h;for(let k=von[i],j=k*3;k<b;k++,j+=3){orte[j]=x+off[j];orte[j+1]=y+off[j+1];orte[j+2]=z+off[j+2];farben[j]=r;farben[j+1]=g;farben[j+2]=c;hell[k]=h*k0}}}
  /* Die Zahl am Haufen zählt mit, was wirklich schon dort liegt; am Ende steht die echte Zahl des Plans */
  function zaehle(){const da=new Map(H.map(q=>[q,0]));for(const o of L){const q=o.a>.5?o.n:o.v;da.set(q,da.get(q)+1)}for(const q of H){const n=q.da=da.get(q),v=q.vor,e=q.dann;q.zahl=je<2?n:n===e&&L.every(o=>o.a>.5||o.still)?q.wn:n===v&&L.every(o=>o.a<=.5||o.still)?q.wv:Math.round(n*alle.length/L.length)}if(SZENE.steht(d)&&HOLO.marken.length)d.schilder().forEach((s,i)=>{const m=HOLO.marken[i];if(m&&m.text!==s.text){m.text=m.e.textContent=s.text;m.w=m.e.offsetWidth}})}
  /* nächste Bewegung: wohin jeder Punkt soll und wie hell er dort ist */
  d.geh=(phase,wie)=>{if(!SZENE.steht(d)&&!o.still)zeigSzene(d);d.phase=phase;d.u=0;const W=new Map(),z=L.filter(o=>!o.still).length,takt=Math.min(2.4,.2+z*.05);for(const o of L){if(o.still){o.hz=.45;o.z=phase==='zurueck'?0:1;o.ab=.1;continue}const[ziel,hell]=wie(o);o.z=ziel;o.hz=hell;const n=W.get(o.n)||0;W.set(o.n,n+1);o.ab=.15+n/Math.max(1,ziel?o.n.dann:o.n.dann)*takt+H.indexOf(o.n)*.05}
   if(ruhig||!SZENE.steht(d)){for(const o of L){o.a=o.z;o.h=o.hz}zaehle();if(SZENE.steht(d))SZENE.anders(d)}if(SZENE.steht(d)){tafel(d.tafel());HOLO.aktiv=Date.now()}};
  d.vorspiel=()=>d.geh('frage',()=>[1,.5]);d.heim=()=>d.geh('zurueck',()=>[0,1]);
  /* dort[i]: true hell am Ziel, false zurück an seinen Platz, unbekannt matt am Ziel */
  d.echt=(dort,phase='fertig')=>d.geh(phase,o=>{const x=dort?.[o.d.i];return x===false?[0,1]:[1,x===true?1.2:.5]});
  d.melde=(i,ja=true)=>{const o=L.find(o=>o.d.i===i);if(!o)return;o.z=ja?1:0;o.hz=1.2;o.ab=0};
  return d}

 function frag(o){const d=szene(o),satz=`${o.satz} ${o.frage??'Soll ich das tun?'}`.trim();if(!o.still&&o.dinge.length){if(BEREICH.da())BEREICH.zu();if(zeigSzene(d))d.vorspiel();else d.vorspiel=()=>{}}
  const q=fragJa(satz,()=>ja(d,o),()=>{if(SZENE.steht(d))d.heim();return o.nein||'Gut, alles bleibt, wie es ist.'});dialog.probe=d;return q}

 async function ja(d,o){d.laeuft=1;try{
   /* Das Ja gilt genau diesem Plan. Hat sich inzwischen etwas geändert, wird neu gefragt. */
   if(o.neu){const n=await o.neu();if(!n){d.heim();return'Inzwischen gibt es da nichts mehr zu tun.'}if(n.merkmal!==o.merkmal)return`Inzwischen hat sich etwas geändert, deshalb frage ich neu. ${frag(n)}`;o={...n,still:o.still}}
   d.phase='laeuft';if(SZENE.steht(d))tafel(d.tafel());let r;
   try{r=await BUCH.begleite(o.name,o.fach||'Probelauf',()=>o.tun(d.melde))}
   catch(e){/* Ein klares Nein heißt, es ist nichts geschehen. Bei allem anderen ist die Wirkung offen: nachsehen, nicht wiederholen. */
    const s=e?.message||'Das ging gerade nicht.';if(/^(?:nicht_da|nicht_erlaubt)$/.test(e?.code)||!o.nachsehen){d.erg={stand:'Es ist nichts geschehen.'};if(/^(?:nicht_da|nicht_erlaubt)$/.test(e?.code))d.heim();else{d.erg={stand:'Ob es durchging, ist nicht bestätigt.'};d.echt(null)}return s}
    const n=await o.nachsehen().catch(()=>null);d.erg={stand:n?.stand||'Ob es durchging, ist nicht bestätigt.'};d.echt(n?.dort);return`${s} ${n?.stand||`Ob es durchging, weiß ich nicht. ${ds('Sehen Sie','Sieh')} bitte nach.`}`}
   d.erg=r;if(o.zurueck&&r.zurueck!==false)zuletzt={art:o.art||'probe',zeit:Date.now(),probe:d,rueck:()=>rueck(d,o)};d.echt(r.dort);return r.text}
  catch(e){d.heim();return e?.message||'Das ging gerade nicht.'}
  finally{d.laeuft=0;HOLO.aktiv=Date.now();if(SZENE.steht(d))HOLO.sache={nr,form:'szene'}}}
 async function rueck(d,o){d.laeuft=1;try{const z=await o.zurueck();d.erg={stand:z.stand||z.text};d.geh('zurueck',x=>{const y=z.dort?.[x.d.i];return y===true?[1,1.2]:[0,1]});return z.text}catch(e){return e?.message||'Das ließ sich nicht zurücknehmen.'}finally{d.laeuft=0;if(SZENE.steht(d))HOLO.sache={nr,form:'szene'}}}

 /* ---- Dateien: der Plan kommt vom Rechner, jede Datei daraus wird ein Punkt ---- */
 const GRUND={ordner:['Ordner bleibt liegen','Ordner bleiben liegen'],laedt:['Datei lädt noch','Dateien laden noch'],frisch:['Datei ist erst wenige Minuten alt','Dateien sind erst wenige Minuten alt']},
  /* Ohne Kennung (ältere App) zählt, was der Plan sagt */merkmalVon=v=>v.kennung||JSON.stringify([v.satz,v.zahl,v.gruppen,v.aenderungen]);
 function dateien(v,a){const L=v.aenderungen||[],Z=v.zuege||[],korb=!!v.papierkorb,neu=L.length&&!a.ordner||!!a.stamm||!!a.name,ort=v.ordner||String(v.satz||'').match(/^In „([^“]+)“/)?.[1]||'Jetzt';let D=[];
  if(neu)D=L.map(z=>({name:z.von,neu:z.nach,von:'Jetzt',nach:'Danach'}));
  else if(Z.length)D=Z.map(z=>({name:z.name,von:z.quelle||ort,nach:z.ziel===(z.quelle||ort)?z.ziel+' ':z.ziel}));
  else for(const g of v.gruppen||[])for(let i=0;i<g.zahl;i++)D.push({name:g.beispiele?.[i]||'',von:ort,nach:g.name});
  /* mehr, als einzeln genannt wurden: nach den Gruppen auffüllen, damit die Zahl stimmt */
  if(!neu&&Z.length&&D.length<v.zahl)for(const g of v.gruppen||[]){const n=g.zahl-D.filter(d=>d.nach===g.name).length;for(let i=0;i<n;i++)D.push({name:'',von:ort,nach:g.name})}
  if(!D.length&&korb)for(let i=0;i<v.zahl;i++)D.push({name:'',von:'Jetzt',nach:'Papierkorb'});
  const b=v.bleiben||{};if(!neu&&!korb)for(const k of Object.keys(GRUND))for(let i=0;i<Math.min(400,b[k]||0);i++)D.push({name:'',von:ort,nach:ort});
  return{D,neu,korb,ort,L}}
 async function ordnen(a){const v=await huelle.tu('ordnen.vorschau',a);return v.zahl?ausPlan(v,a):null}
 function ausPlan(v,a){const{D,neu,korb,ort,L}=dateien(v,a),was=korb?'in den Papierkorb gelegt':neu?'umbenannt':L.length?'verschoben':'eingeräumt',zd=n=>zaehl(n,'Datei','Dateien'),b=v.bleiben||{},
   /* gezählt wird auf der Platte, nicht am Plan */
   gesehen=(dort,n)=>dort?.length?`Nachgesehen: ${dort.filter(Boolean).length} von ${n} ${neu?'heißen wie geplant':korb?'liegen im Papierkorb':'liegen am neuen Ort'}.`:'';
  return{name:korb?'Papierkorb':neu?'Umbenennen':ort,fach:'Dateien',art:'ordnen',satz:v.satz,frage:korb?'Soll ich?':'Soll ich das tun?',nein:'Gut, alles bleibt, wo es ist.',dinge:D,zeilen:neu&&L.length>1?L.slice(0,4).map(z=>[z.von,z.nach]):null,merkmal:merkmalVon(v),plan:v,neu:()=>ordnen(a),
   hinweis:Object.keys(GRUND).filter(k=>b[k]).map(k=>`${b[k]} ${GRUND[k][b[k]===1?0:1]}.`),
   tun:async()=>{const r=await huelle.tu('ordnen.tu',{plan:v.plan}),n=r.getan,dort=r.dort||(r.geblieben?null:D.map(()=>true));notiere(`${n} ${n===1?'Datei':'Dateien'} ${was}`,'Dateien',n?'erledigt':'gescheitert');
    return{dort,stand:gesehen(r.dort,v.zahl),zurueck:!!n,text:n?`${n===1?'Eine Datei ist':`${n} Dateien sind`} ${was}.${r.geblieben?` ${r.geblieben} ${r.geblieben===1?'blieb':'blieben'} liegen.`:''} Mit „Rückgängig“ nehme ich es zurück.`:neu?'Das ließ sich nicht umbenennen, alles heißt noch wie vorher.':'Es ließ sich nichts verschieben, alles liegt noch, wo es war.'}},
   zurueck:async()=>{const z=await huelle.tu('ordnen.zurueck');notiere(`${z.getan} ${z.getan===1?'Datei':'Dateien'} ${neu?'zurückbenannt':'zurückgelegt'}`,'Dateien','erledigt');return{dort:z.dort,text:neu&&!z.geblieben?z.getan===1?'Sie heißt wieder wie vorher.':'Alle heißen wieder wie vorher.':z.geblieben?`${z.getan} zurückgelegt, ${z.geblieben} ${z.geblieben===1?'ließ':'ließen'} sich nicht zurücklegen.`:'Alles liegt wieder, wo es war.'}},
   /* abgerissen: neu ansehen, was noch am alten Platz liegt */
   nachsehen:async()=>{const w=await huelle.tu('ordnen.vorschau',a),da=new Set((w.zuege||[]).map(z=>z.name));if(!v.zuege?.length||!w.zahl&&!w.satz)return null;const dort=D.map(d=>d.von===d.nach?true:!da.has(d.name)),n=dort.filter((x,i)=>x&&D[i].von!==D[i].nach).length;return{dort,stand:`Nachgesehen: ${zd(n)} von ${v.zahl} ${n===1?'liegt':'liegen'} nicht mehr am alten Platz.`}}}}

 /* ---- Termine eines Tages gemeinsam verschieben: was am Zieltag schon steht, liegt mit da ---- */
 function termine(a,b){const am=t=>eintraege(tagNull(t),plusTage(tagNull(t),1)).filter(e=>e.zeit&&(e.fremd||e.liste===fristen&&e.v.art==='Termin')).sort((x,y)=>x.d-y.d),T=am(a),Z=am(b);if(!T.length)return null;
  const ziel=e=>{const d=tagNull(b);d.setHours(e.d.getHours(),e.d.getMinutes(),0,0);return d},A=gross(sagTag(a)),N=gross(sagTag(b)),lang=e=>e.ende?e.ende-e.d:36e5,wie=e=>`${uhrS(e.d)} ${e.text}`,eng1=T.flatMap(e=>{const d=+ziel(e),x=Z.find(x=>+x.d<d+lang(e)&&+x.d+lang(x)>d);return[...(SERIE.ist(e)?[`„${e.text}“ gehört zu einer Serie. Verschoben wird nur dieser eine Termin.`]:[]),...(x?[`„${e.text}“ läge dann gleichzeitig mit „${x.text}“.`]:[])]});
  /* schreiben und zurücklesen: ja, nein oder unbestätigt (null) */
  const setze=async(e,d,weg)=>{try{if(e.fremd)return await kalAendern(weg?{...e.fremd,d:ziel(e),ende:new Date(+ziel(e)+lang(e))}:e.fremd,{d})||null;const v=fristen.items.find(x=>x.id===e.v.id);if(!v)return false;const n={...v,datum:iso(d)+'T'+uhr(d)},x=await kalWoher(v);fristen.setze(n);vermerk(fristen,n,weg?'zurückgenommen':'geändert');if(fristen.items.find(q=>q.id===v.id)?.datum!==n.datum)return false;return x?await kalAendern({...x,titel:v.name,d,ende:new Date(+d+lang(e))},{d})||null:true}catch(f){return f.offen?null:false}};
  let dort=[];return{name:'Termine',fach:'Kalender',art:'termine',satz:`Von ${sagTag(a)} auf ${sagTag(b)} würde ich ${T.length===1?`einen Termin verschieben: ${wie(T[0])}`:`${T.length} Termine verschieben, jeden zur selben Uhrzeit`}.${eng1.length?' '+eng1[0]:''}`,nein:'Gut, die Termine bleiben, wo sie sind.',merkmal:JSON.stringify([...T,0,...Z].map(e=>e&&[e.v.id,+e.d,e.text])),hinweis:eng1.slice(1),
   dinge:[...T.map(e=>({name:wie(e),von:A,nach:N,rang:e.d.getHours()*60+e.d.getMinutes()})),...Z.map(e=>({name:wie(e),von:N,nach:N,rang:e.d.getHours()*60+e.d.getMinutes()}))],neu:async()=>termine(a,b),
   tun:async melde=>{dort=[];for(const[i,e]of T.entries()){const x=await setze(e,ziel(e));dort.push(x);if(x)melde(i)}const n=dort.filter(Boolean).length,offen=dort.filter(x=>x==null).length,nicht=T.filter((_,i)=>dort[i]===false);notiere(`${zaehl(n,'Termin','Termine')} auf ${sagTag(b)}`,'Kalender',n?'verschoben':'gescheitert');
    return{dort:[...dort,...Z.map(()=>true)],zurueck:n+offen>0,stand:`Nachgesehen: ${n} von ${T.length} ${n===1?'steht':'stehen'} am neuen Tag.`,text:`${n?`${n===1?'Ein Termin steht':`${n} Termine stehen`} jetzt am neuen Tag.`:''}${nicht.length?` ${aufzaehl(nicht.map(e=>`„${e.text}“`))} ließ sich nicht verschieben.`:''}${offen?` Bei ${offen===1?'einem':offen} ist es nicht bestätigt, ${ds('sehen Sie','sieh')} dort bitte nach.`:''}`.trim()}},
   zurueck:async()=>{const r=[];for(const[i,e]of T.entries())r.push(dort[i]===false?true:await setze(e,e.d,true));const n=r.filter(x=>x!==true).length;return{dort:r.map(x=>x!==true),text:n?`${zaehl(n,'Termin ließ','Termine ließen')} sich nicht zurücklegen.`:'Alle Termine stehen wieder, wo sie waren.'}}}}

 /* ---- Abläufe: die Schritte vorher sehen, dann laufen sie einzeln durch ---- */
 function ablauf(a){const S=a.schritte,kenn=x=>JSON.stringify([x.name,x.schritte]);return{name:a.name,fach:'Ablauf',satz:S.length===1?`„${a.name}“ macht nur eins: ${S[0]}.`:`„${a.name}“ macht ${zaehl(S.length,'Schritt','Schritte')}: ${aufzaehl(S.length>4?[...S.slice(0,3),`${S.length-3} weitere`]:S)}.`,frage:'Soll ich ihn starten?',nein:'Gut, er läuft nicht.',merkmal:kenn(a),dinge:S.map(s=>({name:s,von:'Steht an',nach:'Gelaufen'})),
   neu:async()=>{const n=ABLAEUFE.hol(a.name);return n?ablauf(n):null},
   tun:async melde=>{let bis=0;const uhr1=setInterval(()=>{const A=ABLAEUFE.laeuft;if(A?.name!==a.name)return;while(bis<A.i-1)melde(bis++)},120);try{const text=await ABLAEUFE.starte(a),w=ABLAEUFE.wartet,rest=offenerRest,/* der Schritt, der gerade fragt, ist noch nicht gelaufen */n=w?w.i-1:dialog?S.length-1:S.length;/* was noch auf eine Antwort oder auf Claude wartet, gilt nicht als gelaufen */return{text:text||(rest?'':'Der Ablauf ist durch.'),dort:S.map((s,i)=>rest?i<bis?true:null:i<n),stand:n<S.length&&!rest?`${n} von ${S.length} gelaufen, der Rest wartet auf ${ds('Ihre','deine')} Antwort.`:rest?`${bis} von ${S.length} gelaufen, der Rest ist in Arbeit.`:`Alle ${S.length} Schritte sind gelaufen.`}}finally{clearInterval(uhr1)}}}}

 /* ---- Sätze ---- */
 const VOR='(?:(?:bitte|leo|kannst du|mach|mache|spiel|spiele|zeig|zeige|mal|mir|erst|erstmal|einen?|den|kurz)\\s+)*',HEIM=/^(?:(?:und|bitte|jetzt)\s+)*(?:(?:alles |das )?(?:wieder )?zurück|(?:lege?|räume?|schiebe?|pack|packe|hole?) (?:das |es |alles |die dateien )?(?:wieder )?zurück)(?: bitte)?$/i,
  AUF='(?:räume?|ordne|sortiere?)\\s+(?:bitte |mal |mir )*',WIE='(?:\\s+(?:bitte|mal|auf|ein|nach (?:art|typ|dateityp|(monat|datum))))*';
 /* „Räum den Ordner Urlaub auf“, „Sortiere den Urlaub-Ordner nach Monat“: jeder eigene Ordner beim Namen */
 zuerst(new RegExp(`^${AUF}(?:(?:den |die |das |mein\\w* |im |in )*(?:ordner|verzeichnis)\\s+(.{2,60}?)|(?:den |die |das |mein\\w* |im )*(\\S.{0,40}?)[- ]ordner)${WIE}$`,'iu'),async(m,t,roh)=>{let w=(m[1]||m[2]).replace(/^[„“"'»«]+|[„“"'»«]+$/g,'').trim();if(!w||/^(?:download\w*|schreibtisch|desktop|dokumente)$/i.test(w))return undefined;if(!kannHuelle('ordnen.vorschau'))return NURAPP2('Dateien ordnen');
  /* so geschrieben, wie du es gesagt hast */w=String(roh||'').match(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'))?.[0]||w;return ordneDateien({ordner:w,nach:/monat|datum/i.test(m[0].slice(m[0].indexOf(w)+w.length))?'monat':'art'}).catch(e=>e?.message||'Das ging gerade nicht.')});
 /* „Verschieb alle Termine von heute auf Freitag“ */
 zuerst(/^(?:bitte )?(?:verschiebe?|verlege?|schiebe?)\s+(?:bitte |mal )*(?:alle |meine |die )*(?:termine|alles)\s+(?:(?:(?:von|vom|am|für)\s+)?(.{3,40}?)\s+)?(?:auf|zum?)\s+(?:den |die )?(.{3,40})$/iu,m=>{const tag=x=>{const r=datumAus(x);return r.d&&r.tag&&!r.zeit&&r.rest.split(' ').filter(w=>w&&!/^(?:den|am|vom|von)$/i.test(w)).length===0?tagNull(r.d):null},a=m[1]?tag(m[1]):tagNull(),b=tag(m[2]);if(!a||!b)return undefined;if(stufe('kalender')==='nie')return NEIN_STUFE('kalender');if(+a===+b)return'Das ist derselbe Tag.';if(b<tagNull())return'Der Tag ist schon vorbei.';const o=termine(a,b);return o?frag(o):`${gross(sagTag(a))} steht kein Termin mit Uhrzeit.`});
 /* nach dem Ja genügt ein „zurück“; sonst meint es etwas anderes */
 zuerst(HEIM,()=>{const z=zuletzt;if(!z?.probe||Date.now()-z.zeit>3e5)return undefined;zuletzt=null;return z.rueck()});
 /* „Probelauf Filmabend“, „Spiel mir Filmabend erst vor“ */
 const los=x=>{x=rein(x).replace(/^(?:für|von|mit|den ablauf|ablauf)\s+/i,'').replace(/^(?:den ablauf|ablauf)\s+/i,'');const a=ABLAEUFE.hol(x.replace(/^(?:starte?|mach)\s+/i,''));if(a)return frag(ablauf(a));if(/^(?:räum|ordne|sortier|benenn|verschieb|leg|schließ|schliess|mach .* zu)/i.test(x)){/* diese fragen ohnehin mit Vorschau nach */return bord0(x)}
   return fragJa('Vorspielen kann ich das nicht, nur ausführen. Soll ich?',()=>{const r=bord0(x);if(r==null){offenerRest=x;return''}return r},'Gut, dann nicht.')};
 zuerst(new RegExp(`^${VOR}(?:probelauf|trockenlauf|probedurchlauf)(?:\\s*[:,–-]\\s*|\\s+)(.{2,120})$`,'iu'),m=>los(m[1]));
 zuerst(/^(?:bitte )?spiele? (?:mir )?(?:bitte )?(.{3,60}?) (?:erst(?:mal)?|zuerst|vorher|einmal) (?:nur )?vor$/iu,m=>ABLAEUFE.hol(m[1].replace(/^(?:den ablauf|ablauf)\s+/i,''))?los(m[1]):undefined);
 zuerst(/^(?:was (?:macht|passiert bei|würde passieren bei)|zeige?(?: mir)?(?: erst)?,? was) (?:der ablauf |bei )?(.{3,60}?)(?: macht| passiert)?$/iu,m=>{const a=ABLAEUFE.hol(m[1]);return a?frag(ablauf(a)):undefined});
 SAGEN.splice(-1,0,['Erst ansehen, dann tun',['Räum meine Downloads auf','Räum den Ordner Urlaub auf','Sortiere den Schreibtisch nach Monat','Schließ alle Programme','Verschieb alle Termine von heute auf morgen','Probelauf Filmabend','Zurück']]);
 return{frag,ordnen,ausPlan,ablauf,termine,steht:()=>!!SZENE.jetzt?.geh&&SZENE.steht(SZENE.jetzt),get jetzt(){const d=SZENE.jetzt;return d?.geh?d:null}}})();
Object.assign(HOLO.hilf,{PROBE});
