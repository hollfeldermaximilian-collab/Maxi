/* Die kleine Weltkugel: Steht in der Mitte gerade etwas, mit dem der Nutzer arbeitet, bleibt es stehen, und oben dreht sich klein die Erde aus Punkten, solange er wirklich länger rechnet. */
const DENKKUGEL=(()=>{const G=44;let c=null,x=null,P=null,an=false,lauf1=0,w=.4;
 const bau=()=>{c=el('canvas',{id:'denkkugel',role:'img','aria-label':'L.E.O. denkt nach'});const d=Math.min(3,devicePixelRatio||1);c.width=c.height=G*d;c.style.cssText=`width:${G}px;height:${G}px;opacity:0;transition:opacity .35s;pointer-events:none`;$('mitte').prepend(c);x=c.getContext('2d');x.scale(d,d);
  /* gleichmäßig über das Land verteilte Punkte, dazu ein Hauch Meer, damit man die Kugel sieht */
  const E0=HOLOBAU.ERDE(),nimm=(L,n)=>Array.from({length:n},(_,i)=>HOLOBAU.aufKugel(...L[Math.floor(i*L.length/n)]));P=[...nimm(E0.L,520).map(p=>[...p,1]),...nimm(E0.O,150).map(p=>[...p,.3])]};
 const male=()=>{x.clearRect(0,0,G,G);const s=Math.sin(w),k=Math.cos(w),n=Math.sin(.3),m=Math.cos(.3),r=G/2-3;for(const[a,b,z,h]of P){const X=a*k+z*s,z1=z*k-a*s,Y=b*m-z1*n,Z=b*n+z1*m;if(Z<-.15)continue;const v=(Z+.15)/1.15;x.globalAlpha=h*(.16+.84*v);x.fillStyle=v>.72?'#DBF4FF':'#65B7FF';const g=.55+.5*v;x.fillRect(G/2+X*r-g/2,G/2-Y*r-g/2,g,g)}x.globalAlpha=1};
 const schritt=()=>{lauf1=0;if(!an)return;if(!document.hidden){if(!ruhig)w+=.035;male()}lauf1=setTimeout(schritt,ruhig?1e3:55)};
 /* weg heißt ganz weg: kein Platz neben der Anzeige, kein Rechnen */
 function zeig(a){if(a===an)return;an=a;if(a){if(!c)bau();c.hidden=false;male();requestAnimationFrame(()=>{if(an)c.style.opacity=1});clearTimeout(lauf1);schritt()}else{c.style.opacity=0;setTimeout(()=>{if(!an)c.hidden=true},360)}}
 const takt=()=>{const f=HOLO.jetzt?.form;zeig(denktLange()&&!WK.art&&(!!MOODBOARD.jetzt||!!f&&!/^(?:denkt|suche|wirbel)$/.test(f)))};
 beimStart(()=>setInterval(takt,200));return{get an(){return an}}})();
