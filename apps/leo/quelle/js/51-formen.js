/* Formen mit den Händen: das stehende Hologramm ziehen, eindrücken, verdrehen, strecken. Es sind immer dieselben Punkte des Schwarms, sie rücken nur; nichts Neues entsteht.
   Greifen und ziehen zieht die Stelle mit · ruhig halten drückt sie ein · zwei Hände oder zwei Finger: drehen verdreht, auseinander streckt, zusammen staucht. „Zurück“ nimmt den letzten Griff, „Wieder in Form“ alle.
   Die Griffe stehen in der Regie (js/30-regie.js, u.form), deshalb gelten Farbe, Röntgenblick, Zerlegen und „Zurück“ weiter wie sonst.
   FORMEN.forme(g,L)  Gestalt mit Griffen · FORMEN.punkt(p,L)  ein Punkt · FORMEN.an() .aus() · FORMEN.ab/mit/los(id,x,y)  ein Griff von Maus, Finger oder Hand
   Ein Griff: {art:'zieh',p,r,v} Stelle, Umkreis, Weg · {art:'dreh',w} Winkel oben und unten entgegengesetzt · {art:'streck',f,a} Faktor längs der Achse a (0 breit, 1 hoch) */
const FORMEN=(()=>{const h=HOLO,K=KERN,H=HAENDE,GRENZE=1.9;
 /* ---- Rechnen ---- */
 /* Umkreis und Mitte der Form, für Verdrehen und Strecken */
 const mitte=g=>{const O=g.orte,a=[9,9,9],b=[-9,-9,-9];for(let i=0;i<O.length;i+=33)for(let j=0;j<3;j++){const v=O[i+j];if(v<a[j])a[j]=v;if(v>b[j])b[j]=v}return{m:[0,1,2].map(j=>(a[j]+b[j])/2),w:[0,1,2].map(j=>Math.max(.05,(b[j]-a[j])/2))}};
 /* bewegt Orte und Richtungen an Ort und Stelle. N darf fehlen. */
 function griff(O,N,s,H){const n=O.length;if(s.art==='zieh'){const[x0,y0,z0]=s.p,[vx,vy,vz]=s.v,r2=s.r*s.r;for(let k=0;k<n;k+=3){const x=O[k]-x0,y=O[k+1]-y0,z=O[k+2]-z0,d=(x*x+y*y+z*z)/r2;if(d>=1)continue;const u=1-d,f=u*u;O[k]=klemm(O[k]+vx*f,-GRENZE,GRENZE);O[k+1]=klemm(O[k+1]+vy*f,-GRENZE,GRENZE);O[k+2]=klemm(O[k+2]+vz*f,-GRENZE,GRENZE);
   /* die Fläche neigt sich mit, sonst sähe eine Delle flach aus */if(H){/* in einer Vertiefung kommt weniger Licht an, sonst sähe man sie von vorn nicht */const q=N[k]*vx+N[k+1]*vy+N[k+2]*vz;if(q<0)H[k/3]*=1-.6*f*Math.min(1,-q/.22)}if(N){const c=-4*u/r2,gx=c*x,gy=c*y,gz=c*z,q=(N[k]*vx+N[k+1]*vy+N[k+2]*vz)/Math.max(.25,1+gx*vx+gy*vy+gz*vz),a=N[k]-gx*q,b=N[k+1]-gy*q,e=N[k+2]-gz*q,l=Math.hypot(a,b,e)||1;N[k]=a/l;N[k+1]=b/l;N[k+2]=e/l}}}
  else if(s.art==='dreh'){const[mx,my,mz]=s.m,hy=s.h;for(let k=0;k<n;k+=3){const w=s.w*klemm((O[k+1]-my)/hy,-1.2,1.2),c=Math.cos(w),q=Math.sin(w),x=O[k]-mx,z=O[k+2]-mz;O[k]=mx+c*x-q*z;O[k+2]=mz+q*x+c*z;if(N){const a=N[k],e=N[k+2];N[k]=c*a-q*e;N[k+2]=q*a+c*e}}}
  else if(s.art==='streck'){const F=[0,1,2].map(j=>j===s.a?s.f:1/Math.sqrt(s.f));for(let k=0;k<n;k+=3){let l=0;for(let j=0;j<3;j++){O[k+j]=s.m[j]+(O[k+j]-s.m[j])*F[j];if(N){N[k+j]/=F[j];l+=N[k+j]**2}}if(N&&l){l=Math.sqrt(l);N[k]/=l;N[k+1]/=l;N[k+2]/=l}}}}
 /* Alle Griffe außer dem letzten ändern sich nicht mehr: Ihr Ergebnis bleibt liegen, solange dieselbe Gestalt steht. */
 let liegt=null;const kopie=g=>({...g,orte:new Float32Array(g.orte),normalen:g.normalen?new Float32Array(g.normalen):g.normalen,hell:g.hell?new Float32Array(g.hell):new Float32Array(g.orte.length/3).fill(1)});
 function forme(g,L){if(!L?.length)return g;const fest=L.slice(0,-1);let v=liegt;if(!v||v.g!==g||v.L.length>fest.length||v.L.some((s,i)=>s!==fest[i]))v={g,L:[],o:g};if(v.L.length<fest.length){const o=kopie(v.o);for(const s of fest.slice(v.L.length))griff(o.orte,o.normalen,s,o.normalen&&o.hell);v={g,L:fest,o}}liegt=v;const o=kopie(v.o);griff(o.orte,o.normalen,L.at(-1),o.normalen&&o.hell);return o}
 const punkt=(p,L)=>{const O=Float32Array.from(p);for(const s of L||[])griff(O,null,s);return[O[0],O[1],O[2]]};

 /* ---- Vom Bildschirm in die Form ---- */
 const skal=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],zuK=(x,y)=>[(x-K.x)/K.r,-(y-K.y)/K.r];
 /* der Ort unter dieser Stelle des Bildschirms, auf der Ebene durch p, die zum Betrachter zeigt */
 const aufEbene=(x,y,p)=>{const n=K.strahlen([0,0])[1],[o,r]=K.strahlen(zuK(x,y)),t=(skal(p,n)-skal(o,n))/(skal(r,n)||1);return[0,1,2].map(j=>o[j]+r[j]*t)};
 /* ein Weg auf dem Bild ist in der Form kürzer, wenn sie gerade größer gezeigt wird */
 const mass=()=>{const u=REGIE.stand?.u||{};return(u.zoom?.r||1)/(u.mal||1)/(u.teile?.mal||1)};
 const liste=()=>REGIE.stand?.u.form||[],setze=L=>{const s=REGIE.stand;if(!s)return;s.u.form=L.length?L:null;REGIE.wende();h.aktiv=Date.now()};
 /* Ausgangsgestalt mit den bisherigen Griffen */
 const jetzt=()=>{const j=REGIE.koerper();return j&&forme(REGIE.grund(j),liste())};
 const weitGenug=(g,a)=>{const w=mitte(g);return klemm(1.45/Math.max(Math.abs(w.m[a])+w.w[a],.1),1,1.9)};

 /* ---- Griffe von Maus, Finger und Hand ---- */
 let auf=false,G=null,alt=0,seit=0;const da=new Map;
 const TIEF=.3,HALT=340;
 /* Umkreis nach Größe der Form; ein Griff erfasst etwa ein Viertel davon */
 function ansatz(x,y){const t=REGIE.treffe(x,y,.16);if(!t)return null;const L=liste(),g=REGIE.grund(REGIE.koerper()),n=g.normalen,k=t.i*3,sicht=K.strahlen(zuK(x,y))[1];let ein=n?[-n[k],-n[k+1],-n[k+2]]:sicht;if(skal(ein,sicht)<.2)ein=sicht;/* eingedrückt wird in die Form hinein, etwas in Blickrichtung */const e=[0,1,2].map(j=>ein[j]*.6+sicht[j]*.4),l=Math.hypot(...e)||1;return{p:punkt(t.p,L),ein:e.map(v=>v/l),L,r:.42*klemm(mitte(g).w[1],.5,1)}}
 function beginne(){if(G.los)return;G.los=true;REGIE.aendre(s=>s.u.form=[...G.L,G.s])}
 const lebt=(sofort)=>{const n=performance.now();if(!sofort&&n-alt<38)return;alt=n;setze([...G.L,G.s])};
 function ab(id,x,y){da.set(id,{x,y});if(da.size===2&&G&&(!G.los||performance.now()-G.seit<400)){/* der zweite Finger kam dazu: Es wird verdreht oder gestreckt */if(G.los)setze(G.L);const[a,b]=[...da.values()],g=jetzt();G={zwei:true,los:G.los,L:G.L,w0:Math.atan2(b.y-a.y,b.x-a.x),d0:Math.max(30,Math.hypot(a.x-b.x,a.y-b.y)),quer:Math.abs(b.x-a.x)>Math.abs(b.y-a.y),...mitte(g),max:null,g,seit:performance.now()};return true}
  if(da.size>1)return!!G;const a=ansatz(x,y);if(!a){da.delete(id);return false}G={id,x0:x,y0:y,...a,seit:performance.now(),s:null};return true}
 function zwei(winkel,f){const g=G;if(!g.s){if(Math.abs(winkel)<.16&&Math.abs(f-1)<.12)return;const a=g.quer?0:1;g.s=Math.abs(winkel)>=.16?{art:'dreh',w:0,m:g.m,h:g.w[1]}:{art:'streck',f:1,a,m:g.m};g.max=weitGenug(g.g,a)}
  g.s=g.s.art==='dreh'?{...g.s,w:klemm(-winkel*1.7,-3.2,3.2)}:{...g.s,f:klemm(f,.4,g.max)};g.los?lebt():beginne()}
 function mit(id,x,y){const q=da.get(id);if(!q||!G)return;q.x=x;q.y=y;seit=Date.now();if(G.zwei){if(da.size<2)return;const[a,b]=[...da.values()],w=Math.atan2(b.y-a.y,b.x-a.x)-G.w0;return zwei(Math.atan2(Math.sin(w),Math.cos(w)),Math.hypot(a.x-b.x,a.y-b.y)/G.d0)}
  if(id!==G.id)return;/* der zeigende Finger drückt nur ein. Sonst geht Halten in Ziehen über, sobald er sich deutlich bewegt */if(G.s?.delle&&(String(id)[0]==='z'||Math.hypot(x-G.x0,y-G.y0)<16))return;if(!G.s&&Math.hypot(x-G.x0,y-G.y0)<9)return;if(G.s?.delle)G.tief=G.s.v;const t=G.tief||[0,0,0],a=aufEbene(G.x0,G.y0,G.p),b=aufEbene(x,y,G.p),m=mass(),v=[0,1,2].map(j=>(b[j]-a[j])*m),l=Math.hypot(...v),k=l>1.1?1.1/l:1;G.s={art:'zieh',p:G.p,r:Math.max(G.r,Math.min(.75,l*.8)),v:v.map((c,j)=>c*k+t[j])};G.los?lebt():beginne()}
 /* ruhig gehalten: die Stelle gibt nach, solange gehalten wird */
 function takt(){const g=G,n=performance.now();if(!g||g.zwei||!da.size||String(g.id)[0]==='h')return;if(!g.s&&n-g.seit>HALT||g.s?.delle){const t=klemm((n-g.seit-HALT)/1300),d=TIEF*(1-(1-t)**2)*mass();if(g.s&&t>=1&&g.voll)return;g.voll=t>=1;g.s={art:'zieh',delle:1,p:g.p,r:g.r*.85,v:g.ein.map(c=>c*d)};g.los?lebt():beginne()}}
 function los(id){if(!da.delete(id))return false;const g=G;if(!g)return true;if(g.zwei&&da.size)return true;G=null;da.clear();if(g.los&&g.s)setze([...g.L,g.s]);return true}

 /* ---- An und aus ---- */
 const bleib=()=>{h.zug=zug;h.basis=h.davor;h.fest=true;h.sache={nr,form:h.jetzt.form};h.aktiv=Date.now()};
 /* ein kleiner Knopf über der Leiste, der stehen bleibt, bis fertig geformt ist */
 let knopf=null;function knopfAn(text='Fertig',tu=()=>aus()){knopf?.remove();knopf=$('app').appendChild(el('button',{id:'fertigform',type:'button'}));knopf.append(icon('haken'),text);knopf.onclick=()=>tu();const r=$('leiste').getBoundingClientRect(),b=$('buehne').getBoundingClientRect();knopf.style.top=`${Math.min(b.bottom-48,r.top-54)}px`;const k=knopf;return()=>k.remove()}
 function an(){if(!REGIE.koerper())return h.jetzt?'Eine Karte lässt sich nicht kneten. Alles mit einem Körper schon.':`Dafür muss erst ein Hologramm stehen. ${ds('Sagen Sie','Sag')} mir, was ich formen soll.`;if(B.form==='klein')holoPlatz();if(!H.steht())return'Das kann ich gerade nicht zeigen.';if(!K.seite)return`Dafür fehlt ${ds('Ihrem','deinem')} Browser die Grafikbeschleunigung.`;auf=true;seit=Date.now();h.still=true;h.zx=h.zy=h.vx=h.v=0;B.formt='';bleib();knopfAn();return`${ds('Ziehen Sie','Zieh')}, wo ${ds('Sie wollen','du willst')}. Ruhig halten drückt ein, zwei Finger verdrehen. „Zurück“ nimmt den letzten Griff.`}
 function aus(){if(!auf)return false;auf=false;G=null;da.clear();delete B.formt;h.still=!!(REGIE.stand&&(REGIE.stand.w.lupe||REGIE.stand.u.detail||REGIE.stand.w.schnitt));knopf?.remove();knopf=null;if(h.jetzt)bleib();return true}
 document.head.append(el('style',{text:'body[data-formt] :is(#buehne,#kern){cursor:grab;touch-action:none}body[data-formt] :is(#buehne,#kern):active{cursor:grabbing}#fertigform{position:fixed;left:50%;width:max-content;transform:translateX(-50%);z-index:9;display:flex;align-items:center;gap:7px;height:44px;padding:0 20px;border:0;border-radius:22px;background:#ffffff1f;color:var(--ink);font:600 15px/1 inherit;font-family:inherit;cursor:pointer}#fertigform svg{width:17px;height:17px}#fertigform:hover{background:#ffffff2e}'}));
 /* solange geformt wird, geht der Griff an die Form, nicht ans Drehen; daneben gegriffen dreht wie sonst */
 {const echt=e=>e.pointerId<900,buehne=e=>e.target.closest?.('#buehne');
  addEventListener('pointerdown',e=>{if(!auf||!echt(e)||e.button>0||!buehne(e)||!H.steht())return;if(!ab(e.pointerId,e.clientX,e.clientY))return;e.stopPropagation();h.gezogen=true;h.fass=null},true);
  addEventListener('pointermove',e=>{if(auf&&da.has(e.pointerId))mit(e.pointerId,e.clientX,e.clientY)},{capture:true,passive:true});
  const hoch=e=>{if(!da.has(e.pointerId))return;los(e.pointerId);setTimeout(()=>{if(!da.size)h.gezogen=false},40)};addEventListener('pointerup',hoch,true);addEventListener('pointercancel',hoch,true)}
 /* die Hand vor der Kamera: greifen zieht, zeigen und ruhig halten drückt ein, zwei greifende Hände verdrehen und strecken */
 H.AN.griff=z=>auf&&ab('h'+z.id,z.x,z.y);H.AN.zieht=z=>mit('h'+z.id,z.x,z.y);H.AN.los=z=>los('h'+z.id);
 {let z0=null;H.AN.zeigt=z=>{if(!auf)return false;const n=performance.now();if(!z0||z0.id!==z.id||Math.hypot(z.x-z0.x,z.y-z0.y)>26){if(z0?.an)los('z'+z0.id);z0={id:z.id,x:z.x,y:z.y,seit:n}}else if(!z0.an&&n-z0.seit>420&&!da.size)z0.an=ab('z'+z.id,z.x,z.y);return true};H.AN.zeigtNicht=()=>{if(z0?.an)los('z'+z0.id);z0=null}}
 {const a=K.nachForm;let j=null;K.nachForm=dt=>{a(dt);if(auf){K.finger=null;h.still=true;if(!REGIE.koerper()||j&&h.jetzt?.form!==j)aus();else if(Date.now()-seit>24e4)aus();else takt()}j=h.jetzt?.form||null}}

 /* ---- Mit Worten: „drück das ein“, „zieh das nach oben“, „verdreh es“, „streck es“ ---- */
 const richtung=(x,y)=>{const a=aufEbene(K.x,K.y,[0,0,0]),b=aufEbene(K.x+x*K.r,K.y-y*K.r,[0,0,0]);return[0,1,2].map(i=>b[i]-a[i])};
 function einmal1(s,satz){if(liste().length>=40)return'Noch mehr Griffe verträgt die Form nicht. „Wieder in Form“ fängt neu an.';REGIE.aendre(o=>o.u.form=[...(o.u.form||[]),s]);h.fest=true;return satz}
 function ortDazu(s){const z=DEUTEN.fuerSatz(s);if(z?.form&&(z.rege||/hier|da|dort|stelle/.test(s))){DEUTEN.punktAn(z,2200);return z}const t=REGIE.treffe(K.x,K.y,.6);return t&&{form:t,x:K.x,y:K.y}}
 function anStelle(s,f,satz){const z=ortDazu(s);if(!z)return'Dort liegt kein Punkt.';const L=liste(),a=ansatz(z.x,z.y),p=punkt(z.form.p,L),g=REGIE.grund(REGIE.koerper());return einmal1(f({p,r:.42*klemm(mitte(g).w[1],.5,1),ein:a?.ein||K.strahlen([0,0])[1]}),satz)}
 const strecke=(a,f,satz)=>{const g=jetzt(),v=f>1?Math.min(f,weitGenug(g,a)):f;return v>1&&v<1.04?'Mehr passt nicht ins Bild.':einmal1({art:'streck',a,f:v,m:mitte(g).m},satz)};
 const verdreht=()=>liste().findLast(s=>s.art==='dreh');
 const D='(?:(?:das|dies\\p{L}*|es|ihn|sie|die stelle|diese stelle|hier|da|dort)(?: (?:hier|da|dort|vorne?|oben|unten))*)',R=(t,f)=>[new RegExp(`^(?:${t})$`,'u'),f],
  SATZ=[
   R(`(?:drücke?|dell\\p{L}*|dülle?|beule?|stupse?|presse?) ${D}? ?(?:etwas |tiefer |weiter )*(?:ein|rein|hinein|nach innen)|(?:mache?|drücke?|setze?) ${D}? ?(?:da |hier )?eine? (?:delle|mulde|vertiefung)(?: ${D})?(?: (?:rein|hinein))?|${D} (?:eindrücken|eindellen|reindrücken)`,(m,s)=>anStelle(s,a=>({art:'zieh',p:a.p,r:a.r*.9,v:a.ein.map(c=>c*TIEF*.9*mass())}),'Eingedrückt.')),
   R(`(?:beule?|wölbe?|drücke?) ${D}? ?(?:aus|raus|heraus|nach außen|nach vorne?)|(?:mache?|setze?) ${D}? ?eine? (?:beule|wölbung|höcker|buckel)(?: ${D})?(?: (?:rein|hinein|drauf))?|${D} ausbeulen`,(m,s)=>anStelle(s,a=>({art:'zieh',p:a.p,r:a.r,v:a.ein.map(c=>-c*.34*mass())}),'Ausgebeult.')),
   R(`(?:ziehe?|zupfe?|zerre?|schiebe?|drücke?) ${D} (?:etwas |ein stück |weiter |noch )*(?:nach )?(oben|unten|links|rechts|hoch|runter)`,(m,s)=>{const w=m[1],v=/oben|hoch/.test(w)?[0,1]:/unten|runter/.test(w)?[0,-1]:/links/.test(w)?[-1,0]:[1,0],q=richtung(v[0]*.42,v[1]*.42).map(c=>c*mass());return anStelle(s,a=>({art:'zieh',p:a.p,r:a.r*1.15,v:q}),`Nach ${{hoch:'oben',runter:'unten'}[w]||w} gezogen.`)}),
   R('(?:verdrehe?|verwinde?|wringe?|verwringe?) (?:es|das|ihn|sie|dies)(?: (?:aus|weiter|noch weiter|stärker|nach links|nach rechts|andersherum))*|(?:drehe?) (?:es|das|ihn|sie) in sich(?: selbst)?|(?:es|das) verdrehen',(m,s)=>{const g=jetzt(),q=mitte(g),z=/links|andersherum/.test(s)?-1:/rechts/.test(s)?1:Math.sign(verdreht()?.w||1);return einmal1({art:'dreh',w:z*.9,m:q.m,h:q.w[1]},/weiter|stärker/.test(s)?'Noch weiter.':'Verdreht.')}),
   R('(?:drücke?|presse?|quetsche?) (?:es|das|ihn|sie) (?:zusammen|platt|flach)|(?:mache?) (?:es|das|ihn|sie) (?:platt|flach|flacher|platter|niedriger)|(?:stauche?|quetsche?|plätte?) (?:es|das|ihn|sie)(?: zusammen)?',()=>strecke(1,.66,'Gestaucht.')),
   R('(?:ziehe?) (?:es|das|ihn|sie) (?:in die länge|lang|in die höhe)|(?:strecke?|dehne?|längere?|verlängere?) (?:es|das|ihn|sie)|(?:mache?|ziehe?) (?:es|das|ihn|sie) (?:etwas |noch |viel )*(?:länger|höher|gestreckter)',()=>strecke(1,1.35,'Gestreckt.')),
   R('(?:mache?|ziehe?) (?:es|das|ihn|sie) (?:etwas |noch |viel )*(breiter|schmaler|schmäler|dünner|in die breite)',m=>/breit/.test(m[1])?strecke(0,1.35,'Breiter.'):strecke(0,.72,'Schmaler.')),
   R('(?:wieder |zurück )?in (?:die alte )?form(?: bringen)?|(?:bringe?|ziehe?|mache?) (?:es|das|ihn|sie) wieder (?:in form|glatt|gerade)|(?:die )?(?:dellen?|beulen?|verformung(?:en)?|griffe?|knete?) (?:weg|raus|zurücknehmen|entfernen)|wieder (?:glatt|gerade)',()=>{if(!liste().length)return undefined;REGIE.aendre(o=>o.u.form=null);return'Wieder in Form.'})],
  AN=/^(?:(?:ich (?:will|möchte|würde gern\p{L}*)|lass mich|kann ich|darf ich) )?(?:(?:es|das|ihn|sie|das hologramm|hologramm|selbst|selber|mal) )*(?:(mit den händen|mit meinen händen|mit der hand|von hand) )?(?:(?:es|das) )?(?:kneten|umformen|verformen|selbst formen|formen|modellieren)$|^(?:knet|form)(?:modus|en an)?(?: an| ein)?$|^(?:knete|kneten)(?: an| ein)?$/u,AUS=/^(?:(?:ich bin|bin|so|gut|ok|okay) )*fertig(?: (?:mit (?:formen|kneten)|geformt))?$|^(?:formen|kneten|knete|formmodus|knetmodus) (?:aus|beenden|fertig|ende)$/u,FUELL=/(?<!\p{L})(?:mal|bitte|doch|jetzt|einfach|leo|kurz|eben|gern|gerne|nochmal)(?!\p{L})/gu;
 function befehl(t){if(typeof t!=='string'||t.length>80||/\?\s*$/.test(t)&&!/kann|darf/i.test(t))return;const s=(' '+schlicht(t)+' ').replace(FUELL,' ').replace(/\s+/g,' ').trim().replace(/^(?:(?:und|okay|ok|so|kannst du|könntest du) )+/u,'');let m;if(auf&&AUS.test(s)){aus();return liste().length?'So bleibt es. „Wieder in Form“ stellt es her.':'Gut.'}
  if((m=s.match(AN))&&(h.jetzt||/knet|verform|umform/.test(s))){const r=an();if(!auf||!/händen|hand/.test(m[1]||''))return r;return H.an({hand:1}).then(x=>x==='ok'?`${ds('Greifen Sie zu und ziehen Sie','Greif zu und zieh')}. Zeigen und halten drückt ein, zwei Hände verdrehen.`:`${x} ${r}`)}
  if(!REGIE.koerper())return;for(const[re,f]of SATZ){const m=s.match(re);if(m){const r=f(m,s);if(r!==undefined)return r}}}
 REGELN.unshift([/^.{4,80}$/s,(m,t)=>{try{return befehl(t)}catch(e){console.warn('Formen: '+e.message)}}]);vornAn++;
 SAGEN.splice(-1,0,['Mit den Händen formen',['Lass mich das kneten','Drück das ein (dabei darauf zeigen)','Zieh das nach oben','Verdreh es','Wieder in Form']]);
 return{forme,punkt,an,aus,knopfAn,ab,mit,los,befehl,liste,get auf(){return auf},get griff(){return G}}})();
Object.assign(HOLO.hilf,{FORMEN});
