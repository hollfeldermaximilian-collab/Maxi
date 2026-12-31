/* Schachregeln und Gegner, ohne Seite: läuft in der Seite (Regeln, Anzeige) und als Text in einem Arbeiter (Rechnen), damit nichts stockt.
   Vollständig: Rochade beidseitig, en passant, Umwandlung, Schach, Matt, Patt, 50 Züge, dreimal dieselbe Stellung, zu wenig Material. Belegt durch Zählläufe über bekannte Stellungen (test/schach.js).
   Feld 0 ist a8, 63 ist h1. Figuren: PNBRQK weiß, pnbrqk schwarz, '' leer. Stand: {b:[64],w:true,r:'KQkq',e:-1,h:0,n:1}
   Der Gegner rechnet Züge voraus und zählt Material und Stellung. Er kennt keine Eröffnungsbücher und keine Endspieltafeln. */
const SCHACHREGEL=(()=>{const bau=function(){
 const START='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',weiss=f=>f!==''&&f<'a',S1=[[-1,-2],[1,-2],[-1,2],[1,2],[-2,-1],[-2,1],[2,-1],[2,1]],D1=[[-1,-1],[1,-1],[-1,1],[1,1]],G1=[[0,-1],[0,1],[-1,0],[1,0]],A1=[...D1,...G1];
 const ausFen=t=>{const[p,w,r,e,h,n]=t.split(' '),b=[];for(const c of p.replace(/\//g,''))if(/\d/.test(c))for(let i=0;i<+c;i++)b.push('');else b.push(c);return{b,w:w!=='b',r:!r||r==='-'?'':r,e:e&&e!=='-'?feldAus(e):-1,h:+h||0,n:+n||1}};
 const feldAus=s=>s.charCodeAt(0)-97+(8-+s[1])*8,name=i=>'abcdefgh'[i&7]+(8-(i>>3));
 const zuFen=s=>{let t='';for(let y=0;y<8;y++){let l=0;for(let x=0;x<8;x++){const c=s.b[y*8+x];if(c===''){l++;continue}if(l)t+=l;l=0;t+=c}if(l)t+=l;if(y<7)t+='/'}return`${t} ${s.w?'w':'b'} ${s.r||'-'} ${s.e<0?'-':name(s.e)} ${s.h} ${s.n}`};
 /* greift die Seite w das Feld an? */
 const bedroht=(b,f,w)=>{const x=f&7,y=f>>3,F=w?'PNBRQK':'pnbrqk',d=w?1:-1;for(const v of[-1,1]){const X=x+v,Y=y+d;if(X>=0&&X<8&&Y>=0&&Y<8&&b[Y*8+X]===F[0])return true}
  for(const[a,c]of S1){const X=x+a,Y=y+c;if(X>=0&&X<8&&Y>=0&&Y<8&&b[Y*8+X]===F[1])return true}for(let k=0;k<8;k++){const[a,c]=A1[k];let X=x+a,Y=y+c,n=1;while(X>=0&&X<8&&Y>=0&&Y<8){const q=b[Y*8+X];if(q!==''){if(q===F[4]||q===(k<4?F[2]:F[3])||n===1&&q===F[5])return true;break}X+=a;Y+=c;n++}}return false};
 const koenig=(b,w)=>b.indexOf(w?'K':'k'),schach=(s,w=s.w)=>bedroht(s.b,koenig(s.b,w),!w);
 /* Zug: {v:von,z:nach,f:Figur,g:geschlagen,u:Umwandlung,a:'e' en passant | 'k' kurze | 'q' lange Rochade | 'd' Doppelschritt} */
 function roh(s,nurSchlag){const b=s.b,L=[],w=s.w,eig=q=>q!==''&&weiss(q)===w,geg=q=>q!==''&&weiss(q)!==w;
  for(let v=0;v<64;v++){const f=b[v];if(f===''||weiss(f)!==w)continue;const x=v&7,y=v>>3,t=f.toLowerCase();
   if(t==='p'){const d=w?-1:1,Y=y+d,um=Y===0||Y===7,dazu=(z,g,a)=>{if(um)for(const u of'qrbn')L.push({v,z,f,g,u:w?u.toUpperCase():u,a:''});else L.push({v,z,f,g,u:'',a:a||''})};if(Y<0||Y>7)continue;
    if(b[Y*8+x]===''){if(!nurSchlag||um)dazu(Y*8+x,'');if(!nurSchlag&&y===(w?6:1)&&b[(Y+d)*8+x]==='')dazu((Y+d)*8+x,'','d')}for(const e of[-1,1]){const X=x+e;if(X<0||X>7)continue;const z=Y*8+X;if(geg(b[z]))dazu(z,b[z]);else if(z===s.e&&b[z]==='')L.push({v,z,f,g:w?'p':'P',u:'',a:'e'})}continue}
   if(t==='n'||t==='k'){for(const[a,c]of t==='n'?S1:A1){const X=x+a,Y=y+c;if(X<0||X>7||Y<0||Y>7)continue;const z=Y*8+X,q=b[z];if(eig(q)||nurSchlag&&q==='')continue;L.push({v,z,f,g:q,u:'',a:''})}
    if(t==='k'&&!nurSchlag){const R=w?56:0,T=w?'R':'r';if(v===R+4&&(s.r.includes(w?'K':'k')||s.r.includes(w?'Q':'q'))&&!bedroht(b,v,!w)){if(s.r.includes(w?'K':'k')&&b[R+7]===T&&b[R+5]===''&&b[R+6]===''&&!bedroht(b,R+5,!w)&&!bedroht(b,R+6,!w))L.push({v,z:R+6,f,g:'',u:'',a:'k'});if(s.r.includes(w?'Q':'q')&&b[R]===T&&b[R+1]===''&&b[R+2]===''&&b[R+3]===''&&!bedroht(b,R+3,!w)&&!bedroht(b,R+2,!w))L.push({v,z:R+2,f,g:'',u:'',a:'q'})}}continue}
   for(const[a,c]of t==='b'?D1:t==='r'?G1:A1){let X=x+a,Y=y+c;while(X>=0&&X<8&&Y>=0&&Y<8){const z=Y*8+X,q=b[z];if(q===''){if(!nurSchlag)L.push({v,z,f,g:'',u:'',a:''})}else{if(geg(q))L.push({v,z,f,g:q,u:'',a:''});break}X+=a;Y+=c}}}
  return L}
 const RW={0:'q',4:'kq',7:'k',56:'Q',60:'KQ',63:'K'};
 function zieh(s,z){const b=s.b.slice();b[z.v]='';b[z.z]=z.u||z.f;if(z.a==='e')b[z.z+(s.w?8:-8)]='';if(z.a==='k'){b[z.z-1]=b[z.z+1];b[z.z+1]=''}if(z.a==='q'){b[z.z+1]=b[z.z-2];b[z.z-2]=''}let r=s.r;for(const f of[z.v,z.z])if(RW[f])for(const c of RW[f])r=r.replace(c,'');return{b,w:!s.w,r,e:z.a==='d'?(z.v+z.z)/2:-1,h:z.g||z.f.toLowerCase()==='p'?0:s.h+1,n:s.n+(s.w?0:1)}}
 const zuege=(s,nurSchlag)=>roh(s,nurSchlag).filter(z=>{const n=zieh(s,z);return!bedroht(n.b,koenig(n.b,s.w),!s.w)});
 const zaehl=(s,t)=>{if(!t)return 1;const L=zuege(s);if(t===1)return L.length;let n=0;for(const z of L)n+=zaehl(zieh(s,z),t-1);return n};
 /* Stellung für die Wiederholung: en passant zählt nur, wenn es wirklich geht */
 const marke=s=>`${s.b.map(c=>c||'.').join('')}${s.w?'w':'b'}${s.r}${s.e>=0&&zuege(s).some(z=>z.a==='e')?s.e:''}`;
 function mager(b){const L=b.map((c,i)=>[c,i]).filter(([c])=>c&&!/k/i.test(c));if(!L.length)return true;if(L.length===1)return/[nb]/i.test(L[0][0]);return L.every(([c])=>/b/i.test(c))&&new Set(L.map(([,i])=>((i&7)+(i>>3))&1)).size===1}
 /* '' läuft noch, sonst matt, patt, fuenfzig, dreimal, material */
 function ende(s,marken=[]){if(!zuege(s).length)return schach(s)?'matt':'patt';if(mager(s.b))return'material';if(s.h>=100)return'fuenfzig';const m=marke(s);return marken.filter(x=>x===m).length>=3?'dreimal':''}

 /* ---- Rechnen ---- Werte in Hundertstel Bauern, Felder nach alter Schule: Mitte gut, König in der Ecke */
 const WERT={p:100,n:320,b:330,r:500,q:900,k:0},F2=t=>t.trim().split(/\s+/).map(Number),FELD={
  p:F2('0 0 0 0 0 0 0 0 50 50 50 50 50 50 50 50 10 10 20 30 30 20 10 10 5 5 10 25 25 10 5 5 0 0 0 20 20 0 0 0 5 -5 -10 0 0 -10 -5 5 5 10 10 -20 -20 10 10 5 0 0 0 0 0 0 0 0'),
  n:F2('-50 -40 -30 -30 -30 -30 -40 -50 -40 -20 0 0 0 0 -20 -40 -30 0 10 15 15 10 0 -30 -30 5 15 20 20 15 5 -30 -30 0 15 20 20 15 0 -30 -30 5 10 15 15 10 5 -30 -40 -20 0 5 5 0 -20 -40 -50 -40 -30 -30 -30 -30 -40 -50'),
  b:F2('-20 -10 -10 -10 -10 -10 -10 -20 -10 0 0 0 0 0 0 -10 -10 0 5 10 10 5 0 -10 -10 5 5 10 10 5 5 -10 -10 0 10 10 10 10 0 -10 -10 10 10 10 10 10 10 -10 -10 5 0 0 0 0 5 -10 -20 -10 -10 -10 -10 -10 -10 -20'),
  r:F2('0 0 0 0 0 0 0 0 5 10 10 10 10 10 10 5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 0 0 0 5 5 0 0 0'),
  q:F2('-20 -10 -10 -5 -5 -10 -10 -20 -10 0 0 0 0 0 0 -10 -10 0 5 5 5 5 0 -10 -5 0 5 5 5 5 0 -5 0 0 5 5 5 5 0 -5 -10 5 5 5 5 5 0 -10 -10 0 5 0 0 0 0 -10 -20 -10 -10 -5 -5 -10 -10 -20'),
  k:F2('-30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -20 -30 -30 -40 -40 -30 -30 -20 -10 -20 -20 -20 -20 -20 -20 -10 20 20 0 0 0 0 20 20 20 30 10 0 0 10 30 20'),
  e:F2('-50 -40 -30 -20 -20 -30 -40 -50 -30 -20 -10 0 0 -10 -20 -30 -30 -10 20 30 30 20 -10 -30 -30 -10 30 40 40 30 -10 -30 -30 -10 30 40 40 30 -10 -30 -30 -10 20 30 30 20 -10 -30 -30 -30 0 0 0 0 -30 -30 -50 -30 -30 -30 -30 -30 -30 -50')};
 function wert(s){let v=0,m=0;for(const c of s.b)if(c&&!/[pk]/i.test(c))m+=WERT[c.toLowerCase()];for(let i=0;i<64;i++){const c=s.b[i];if(c==='')continue;const w=weiss(c),t=c.toLowerCase(),T1=t==='k'&&m<2700?FELD.e:FELD[t];v+=(w?1:-1)*(WERT[t]+T1[w?i:i^56])}return s.w?v:-v}
 const rang=z=>(z.g?10*WERT[z.g.toLowerCase()]-WERT[z.f.toLowerCase()]/10+1e3:0)+(z.u?WERT[z.u.toLowerCase()]:0);
 /* tief: Halbzüge voraus; ms: spätestens dann ist Schluss, dann gilt die letzte fertig gerechnete Tiefe */
 function denke(s,{tief=3,ms=1500,marken=[],streu=0}={}){const bis=Date.now()+ms,ZU={};let n=0,ab=false;const zuEnde=()=>{if(!(++n&1023)&&Date.now()>bis)ab=true;return ab};
  const ruhe=(s,a,b,t)=>{if(zuEnde())return 0;const v=wert(s);if(v>=b)return b;if(v>a)a=v;if(t<=0)return a;for(const z of roh(s,true).sort((x,y)=>rang(y)-rang(x))){const q=zieh(s,z);if(bedroht(q.b,koenig(q.b,s.w),!s.w))continue;const w=-ruhe(q,-b,-a,t-1);if(ab)return 0;if(w>=b)return b;if(w>a)a=w}return a};
  const such=(s,t,a,b,ply)=>{if(zuEnde())return 0;if(s.h>=100||mager(s.b))return 0;const imS=schach(s);if(t<=0&&!imS)return ruhe(s,a,b,6);if(ply>24)return wert(s);let da=false;const k=ZU[ply],L=roh(s).sort((x,y)=>rang(y)+(k&&k.v===y.v&&k.z===y.z?900:0)-rang(x)-(k&&k.v===x.v&&k.z===x.z?900:0));for(const z of L){const q=zieh(s,z);if(bedroht(q.b,koenig(q.b,s.w),!s.w))continue;da=true;const w=-such(q,t-1,-b,-a,ply+1);if(ab)return 0;if(w>=b){if(!z.g)ZU[ply]=z;return b}if(w>a)a=w}return da?a:imS?-1e5+ply:0};
  let L=zuege(s).map(z=>({z,w:rang(z)})).sort((x,y)=>y.w-x.w),fertig=0,best=null;if(!L.length)return null;for(let t=1;t<=tief&&!ab;t++){const R=[];let a=-1e6;for(const x of L){const q=zieh(s,x.z),m=marke(q);let w=marken.filter(y=>y===m).length>=2?0:-such(q,t-1,-1e6,streu?1e6:-a,1);if(ab)break;R.push({z:x.z,w});if(w>a)a=w}if(!ab||R.length===L.length){R.sort((x,y)=>y.w-x.w);L=R;fertig=t;best=R;if(R[0].w>9e4)break}}
  best??=L;const gut=streu?best.filter(x=>x.w>=best[0].w-streu):[best[0]],x=gut[Math.floor(Math.random()*gut.length)];return{zug:x.z,wert:x.w,tief:fertig,stellungen:n}}
 return{START,ausFen,zuFen,feldAus,name,zuege,zieh,schach,ende,marke,zaehl,denke,wert,weiss,koenig}};
 return{...bau(),quelle:`(${bau})()`}})();
