/* Formcheck: Die Kamera zählt Kniebeugen, Liegestütze, Curls und Schulterdrücken und nennt danach höchstens eine Auffälligkeit zur Ausführung.
   Das Körpermodell (33 Punkte, quelle/haende) rechnet auf dem Gerät, kein Bild bleibt. Es sagt nur, was aus dieser Richtung zu sehen war, und nichts über Gesundheit oder Verletzungen.
   FORMCHECK.zaehler(art?)  reine Rechnung ohne Kamera: nimm({p,w},zeit,seite) je Bild → {n,u,neu}; ende() → {art,n,auffaellig,sicht}. art fehlt: Die Bewegung entscheidet.
   p und w: 33 Stellen als x,y,z,sichtbar (p in Bildanteilen, w in Metern um die Hüftmitte, y nach unten)
   Der Satz kommt nur nach einem Ja ins Training (js/48-strivon.js). */
const FORMCHECK=(()=>{
 const H=HAENDE,W=STRIVON_WERK,GRAD=180/Math.PI,mittel=L=>L.reduce((a,b)=>a+b,0)/(L.length||1);
 /* ---- Maße aus einem Bild ---- links und rechts getrennt, sichtbar ist, was das Modell mit mehr als der Hälfte Sicherheit sieht */
 function mass({p,w},seite=4/3){const v=i=>[w[i*4],w[i*4+1],w[i*4+2]],da=(...I)=>Math.min(...I.map(i=>w[i*4+3])),ab=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],lang=a=>Math.hypot(...a)||1e-6,wink=(a,b)=>Math.acos(klemm((a[0]*b[0]+a[1]*b[1]+a[2]*b[2])/lang(a)/lang(b),-1,1))*GRAD,eck=(a,b,c)=>wink(ab(v(a),v(b)),ab(v(c),v(b))),mi=(a,b)=>{const x=v(a),y=v(b);return x.map((c,i)=>(c+y[i])/2)};
  const sch=mi(11,12),hue=mi(23,24),rumpf=ab(sch,hue),B=i=>[p[i*4]*seite,p[i*4+1]],bab=(a,b)=>Math.hypot(B(a)[0]-B(b)[0],B(a)[1]-B(b)[1]),bmi=(a,b)=>[(B(a)[0]+B(b)[0])/2,(B(a)[1]+B(b)[1])/2],rb=Math.hypot(bmi(11,12)[0]-bmi(23,24)[0],bmi(11,12)[1]-bmi(23,24)[1])||1e-6;
  const S=[0,1].map(s=>{const h=11+s,e=13+s,g=15+s,u=23+s,k=25+s,f=27+s,arm=ab(v(e),v(h)),kv=ab(v(u),v(h));/* gestützt wird auf den Fuß, bei angewinkelten Beinen auf das Knie */const knie=eck(u,k,f),st=knie<125?k:f,L=ab(v(st),v(h)),q=ab(v(u),v(h)),t=(q[0]*L[0]+q[1]*L[1]+q[2]*L[2])/lang(L)**2;
   return{arm:da(h,e,g),bein:da(u,k,f),ganz:da(h,u,st),knie,ell:eck(h,e,g),ober:wink(arm,kv),/* 90: Oberschenkel hängt, 0: waagerecht */schenkel:Math.asin(klemm((v(k)[1]-v(u)[1])/lang(ab(v(k),v(u))),-1,1))*GRAD,hand:(v(h)[1]-v(g)[1]),/* im Bild: wie hoch die Schulter über der Hand steht, in Rumpflängen */hoch:(B(g)[1]-B(h)[1])/(bab(h,u)||1e-6),durch:(q[1]-L[1]*t)/lang(L)}});
  return{S,neig:wink(rumpf,[0,-1,0]),/* nach hinten gelehnt: gegen die Richtung, in die Brust und Becken zeigen */hinten:(()=>{const q=[0,2].map(j=>w[44+j]-w[48+j]+w[92+j]-w[96+j]),vx=q[1],vz=-q[0],l=Math.hypot(vx,vz);return l<.1?0:Math.asin(klemm(-(rumpf[0]*vx+rumpf[2]*vz)/l/lang(rumpf),-1,1))*GRAD})(),breit:bab(11,12)/rb,knieweit:Math.abs(B(25)[0]-B(26)[0])/Math.max(.02,Math.abs(B(27)[0]-B(28)[0])),fussweit:Math.abs(B(27)[0]-B(28)[0])/rb,/* über null: die linke Hand ist tiefer, gemessen an der Schulterbreite */schief:(v(15)[1]-v(16)[1])/Math.max(.1,lang(ab(v(11),v(12)))),/* gestützt: Rumpf und Beine liegen, bei der Kniebeuge stehen die Füße unter der Hüfte */liegt:wink(rumpf,[0,-1,0])>40&&wink(ab(mi(27,28),hue),[0,1,0])>48}}

 /* ---- Übungen ---- u läuft von 0 (Anfang) bis 1 (ganze Bewegung). seiten: Arme zählen einzeln, damit auch abwechselnd geht. */
 const mitte=(M,k,f)=>{const L=M.S.filter(s=>s[k]>.5);return L.length?[mittel(L.map(f))]:[null]},je=(M,f)=>M.S.map(s=>s.arm>.5?f(s):null),tempo=r=>r.ab<.38;/* Wie weit ein Ellbogen gebeugt ist, trifft das Modell nur auf etwa 30 Grad: darüber urteilt hier keine Regel, zu flache Wiederholungen zählen einfach nicht. */
 const UE={
  kniebeuge:{einzahl:'Kniebeuge',mehrzahl:'Kniebeugen',ids:/^squat/,frei:'squat_bw',halb:.5,
   u:M=>M.neig>75||M.liegt?[null]:mitte(M,'bein',s=>(168-s.knie)/68),
   regeln:[{gewicht:1.2,wenn:r=>r.tief.schenkel>33,text:`${ds('Gehen Sie','Geh')} etwas tiefer, bis die Oberschenkel fast waagerecht sind.`},
    {gewicht:1.3,sicht:'vorn',wenn:r=>r.tief.fussweit>.35&&r.tief.knieweit<.72&&r.anfang.knieweit>.8,text:`Die Knie gehen nach innen. ${ds('Drücken Sie','Drück')} sie nach außen, über die Füße.`},
    {gewicht:1,wenn:r=>r.tief.neig>56,text:`${ds('Ihr','Dein')} Oberkörper kippt weit nach vorn. ${ds('Halten Sie','Halt')} die Brust höher.`},{gewicht:.7,wenn:tempo,text:`${ds('Sie lassen sich','Du lässt dich')} fallen. ${ds('Gehen Sie','Geh')} langsamer runter.`}]},
  liegestuetz:{einzahl:'Liegestütz',mehrzahl:'Liegestütze',ids:/^push_up/,frei:'push_up',halb:.5,
   /* Der Ellbogenwinkel ist im Liegen zu ungenau. Die Höhe der Schulter über der Hand stimmt aus jeder Richtung, gemessen am eigenen gestreckten Arm. */
   u:(M,m)=>{if(!M.liegt)return[null];const s=M.S[0].arm>M.S[1].arm?M.S[0]:M.S[1],h=s.hoch;if(s.arm<.5||h<.15||m.lang&&h<m.lang*.4)return[null];m.lang=!m.lang?h:h>m.lang?m.lang+(h-m.lang)*.5:m.lang*.9995;return[klemm((.96-h/m.lang)/.25,-.3,1.3)]},
   regeln:[{gewicht:1.3,wenn:r=>r.tief.durch>.075,text:`Die Hüfte hängt durch. ${ds('Spannen Sie','Spann')} Bauch und Po an.`},{gewicht:1,wenn:r=>r.tief.durch<-.13,text:`Die Hüfte steht zu hoch. ${ds('Machen Sie sich','Mach dich')} gerade wie ein Brett.`}]},
  curl:{einzahl:'Curl',mehrzahl:'Curls',ids:/^curl/,frei:'curl_db',halb:.6,seiten:1,
   u:M=>M.liegt?[null]:je(M,s=>s.ober>78?null:(145-s.ell)/90),
   regeln:[{gewicht:1.3,wenn:r=>r.spanne.neig>13,text:`${ds('Sie holen','Du holst')} mit dem Oberkörper Schwung. ${ds('Bleiben Sie','Bleib')} ruhig stehen.`},{gewicht:1.2,wenn:r=>r.tief.ober-r.anfang.ober>27,text:`Der Ellbogen wandert nach vorn. ${ds('Lassen Sie','Lass')} ihn am Körper.`}]},
  druecken:{einzahl:'Wiederholung Schulterdrücken',mehrzahl:'Wiederholungen Schulterdrücken',ids:/^ohp/,frei:'ohp_db_standing',halb:.55,seiten:1,
   u:M=>M.liegt?[null]:je(M,s=>s.hand<-.12||s.ober<20?null:klemm((s.ell-88)/72,-.3,1.3)),
   regeln:[{gewicht:1.3,wenn:r=>r.tief.hinten>14,text:`${ds('Sie lehnen sich','Du lehnst dich')} zurück. ${ds('Spannen Sie','Spann')} den Bauch an und ${ds('bleiben Sie','bleib')} aufrecht.`},{gewicht:1.2,sicht:'vorn',wenn:r=>Math.abs(r.tief.schief)>.3,text:r=>`${mittel(r.map(x=>x.tief.schief))>0?'Links':'Rechts'} bleibt etwas zurück. ${ds('Drücken Sie','Drück')} beide Seiten gleich hoch.`}]}};
 const artVon=id=>Object.keys(UE).find(k=>UE[k].ids.test(id||''))||null;

 /* ---- Zählen ---- eine Bahn je Seite: vom Anfang weg, weit genug hinein und wieder zurück ist eine Wiederholung */
 const AB=.38,ZUR=.3;
 function bahn(U){let u=null,phase='',r=null,fehlt=0,vor=0,anf=null;const wdh=[];
  return{wdh,get u(){return u},nimm(x,M,s,t){if(x==null){fehlt||=t;if(t-fehlt>900){u=null;phase='';r=null}return false}fehlt=0;const dt=vor?klemm((t-vor)/1e3,.001,.5):.07;vor=t;u=u==null?x:u+(x-u)*(1-Math.exp(-dt/.09));
   const hier={neig:M.neig,hinten:M.hinten,knieweit:M.knieweit,fussweit:M.fussweit,schief:M.schief,...s};
   if(!phase){if(u<ZUR)phase='anfang';return false}
   if(phase==='anfang'){/* am ruhigsten Punkt vor der Bewegung */if(!anf||u<=anf.u+.02||t-anf.t>4e3)anf={u,t,hier};if(u>AB){phase='weg';r={von:anf.t>t-3e3?anf.t:t,los:t,max:u,anfang:anf.hier,tief:hier,wann:t,neig:[Math.min(anf.hier.neig,M.neig),Math.max(anf.hier.neig,M.neig)]};anf=null}return false}
   if(u>r.max){r.max=u;r.wann=t}/* die Gestalt am weitesten Punkt, aus den Bildern rundherum */if(x>=r.max-.08)r.tief=hier;r.neig=[Math.min(r.neig[0],M.neig),Math.max(r.neig[1],M.neig)];
   if(t-r.los>2e4){phase='';r=null;return false}
   if(u<ZUR){const g=r;phase='anfang';r=null;const d=(t-g.los)/1e3;if(g.max<U.halb||d<.45)return false;wdh.push({anfang:g.anfang,tief:g.tief,max:g.max,ab:(g.wann-g.los)/1e3,dauer:d,bis:t,spanne:{neig:g.neig[1]-g.neig[0]}});return true}return false}}}
 function zaehler(fest){const Z=Object.fromEntries((fest?[fest]:Object.keys(UE)).map(k=>[k,[bahn(UE[k]),...(UE[k].seiten?[bahn(UE[k])]:[])]]));let art=fest||null,n=0,sicht=[],gesehen=0,zuletzt=0;const merk={};
  const zahl=k=>Math.max(...Z[k].map(b=>b.wdh.length));
  return{get art(){return art},get n(){return n},get zuletzt(){return zuletzt},get gesehen(){return gesehen},
   nimm(k,t,seite){if(!k)return{n,u:null,neu:false,da:false};const M=mass(k,seite);let neu=false,da=false,u=null;sicht.push(M.breit);if(sicht.length>240)sicht.shift();
    for(const a of art?[art]:Object.keys(Z)){const U=UE[a],X=U.u(M,merk[a]??={});Z[a].forEach((b,i)=>{const x=X[i]??null,s=U.seiten?M.S[i]:[...M.S].sort((p,q)=>(q.bein+q.arm)-(p.bein+p.arm))[0];if(x!=null)da=true;if(!U.seiten&&x!=null){/* beide Beine zählen gemeinsam, die Maße mitteln */const L=M.S.filter(s=>s[a==='kniebeuge'?'bein':'arm']>.5);b.nimm(x,M,{knie:mittel(L.map(s=>s.knie)),ell:mittel(L.map(s=>s.ell)),schenkel:mittel(L.map(s=>s.schenkel)),durch:mittel(L.map(s=>s.durch)),ober:mittel(L.map(s=>s.ober))},t)}else b.nimm(x,M,s,t);if(b.u!=null)u=Math.max(u??0,b.u)});
     const z=zahl(a);if(!art){if(z){art=a;n=z;neu=true;zuletzt=t;break}}else if(z>n){n=z;neu=true;zuletzt=t}}
    if(da)gesehen=t;return{n,u:art||fest?u:Math.max(0,...Object.values(Z).flat().map(b=>b.u||0)),neu,da}},
   /* die Bahn mit den meisten Wiederholungen spricht; eine Auffälligkeit zählt nur, wenn sie sich wiederholt */
   ende(){if(!art||!n)return{art,n:0,auffaellig:'',sicht:''};const L=[...Z[art]].sort((a,b)=>b.wdh.length-a.wdh.length)[0].wdh,b=mittel(sicht),wie=b>.62?'vorn':b<.34?'seite':'schräg';let best=null;for(const r of UE[art].regeln){if(r.sicht&&r.sicht!==wie)continue;const T=L.filter(r.wenn),q=T.length/L.length;if(q<.5||T.length<2&&L.length>1)continue;const w=q*r.gewicht;if(!best||w>best.w)best={w,text:typeof r.text==='function'?r.text(T):r.text}}
    return{art,n,auffaellig:best?.text||'',sicht:wie,tempo:mittel(L.map(r=>r.dauer))}}}}

 /* ---- Mit der Kamera ---- */
 const KNOCHEN=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32]];let L=null;
 function male(k,c){if(!c)return;const x=c.getContext('2d'),w=c.width,b=c.height;x.clearRect(0,0,w,b);if(!k)return;x.lineWidth=3;x.lineCap='round';x.strokeStyle='rgba(140,212,255,.95)';for(const[a,e]of KNOCHEN)if(k.p[a*4+3]>.5&&k.p[e*4+3]>.5){x.beginPath();x.moveTo(k.p[a*4]*w,k.p[a*4+1]*b);x.lineTo(k.p[e*4]*w,k.p[e*4+1]*b);x.stroke()}}
 const STILLE=12e3,VERGEBENS=6e4;
 function bildDa(k,t,seite,linien){const l=L;if(!l)return;male(k,linien);if(k)l.je=true;const r=l.z.nimm(k,t,seite);l.u=r.u;if(r.da)l.fehlt=0;else l.fehlt||=t;if(r.neu){klang(...TON.fertig);HOLO.aktiv=Date.now()}
  /* einmal sagen, wenn er nicht genug sieht */if(l.fehlt&&t-l.fehlt>4500&&!l.gesagt&&!l.z.n&&B.z!=='spricht'){l.gesagt=true;antworte(k?`Ich sehe ${ds('Sie','dich')} noch nicht ganz. ${ds('Gehen Sie','Geh')} etwas zurück.`:`Ich sehe ${ds('Sie','dich')} noch nicht. ${ds('Stellen Sie sich','Stell dich')} vor die Kamera, ganz im Bild.`)}
  if(l.z.n&&t-l.z.zuletzt>STILLE&&!(r.u>AB))fertig();else if(!l.z.n&&t-l.ab>VERGEBENS){schluss();antworte('Ich habe keine Wiederholung erkannt. Die Kamera ist wieder aus.')}}
 async function starte(art){if(L)return'Ich zähle schon.';const e=W.aktiv(),vomSatz=artVon(e?.i),nimm=art||vomSatz,hand=!!H.kamera?.will.hand,warDa=!!H.kamera;const l=L={z:zaehler(nimm),art:nimm,gewaehlt:!!art,hand,warDa,u:0,ab:performance.now(),fehlt:0,gesagt:false};
  if(hand)delete H.kamera.will.hand;const r=await H.an({koerper:1});if(L!==l)return'';if(r!=='ok'){L=null;if(hand&&H.kamera)H.kamera.will.hand=1;return/Baustein|fehlt/.test(r)?'Das Körpermodell liegt hier noch nicht bereit. Ohne das kann ich nicht zählen.':r.replace(H.STATT,'').trim()}
  H.AN.koerper=bildDa;l.ab=performance.now();l.warBereich=BEREICH.da();if(l.warBereich)BEREICH.zu();holo('uhr',{zaehlt:()=>({text:String(l.z.n),reihe:klemm(l.u||0)*60,geht:true}),bleibt:()=>L===l});l.knopf=FORMEN.knopfAn('Fertig',()=>{const t=fertig(1);if(t)antworte(t)});l.uhr=setInterval(()=>{if(L===l&&!H.kamera?.will.koerper){const t=fertig(1);if(t)antworte(t)}},400);
  return`Ich zähle ${nimm?UE[nimm].mehrzahl.replace('Wiederholungen ',''):'mit'}. ${ds('Stellen Sie sich','Stell dich')} ganz ins Bild${nimm==='liegestuetz'?', am besten von der Seite':''}.`}
 function schluss(){const l=L;if(!l)return null;L=null;clearInterval(l.uhr);l.knopf?.();H.AN.koerper=null;if(H.kamera){male(null,H.kamera.linien);if(l.hand&&H.kamera)H.kamera.will.hand=1;H.aus('koerper')}if(HOLO.jetzt?.daten.zaehlt)holoWeg();return l}
 const anzahl=(a,n)=>n===1?`Eine ${UE[a].einzahl}`.replace('Eine Curl','Ein Curl').replace('Eine Liegestütz','Ein Liegestütz'):`${n} ${UE[a].mehrzahl}`;
 /* leise: der Rufer spricht selbst */
 function fertig(leise){const l=schluss();if(!l)return'';const r=l.z.ende();let t;if(!r.n)t='Keine Wiederholung erkannt. Die Kamera ist aus.';else{const von=r.sicht==='seite'?'von der Seite':r.sicht==='vorn'?'von vorn':'von schräg vorn';t=`${anzahl(r.art,r.n)}. ${r.auffaellig?`Mir fiel auf: ${r.auffaellig}`:`Mir ist nichts aufgefallen, gesehen habe ich ${ds('Sie','dich')} ${von}.`} ${frage(r)}`;notiere(`Formcheck: ${anzahl(r.art,r.n)}`,'Kamera','gezählt')}if(leise)return t;antworte(t,true);return t}
 /* ---- Eintragen, nur mit Ja ---- */
 function frage(r){const U=UE[r.art],lauf=W.lauf,passt=lauf?.ex.map((e,i)=>({e,i})).filter(x=>artVon(x.e.i)===r.art)||[],akt=passt.find(x=>x.i===lauf.akt)||passt.find(x=>x.e.s.length<x.e.z.length)||passt[0],v=akt?W.uebung(akt.e.i,akt.e.n):W.uebung(U.frei),M=W.mass(v),kg=akt&&M.kg?W.vorschlag(akt.e).kg:null,mit=kg?` mit ${sagZahl(kg,2)} Kilo`:'';
  const ein=(gew)=>{if(!W.lauf)W.beginne({titel:W.schoen(v.name),uebungen:[{i:v.id,n:v.name,p:'core',z:Array.from({length:3},()=>({t:'work',lo:8,hi:12,r:v.rest||90,u:'reps'}))}]});let i=W.lauf.ex.findIndex(e=>e.i===v.id);if(i<0){W.hinzu(v,1);i=W.lauf.ex.findIndex(e=>e.i===v.id)}W.waehle(i);const t=STRIVON.notiert({wdh:r.n,...(gew?{kg:gew}:{})});if(BEREICH.da()==='training')BEREICH.frisch();return t};
  const ja=()=>M.kg&&!kg?fragText('Mit wie viel Kilo?',t=>{const z=parseFloat(alsZiffern(t).match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(',','.'));return z>0&&z<=600?ein(z):'Dann lasse ich den Satz aus.'}):ein(kg);
  return fragJa(akt?`Soll ich das als Satz${mit} eintragen?`:lauf?`Soll ich das als ${W.schoen(v.name)} ins Training eintragen?`:'Soll ich dafür ein Training beginnen und es eintragen?',ja,'Gut, nichts eingetragen.')}

 /* ---- Sätze ---- */
 const NAME=[['kniebeuge',/knie ?beugen?|squats?/],['liegestuetz',/liege ?stützen?|push-? ?ups?/],['curl',/(?:bizeps|hammer|kurzhantel|langhantel)?-?curls?/],['druecken',/(?:schulter|überkopf|military)-? ?(?:drücken|press)/]],WAS='(?:knie ?beugen?|squats?|liege ?stützen?|push-? ?ups?|(?:bizeps|hammer|kurzhantel|langhantel)?-?curls?|(?:schulter|überkopf|military)-? ?(?:drücken|press)|wiederholungen|mein(?:en?)? (?:satz|training))',MEIN='(?:meine |mein |die |das |meinen |den |ein paar )?';
 const START=new RegExp(`^(?:form|technik)-?check(?: (?:an|starten))?(?: (?:für|beim?|zu[mr]?|mit))?(?: ${MEIN}${WAS})?$|^(?:mach|starte?|beginne?)(?: einen| den)? (?:form|technik)-?check(?: (?:für|beim?|zu[mr]?|mit) ${MEIN}${WAS})?$|^(?:zähle?|zähl)(?: mit)?(?: mit der kamera)? ${MEIN}${WAS}(?: mit)?(?: mit der kamera)?$|^(?:zähle?) (?:mit|mit der kamera)$|^(?:schau|guck|achte?|sieh)(?: dir)? (?:auf )?${MEIN}(?:form|technik|ausführung)(?: an)?(?: bei(?:m|n)? (?:den |meinen )?${WAS})?$|^(?:sind|ist|mache? ich) ${MEIN}${WAS} (?:richtig|sauber|gut|so richtig)$`,'u'),ENDE=/^(?:(?:ich bin|bin|so|das war es|das wars|satz|ok|okay) ?)*(?:fertig|stopp?|ende|aufhören|schluss|das war es|das wars|geschafft)$|^(?:hör auf|höre auf|aufhören) (?:zu |mit dem )?zählen$|^(?:form|technik)-?check (?:aus|beenden|fertig|stopp?)$/u;
 function befehl(roh){if(typeof roh!=='string'||roh.length>90)return;const s=schlicht(roh).replace(/(?<!\p{L})(?:bitte|mal|jetzt|leo|doch|kurz)(?!\p{L})/gu,' ').replace(/\s+/g,' ').trim();if(L&&ENDE.test(s))return fertig(1);if(L&&/^wie ?viele?(?: (?:sind es|waren das|habe ich|hab ich|schon|bisher|jetzt))*$/.test(s))return`${L.z.n}.`;if(!START.test(s))return;const a=NAME.find(n=>n[1].test(s))?.[0];if(L)return'Ich zähle schon.';
  /* das Laden des Modells dauert beim ersten Mal */const n=nr,p=starte(a);return Promise.race([p,schlafe(1200).then(()=>null)]).then(r=>{if(r!=null)return r;p.then(t=>{if(t&&nr===n)antworte(t)});return'Ich mache die Augen auf.'})}
 {const vor=(m,t)=>befehl(t);REGELN.unshift([/^.{3,90}$/s,vor]);vornAn++}
 LEITSTAND.wege.push(()=>L?[{kopf:'Formcheck',text:L.z.art?UE[L.z.art].mehrzahl:'zählt mit',stand:`${L.z.n} gezählt`,wie:'das Zählen',halt:()=>{schluss();return true}}]:[]);
 koennen({name:'formcheck',sagt:'Zählt über die Kamera Kniebeugen, Liegestütze, Curls oder Schulterdrücken und nennt danach eine Auffälligkeit zur Ausführung. Nur auf ausdrücklichen Wunsch, denn die Kamera geht an.',felder:{uebung:{type:'string',enum:['kniebeuge','liegestuetz','curl','druecken']}},pflicht:[],passt:/form-?check|zähl.*(?:beugen|stütz|curl|wiederhol|drück)|technik.*(?:prüf|schau|check)/i,tu:i=>starte(UE[i.uebung]?i.uebung:undefined)});
 SAGEN.splice(-1,0,['Formcheck',['Zähl meine Kniebeugen','Zähl meine Liegestütze','Formcheck Curls','Schau auf meine Technik','Fertig']]);
 return{zaehler,mass,starte,fertig,schluss,befehl,artVon,frage,UE,nimm:bildDa,get lauf(){return L}}})();
Object.assign(HOLO.hilf,{FORMCHECK});
