/* Gemeinsamer Prüfer für alles, was SZENE in die Mitte und auf die Tafel stellt. Der Inhalt kommt oft von Claude oder aus dem Netz: Hier bleiben nur bekannte Felder in der richtigen Art, Zahlen in ihrem Bereich, Texte in ihrer Länge, nie HTML, nie Skript, nur https-Adressen.
   PRUEFER.szene(d) → true, wenn sie gezeigt werden darf; berichtigt d an Ort und Stelle · .tafel(o) → geprüfte Tafel · .schild(m) → geprüftes Schild oder null · .gestalt(g) → geprüfte Punkte · .text(t,n) */
const PRUEFER=(()=>{
 const TAGS=/<\/?(?:!doctype|html|head|body|script|style|iframe|frame|object|embed|link|meta|base|form|input|button|img|image|svg|math|video|audio|source|template|a|b|i|u|p|br|hr|em|strong|small|div|span|ul|ol|li|table|tr|td|th|h[1-6]|pre|code)(?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*\s*\/?>/gi,
  text=(t,n=200)=>{t=String(t??'').replace(/<(script|style|iframe|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi,' ').replace(TAGS,' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g,'').replace(/[ \t]{2,}/g,' ').trim();return t.length>n?t.slice(0,n-1).trimEnd()+'…':t},
  farbe=f=>typeof f==='string'&&/^(?:#[\da-f]{3,8}|rgba?\([\d\s.,%/]+\)|var\(--[\w-]+\)|[a-z]{3,20})$/i.test(f.trim())?f.trim():undefined,
  /* [kleinster, größter Wert]; was keine Zahl ist, fällt weg, dann gilt die Vorgabe */ZAHL={start:[-10,10],neig:[-1.6,1.6],pendel:[0,4],dreht:[-6,6],hz:[1,60],tempo:[0,20],ton:[0,4]},/* name liest auch die Bildschirmvorlesung: bei Listen stehen alle Einträge darin */TEXT={name:900,wert:60,zeile:200},FUNKTION=['bau','lebt'],NIE=/^(?:html|innerHTML|outerHTML|srcdoc|script|skript|css|style|on[a-z]+)$/i;
 function szene(d){if(!d||typeof d!=='object'||typeof d.bau!=='function')return false;
  for(const k of Object.keys(d))if(NIE.test(k)&&typeof d[k]!=='function')delete d[k];for(const k of FUNKTION)if(d[k]!=null&&typeof d[k]!=='function')delete d[k];
  for(const[k,[a,b]]of Object.entries(ZAHL))if(d[k]!=null){const z=+d[k];if(typeof d[k]==='object'||!isFinite(z))delete d[k];else if(z<a||z>b)d[k]=klemm(z,a,b)}
  for(const[k,n]of Object.entries(TEXT))if(d[k]!=null){if(typeof d[k]==='object')delete d[k];else{const t=text(d[k],n);if(t!==d[k])d[k]=t}}
  if(d.schilder!=null&&typeof d.schilder!=='function'&&!Array.isArray(d.schilder))delete d.schilder;if(d.regler!=null&&!regler(d.regler))delete d.regler;if(d.tafel!=null&&!/^(?:object|function)$/.test(typeof d.tafel))delete d.tafel;return true}
 const regler=r=>{if(typeof r!=='object')return false;const a=+(r.von??0),b=+(r.bis??100);return isFinite(a)&&isFinite(b)&&a!==b&&(r.an==null||typeof r.an==='function')&&(r.text==null||typeof r.text==='function')};
 const schild=m=>{if(!m||typeof m!=='object'||Array.isArray(m.p)&&!m.p.every(v=>isFinite(v)))return null;const o={...m,text:text(m.text,80)};if(m.ton!=null){const f=farbe(m.ton);if(f)o.ton=f;else delete o.ton}return o};
 const zelle=(z,n)=>z==null||z===''||typeof z==='number'?z:text(z,n),feldT=(l,n,f)=>Array.isArray(l)?l.filter(Boolean).slice(0,n).map(f).filter(Boolean):undefined;
 const tafel=(o={})=>({titel:text(o.titel,90),zeichen:/^[a-z][a-z0-9]{0,20}$/i.test(o.zeichen||'')?o.zeichen:undefined,text:o.text==null||o.text===''?o.text:text(o.text,4000),stand:o.stand==null?o.stand:text(o.stand,80),
  zeilen:feldT(o.zeilen,40,z=>Array.isArray(z)?[text(z[0],80),zelle(z[1],600)]:null),punkte:feldT(o.punkte,12,p=>text(p,600)),legende:feldT(o.legende,12,l=>({farbe:farbe(l.farbe)||'#72d0ff',text:text(l.text,120)})),
  tabelle:Array.isArray(o.tabelle)?Object.assign(o.tabelle.slice(0,14).filter(Array.isArray).map(r=>r.slice(0,8).map(z=>zelle(z,160))),o.tabelle.wort?{wort:o.tabelle.wort}:{}):undefined,
  quellen:feldT(o.quellen,8,q=>{try{const u=new URL(q.url);return u.protocol==='https:'&&!u.username?{...q,url:u.href,titel:q.titel==null?q.titel:text(q.titel,120)}:null}catch{return null}}),knoepfe:feldT(o.knoepfe,5,b=>typeof b.tu==='function'?{...b,text:text(b.text,60)}:null)});
 /* Punkte ohne gültigen Ort rücken in die Mitte und leuchten nicht, sonst bliebe das Bild leer */
 const gestalt=g=>{const O=g?.orte;if(!O?.length||O.length%3)return null;let n=0;for(let i=0;i<O.length;i+=3){const a=O[i]+O[i+1]+O[i+2];if(a-a!==0){O[i]=O[i+1]=O[i+2]=0;if(g.hell)g.hell[i/3]=0;n++}}return n*3===O.length?null:g};
 return{szene,tafel,schild,gestalt,text,farbe}})();
