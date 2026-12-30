/* Muskelgruppen als flache Tafel: vorn und hinten, aus Kurven gezeichnet. Das ist ein Schema wie in einem Trainingsbuch, kein Körper und keine Person, und so heißt es auch in der Szene.
   Die Umrisse sind für L.E.O. selbst gezeichnet: Höhe 100, x von der Körpermitte nach außen, gespiegelt für die andere Seite. Welche Muskeln eine Übung fordert, ist allgemeines Trainingswissen (MUSKELN bei Übungen: haupt zuerst, dann mit).
   KOERPER.zeig({titel,werte:{gruppe:0…1},text,…}) stellt die Tafel, KOERPER.uebung(name) → {name,haupt,mit} oder null */
const KOERPER=(()=>{
 const D=DIAGRAMM,{linie,wolke}=SIMU.bau,{F}=D,
  /* halber Umriss vom Scheitel bis zum Schritt */
  UMRISS=[[0,0],[2.6,.3],[4.5,1.8],[5.2,4.4],[5.25,7],[4.7,9.6],[3.6,12],[3.05,13.2],[3.05,15],[3.5,16.4],[5.6,17.7],[8.8,18.9],[11.6,19.7],[13.8,21.4],[15,24.4],[15.5,28.4],[16.1,32.4],[16.6,36],[17.3,39.2],[18.7,42.6],[19.7,46.6],[20.4,50.6],[21,53.8],[22.1,55.8],[23,58.6],[23,61.4],[22.4,63.8],[21.4,64.3],[20.6,63],[20.1,61],[19.5,60.3],[18.8,60.6],[18.5,59],[18.7,56.6],[18.5,54.6],[17.3,51],[15.8,46.6],[14.5,42.6],[13.7,39.4],[12.9,35.8],[12.1,32],[11.6,29.6],[11.3,31.6],[10.8,35],[9.9,38.8],[9.3,41.8],[9.4,44.4],[10.1,47.4],[10.9,50.4],[11.5,54],[11.8,58.4],[11.6,63.2],[10.9,68.2],[9.9,72.6],[9.2,75.4],[9,77.6],[9.5,80.6],[9.5,84.6],[8.7,89],[7.7,92.8],[7.4,95],[8.2,97],[9.3,98.6],[8.9,99.8],[7,100],[5.4,99.6],[4.6,98],[4.7,95.6],[4.9,93],[4.6,89],[3.9,84.8],[3.8,80.8],[4.4,77.4],[4.3,75],[3.8,71],[2.8,65.4],[1.6,58.8],[.8,54.4],[0,53.6]],
  VORN={schultern:[[[9.5,20.5],[11.8,20.6],[13.7,22.3],[14.6,25],[14.8,28.2],[14.2,30.6],[13,28.4],[11.8,25.4],[10.4,22.8]]],brust:[[[.5,23],[3.6,21.9],[7.6,21.9],[9.9,23.3],[11.4,26.4],[11,29.2],[9,31.3],[5.8,32.2],[2.4,31.6],[.5,30.3]]],bizeps:[[[12.6,31.6],[13.8,31],[15,32.6],[15.7,35.4],[15.7,38],[14.9,39.2],[13.9,37.2],[13.1,34.4]]],unterarme:[[[14.8,40.6],[16.4,39.8],[17.9,42.2],[18.9,46],[19.7,50.2],[20.1,53.2],[19.1,53.4],[17.7,50],[16.3,46],[15.2,43]]],bauch:[[[.5,33.2],[4.4,33.4],[4.5,36],[.5,36.2]],[[.5,37],[4.5,36.8],[4.5,39.7],[.5,39.9]],[[.5,40.7],[4.4,40.5],[4.3,43.5],[.5,43.7]],[[.5,44.5],[4.2,44.3],[3.6,47.6],[2.2,50.6],[.5,51.8]]],seite:[[[5.5,33.7],[8,32.8],[9.9,31.8],[10,35.2],[9,39],[8.4,42],[8.6,45],[9.2,47.8],[7.4,48.6],[5.6,46.8],[5.1,42.6],[5.3,38]]],
   oberschenkelvorn:[[[8,51.8],[10.3,52.8],[11,57.4],[10.8,63],[9.9,68.6],[8.8,72.4],[8,69.6],[7.8,64],[7.8,58]],[[4.4,54.8],[6.9,53],[7.2,58.6],[7.2,65],[6.7,70.6],[5.7,69.6],[4.8,64],[4.2,59]],[[3.4,62.4],[4.4,66],[5.3,70.8],[5.6,73.6],[4.7,73.6],[4,70],[3.3,65.8]]],adduktoren:[[[1.3,55.4],[3.8,55.2],[3.7,58.6],[3.2,61.4],[2.4,60.2],[1.7,57.8]]],schienbein:[[[6.7,78.6],[8.5,78.8],[8.9,82.6],[8.2,87.4],[7.2,91.4],[6.4,91.6],[6.3,86],[6.3,81.4]]],waden:[[[4.5,79.6],[5.5,79.8],[5.6,84.2],[5.4,88.6],[4.9,90],[4.4,85.6],[4.2,82]]]},
  HINTEN={trapez:[[[.5,15.4],[2.4,15.4],[3.6,17.4],[7.6,19.2],[9.8,20.3],[6.8,21.8],[4.4,24.6],[2.5,30],[.5,35]]],schultern:[[[8.2,21.8],[10.8,20.5],[13.4,21.6],[14.6,24.8],[14.9,28.2],[13.9,30.2],[12.2,27.4],[10.6,24.4]]],ruecken:[[[4.2,26.2],[5.8,23.6],[7.6,22.8],[9.8,25],[11,28],[11,31.8],[10.2,36],[8.6,39.8],[5.6,42.4],[2,43.4],[1.9,38.6],[3,32]]],trizeps:[[[12.6,30.8],[14.2,31],[15.4,33.2],[16.1,36.4],[16,38.8],[14.9,38.8],[14,37],[13.2,34.2]]],unterarme:[[[14.8,40.6],[16.4,39.8],[17.9,42.2],[18.9,46],[19.7,50.2],[20.1,53.2],[19.1,53.4],[17.7,50],[16.3,46],[15.2,43]]],unterruecken:[[[.5,44.4],[3.4,44.2],[6.6,42.8],[8.2,43.4],[7.8,46.2],[4.6,47.8],[2,49.4],[.5,49.8]]],gesaess:[[[.5,51],[3,49.4],[6.4,47.6],[9.2,48.6],[10.5,51.6],[10.4,55.6],[8,58.2],[4.6,58.6],[2.4,57],[1.3,54.6],[.5,52.8]]],
   oberschenkelhinten:[[[6.6,60.2],[10.2,58.6],[10.9,62.4],[10.2,68],[8.9,73.2],[7.7,71.4],[6.8,66]],[[2.4,60.2],[5.8,60.4],[6,66],[5.7,71.4],[4.9,74.2],[4.2,71],[3.3,65.6]]],waden:[[[6.8,76.8],[8.7,77.4],[9.1,81],[8.9,84.8],[7.8,87.6],[6.9,86],[6.6,81.2]],[[4.8,76.8],[6,76.8],[6.1,81.2],[5.9,86.2],[5,87.6],[4.2,84.6],[4.1,80.6]]]},
  NAMEN={schultern:'Schultern',brust:'Brust',bizeps:'Bizeps',trizeps:'Trizeps',unterarme:'Unterarme',bauch:'Bauch',seite:'Seitlicher Bauch',oberschenkelvorn:'Schenkel vorn',oberschenkelhinten:'Schenkel hinten',adduktoren:'Schenkel innen',schienbein:'Schienbein',waden:'Waden',trapez:'Nacken',ruecken:'Rücken',unterruecken:'Unterer Rücken',gesaess:'Gesäß'},
  /* Mitte der Beschriftung: vorn stehen die Namen links, hinten rechts, damit nichts über den Muskeln liegt */
  NAMENORT={v:{schultern:24,brust:28,bizeps:35,unterarme:46,bauch:40,seite:44,adduktoren:57,oberschenkelvorn:64,waden:82,schienbein:87},h:{trapez:19,schultern:24.5,ruecken:31,trizeps:35.5,unterruecken:44,unterarme:48.5,gesaess:54,oberschenkelhinten:65,waden:82}};
 /* Übungen: haupt | mit */
 const U0=`kniebeuge,kniebeugen,squat,squats=oberschenkelvorn gesaess|oberschenkelhinten adduktoren unterruecken waden
ausfallschritt,ausfallschritte,lunges=oberschenkelvorn gesaess|oberschenkelhinten adduktoren waden
beinpresse=oberschenkelvorn gesaess|oberschenkelhinten
beinstrecker=oberschenkelvorn|
beinbeuger=oberschenkelhinten|waden
kreuzheben=oberschenkelhinten gesaess unterruecken|ruecken trapez oberschenkelvorn unterarme
hüftheben,hip thrust,hip thrusts,beckenheben,brücke=gesaess|oberschenkelhinten unterruecken
wadenheben=waden|
bankdrücken=brust trizeps|schultern
liegestütz,liegestütze,liegestützen,push-ups,pushups=brust trizeps|schultern bauch
dips=trizeps brust|schultern
schulterdrücken,überkopfdrücken,military press=schultern trizeps|trapez
seitheben=schultern|trapez
klimmzug,klimmzüge,klimmzügen=ruecken bizeps|unterarme schultern trapez
rudern,langhantelrudern,kabelrudern=ruecken|bizeps schultern trapez
latzug,latziehen=ruecken|bizeps
butterfly,flys=brust|schultern
bizepscurl,bizepscurls,curls,curl=bizeps|unterarme
trizepsdrücken=trizeps|
plank,planks,unterarmstütz=bauch seite|schultern unterruecken gesaess
seitstütz,side plank=seite|bauch schultern
sit-up,sit-ups,situps,crunch,crunches=bauch|seite
beinheben=bauch|seite
russian twist,russian twists=seite bauch|
rückenstrecker,superman,hyperextensions=unterruecken gesaess|oberschenkelhinten
burpee,burpees=oberschenkelvorn brust|schultern trizeps bauch gesaess waden
mountain climber,mountain climbers,bergsteiger=bauch|schultern oberschenkelvorn seite
hampelmann,hampelmänner,seilspringen=waden|oberschenkelvorn schultern
laufen,joggen,lauf,rennen=oberschenkelvorn oberschenkelhinten waden|gesaess schienbein
radfahren,rad,fahrrad,radeln,rennrad=oberschenkelvorn gesaess|oberschenkelhinten waden
schwimmen,kraulen=ruecken schultern|trizeps brust bauch
rudergerät=ruecken oberschenkelvorn|gesaess bizeps unterarme unterruecken
wandern,spazieren,gehen,walken=oberschenkelvorn waden|gesaess schienbein
treppensteigen=oberschenkelvorn gesaess|waden
klettern,bouldern=unterarme ruecken|bizeps schultern bauch
boxen=schultern bauch|trizeps seite waden
skilanglauf,langlauf=ruecken oberschenkelvorn|trizeps gesaess waden`,UEB=U0.split('\n').map(z=>{const[n,m]=z.split('='),[h,b]=m.split('|');return{namen:n.split(','),name:n.split(',')[0],haupt:h.split(' ').filter(Boolean),mit:b.split(' ').filter(Boolean)}});
 const gross=t=>t.charAt(0).toUpperCase()+t.slice(1),uebung=n=>{const s=String(n??'').toLowerCase().trim().replace(/^(?:der|die|das|den|dem|einer|einem|eine|einen|ein) /,'');const u=UEB.find(u=>u.namen.includes(s))||UEB.find(u=>u.namen.some(x=>x.length>4&&new RegExp(`(?<!\\p{L})${x}(?!\\p{L})`,'u').test(s)));return u?{...u,name:gross((u.namen.includes(s)?s:u.name).replace(/^(klimmzüge|liegestütze)n$/,'$1'))}:null},gruppeVon=w=>{const s=String(w??'').toLowerCase();return/schulter/.test(s)?'schultern':/brust/.test(s)?'brust':/bizeps/.test(s)?'bizeps':/trizeps/.test(s)?'trizeps':/unterarm/.test(s)?'unterarme':/seitlich|schräg/.test(s)?'seite':/bauch|core|rumpf/.test(s)?'bauch':/unter\w* rücken|rückenstrecker/.test(s)?'unterruecken':/nacken|trapez/.test(s)?'trapez':/rücken|lat\b/.test(s)?'ruecken':/gesäß|po(?!\p{L})|hintern/u.test(s)?'gesaess':/wade/.test(s)?'waden':/schienbein/.test(s)?'schienbein':/innenseite|adduktor/.test(s)?'adduktoren':/hinten|beinbeuger/.test(s)?'oberschenkelhinten':/schenkel|bein|quadrizeps/.test(s)?'oberschenkelvorn':null},fuer=g=>UEB.filter(u=>u.haupt.includes(g)).map(u=>gross(u.name));

 /* ---- Kurven und Flächen ---- */
 const kurve=(P,n=5,zu=true)=>{const O=[],m=P.length;for(let i=0;i<(zu?m:m-1);i++){const g=k=>zu?P[(k+m)%m]:P[Math.max(0,Math.min(m-1,k))],[a,b,c,d]=[g(i-1),g(i),g(i+1),g(i+2)];for(let k=0;k<n;k++){const t=k/n,t2=t*t,t3=t2*t;O.push([0,1].map(j=>.5*(2*b[j]+(c[j]-a[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t2+(3*b[j]-a[j]-3*c[j]+d[j])*t3)))}}O.push(zu?O[0]:P[m-1]);return O},spiegel=P=>P.map(([x,y])=>[-x,y]),
  halb=kurve(UMRISS,4,false),rumpf=[...halb,...spiegel(halb).reverse()];
 const FORMEN={v:{},h:{}};for(const[s,Q]of[['v',VORN],['h',HINTEN]])for(const[g,L]of Object.entries(Q))FORMEN[s][g]=L.flatMap(P=>{const k=kurve(P);return[k,spiegel(k)]});
 /* Fläche aus waagerechten Streifen: gilt für jede Form, auch mit Einbuchtung */
 function streifen(L,h=.5){const Z=[];for(const P of L){const y0=Math.min(...P.map(p=>p[1])),y1=Math.max(...P.map(p=>p[1]));for(let y=y0+h/2;y<y1;y+=h){const X=[];for(let i=0;i<P.length-1;i++){const[a,b]=[P[i],P[i+1]];if((a[1]<=y)!==(b[1]<=y))X.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]))}X.sort((a,b)=>a-b);for(let i=0;i+1<X.length;i+=2)if(X[i+1]>X[i])Z.push([X[i],X[i+1],y])}}const S=[0];for(const z of Z)S.push(S.at(-1)+z[1]-z[0]);return{Z,S,h,fl:S.at(-1)*h}}
 const FL={r:streifen([rumpf])};for(const s of['v','h'])for(const g in FORMEN[s])FL[s+g]=streifen(FORMEN[s][g]);
 /* ort(x,y) ist eine reine Verschiebung mit Maßstab k; wolke liest jeden Ort sofort aus, darum genügt ein gemeinsamer Zettel */
 const zettel=[0,0,0],fuell=(f,ort,k,o)=>{const n=f.Z.length,G=f.S[n],[ox,oy]=ort(0,0),x0=Float64Array.from(f.Z,z=>z[0]),b0=Float64Array.from(f.Z,z=>z[1]-z[0]),y0=Float64Array.from(f.Z,z=>z[2]),S1=Float64Array.from(f.S),h=f.h,wo=new Uint16Array(1025);for(let i=0,j=0;i<=1024;i++){while(j<n-1&&f.S[j+1]<i/1024*G)j++;wo[i]=j}return wolke(f.fl*k*k,(a,b)=>{const s=a*G;let j=wo[a*1024|0];while(j<n-1&&S1[j+1]<s)j++;const d=s-S1[j];zettel[0]=ox+(x0[j]+(d<b0[j]?d:b0[j]))*k;zettel[1]=oy-(y0[j]+(b-.5)*h)*k;return zettel},o)};

 /* ---- Szene ---- */
 /* werte: Gruppe → 0…1 (Helligkeit), farbe optional je Gruppe; zeilen(g) füllt die Tafel beim Antippen */
 function zeig({titel,werte={},farben={},text,zeilen,tafel,name,knoepfe,legende,unter={},herkunft='lehrmodell'}){const Z=[],G={},da=g=>werte[g]>0,wahl=[],AN=[.97,.62,.24];
  const lege=M=>{const h=M.o-M.u-M.px(M.eng?22:34),/* quer am Handy ist neben den Tafeln kein Platz für Namen: dort nennt sie das Antippen */k=Math.min(h/100,(M.x*2-M.px(M.flach?16:M.eng?168:224))/(M.flach?98:96)),b=24.5*k+M.px(M.eng?2:8);Object.assign(G,{k,b,y0:(M.o+M.u)/2+50*k+M.px(M.eng?6:9)});G.ort=(s,x,y)=>[(s==='v'?-b:b)+x*k,G.y0-y*k,0]};
  const S={name:name||'das Muskelschema',thema:/muskel|training|übung|regeneration|erholung|körper|brust|bauch|rücken|schulter|bein|arm|wade|gesäß|vorn|hinten/i,ziele:Z,stand:{w:-1},
   male(s,M){lege(M);wahl.length=0;const P=[],{k,ort}=G;for(const q of['v','h']){P.push(fuell(FL.r,(x,y)=>ort(q,x,y),k,{farbe:F.blau,dicht:.9,hell:.13}),linie(rumpf.map(p=>ort(q,...p)),{b:.85,farbe:F.blau,hell:.75,dicht:7}));for(const g in FORMEN[q]){const i=wahl.length,an=s.w<0?1:wahlG(s.w)===g?1.35:.35,v=da(g)?klemm(werte[g]):0,c=farben[g]?F[farben[g]]:D.misch([.55,.2,.05],AN,v**.7);wahl.push([q,g]);P.push(fuell(FL[q+g],(x,y)=>ort(q,x,y),k,{farbe:v?c:F.blau,dicht:v?2.2:.7,hell:v?(.42+.7*v)*an:.17*Math.max(.6,an)}),linie(FORMEN[q][g].map(L=>L.map(p=>ort(q,...p))),{b:v?.75:.5,farbe:v?D.misch(c,F.hell,.25):F.blau,hell:v?(.6+.5*v)*an:.36*Math.max(.6,an),dicht:6}));const m=FORMEN[q][g].filter((_,j)=>j%2===0).flat(),mx=m.reduce((a,p)=>a+p[0],0)/m.length,my=m.reduce((a,p)=>a+p[1],0)/m.length;for(const v0 of[1,-1])Z.push({p:ort(q,mx*v0,my),nah:Math.max(.05,3.4*k),i,tu:()=>{const e=SIMU.jetzt;if(e)SIMU.neu({w:e.stand.w===i?-1:i})}})}}return P},
   schilder(t,s,M){if(!G.k)lege(M);const L=[],g0=M.eng?10.5:11.5,al=w=>wahlG(w);const w=s.w>=0?al(s.w):null;L.push(D.schrift(M,-G.b,G.y0-100*G.k-M.px(11),'vorn'),D.schrift(M,G.b,G.y0-100*G.k-M.px(11),'hinten'));for(const q of['v','h']){const O=NAMENORT[q];let y0=-1e9;for(const g of Object.keys(O).sort((a,b)=>O[a]-O[b])){const an=w?g===w:!M.flach&&da(g)&&!(q==='h'&&['schultern','unterarme'].includes(g)),ks=q==='v'?-1:1,rand=[...FORMEN[q][g]].flat().reduce((a,p)=>Math.abs(p[0])>a?Math.abs(p[0]):a,0),y=an?Math.max(O[g],y0+(unter[g]?2.6:1.5)*g0/(G.k*M.r)):O[g];if(an)y0=y;const zl=an?NAMEN[g]+(unter[g]?'\n'+unter[g]:''):'',x=ks*(G.b+(Math.max(rand,y>30&&y<70?23:11)+2.5)*G.k+M.px(5)),b=D.mess(zl||'x',g0)/M.r;L.push({text:zl,p:[ks<0?Math.max(-M.x+b/2,x-b/2):Math.min(M.x-b/2,x+b/2),G.y0-y*G.k,0],mitte:1,klein:1})}}return L},
   tafel(s){const g=s.w>=0?wahlG(s.w):null;if(g)return{titel:NAMEN[g],text:'',zeilen:zeilen?.(g)||[['Übungen',fuer(g).slice(0,6).join(', ')||'nicht verfügbar']],knoepfe:[{text:'Alle Gruppen',tu:()=>SIMU.neu({w:-1})}]};return{text:text||'',legende,knoepfe,...(tafel?.()||{})}}};
  const wahlG=i=>wahl[i]?.[1];return D.stelle({titel:titel||'Muskelgruppen',herkunft},S)}
 function zeigUebung(u){const W=Object.fromEntries([...u.haupt.map(g=>[g,1]),...u.mit.map(g=>[g,.34])]);return zeig({titel:u.name,name:`die Muskeln bei ${u.name}`,werte:W,text:'Schema, keine Anatomiezeichnung.',legende:[{farbe:'#F79E3D',text:'arbeitet hauptsächlich'},{farbe:'#8A5320',text:'hilft mit'}],zeilen:g=>[['Bei dieser Übung',u.haupt.includes(g)?'Hauptarbeit':u.mit.includes(g)?'hilft mit':'kaum beteiligt'],['Weitere Übungen',fuer(g).filter(n=>n!==u.name).slice(0,6).join(', ')||'nicht verfügbar']],tafel:()=>({zeilen:[['Hauptarbeit',u.haupt.map(g=>NAMEN[g]).join(', ')],['Hilft mit',u.mit.map(g=>NAMEN[g]).join(', ')||'niemand']]}),knoepfe:[{text:'Bild der Übung',tu:()=>frage(`Zeig mir ein Bild von ${u.name}`)}]})}
 return{zeig,zeigUebung,uebung,gruppeVon,fuer,NAMEN,UEB,streifen,kurve,rumpf,FORMEN}})();
