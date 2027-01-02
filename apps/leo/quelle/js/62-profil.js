/* Das persönliche Profil: Wer L.E.O. mit seinem Kennwort heruntergeladen hat, gibt es einmal ein, und er weiß, wen er vor sich hat.
   Öffentlich liegt es nur verschlüsselt (profil/profil.leo, Aufbau in profil/kiste.py). Die App holt und öffnet es auf dem Gerät (profil.oeffnen); das Kennwort wird nirgends behalten.
   Danach sind es gewöhnliche Angaben: in „Über Sie“, im Gedächtnis und bei den Projekten, einzeln zu ändern und zu löschen. Das Neuere gilt: Was nach dem Stand des Profils gesagt oder eingetragen wurde, bleibt. Gelöschtes kommt nicht wieder.
   Form: {v:1,stand,felder:{name,alter,ort,land,umstaende,interessen},wissen:[{t,u:1 unsicher,f:'umstaende' nur solange das Feld leer ist}],regeln:[…],projekte:[{name,ziel,frist,schritt}]} */
E.profil??='';KONTOFELDER.push('profil');
const AUSWEIS=(()=>{
 const[,,ablage1,zweig1]=(document.querySelector('meta[name="leo-bau"]')?.content||'').split('|'),
  rein=(s,n)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,n),kern=s=>rein(s,400).replace(/[.!]+$/,'').toLowerCase(),
  /* derselbe Satz hat auf jedem Gerät dieselbe Kennung */kenn=s=>{let h=5381;for(const c of kern(s))h=(h*33^c.codePointAt(0))>>>0;return'profil-'+h.toString(36)};
 const geht=()=>kannHuelle('profil.oeffnen')&&!!ablage1&&!!zweig1;
 let offen=null;

 async function nimm(p){if(p?.v!==1||typeof p.felder!=='object')throw Error('Dieses Profil kann ich nicht lesen.');await Promise.all([einst,gedaechtnis,projekte].map(l=>binnen(l.fertig,4e3).catch(()=>{})));const f=p.felder;
  const vom=Math.min(Date.parse(p.stand+'T12:00')||0,Date.now()),/* was schon dasteht und älter ist als das Profil, weicht ihm. Neueres bleibt */aelter=k=>{const v=ichVon({ort:'wohnort',umstaende:'lebenssituation'}[k]||k);return!!v&&(v.zeit||v.geaendert||Infinity)<vom};
  for(const k of['name','alter','ort','land','umstaende']){const w=rein(f[k],k==='umstaende'?300:60);if(w&&w!==E[k]&&(!E[k]||k==='name'&&w.toLowerCase().startsWith(E.name.toLowerCase()+' ')||aelter(k)))E[k]=w}
  {const da=teile(E.interessen||''),neu=teile(rein(f.interessen,300)).filter(w=>!da.some(v=>v.toLowerCase()===w.toLowerCase())),l=[...da,...neu];while(l.join(', ').length>300)l.pop();E.interessen=l.join(', ')}
  E.profil=rein(p.stand,10)||'1';sichere();
  const zeit=vom||Date.now(),da=new Set(gedaechtnis.items.map(v=>kern(v.text)));let n=0;
  const lege=(roh,mehr)=>{const text=ichPunkt(rein(roh,300)),id=kenn(text);if(text.length<4||da.has(kern(text))||gedaechtnis.alle.some(v=>v.id===id))return;/* hat der Nutzer dasselbe schon selbst gesagt, gilt sein Wort */const k=mehr.vorliebe?'':ichAus(text)?.ich;if(k&&ichVon(k))return;da.add(kern(text));gedaechtnis.setze({id,text,zeit:zeit+n++,wie:'profil',...mehr})};
  for(const w of(Array.isArray(p.wissen)?p.wissen:[]).slice(0,80))if(!(w?.f&&E[w.f]))lege(w?.t,{sicher:!w?.u,...(w?.f?{solange:w.f}:{})});
  for(const t of(Array.isArray(p.regeln)?p.regeln:[]).slice(0,20)){const r=wunschAus(rein(t,300));lege(t,{sicher:true,vorliebe:true,...(r?{regeln:r}:{})})}
  for(const v of(Array.isArray(p.projekte)?p.projekte:[]).slice(0,20)){const name=rein(v?.name,80),id=kenn('projekt '+name);if(!name||findeName(projekte.items,name)||projekte.alle.some(q=>q.id===id))continue;projekte.setze({id,zeit,name,ziel:rein(v.ziel,240),frist:rein(v.frist,10),schritt:rein(v.schritt,240),status:'läuft'})}
  zeigAlles();return n}
 /* Was nur galt, solange ein Feld leer war, geht mit der Antwort */
 function geklaert(){for(const v of gedaechtnis.items.filter(v=>v.solange&&E[v.solange]))gedaechtnis.loesche(v.id)}

 const oeffne=wort=>offen??=(async()=>{const w=rein(wort,80);if(w.replace(/[^a-z0-9]/gi,'').length<8)throw Error('Das Kennwort ist länger. Es besteht aus vier Gruppen zu fünf Zeichen.');
  const r=await huelle.tu('profil.oeffnen',{wort:w,ablage:ablage1,zweig:zweig1}).catch(e=>{throw e.code==='kennwort'?Object.assign(Error(`Das Kennwort passt nicht. Es ist dasselbe, mit dem ${ds('Sie','du')} die Datei geöffnet ${ds('haben','hast')}.`),{code:e.code}):e});return nimm(r?.profil)})().finally(()=>offen=null);

 /* ---- Zwei Seiten für den geführten Start ---- */
 function frage(){const e=el('input',{id:'s-kennwort',type:'password',autocomplete:'off',autocapitalize:'off',spellcheck:'false',maxlength:'60',placeholder:'xxxxx-xxxxx-xxxxx-xxxxx'}),auge=el('button',{type:'button',class:'taste','aria-pressed':'false',text:'Anzeigen',on:{click:()=>{const an=e.type==='password';e.type=an?'text':'password';auge.textContent=an?'Verbergen':'Anzeigen';auge.setAttribute('aria-pressed',String(an));e.focus()}}});
  return{titel:lies('eingerichtet',0)?ds('Damit ich Sie kenne','Damit ich dich kenne'):'Guten Tag. Ich bin L.E.O.',licht:true,text:ds('Geben Sie das Kennwort ein, mit dem Sie mich heruntergeladen haben. Dann weiß ich sofort, wer Sie sind.','Gib das Kennwort ein, mit dem du mich heruntergeladen hast. Dann weiß ich sofort, wer du bist.'),
   inhalt:[el('div',{class:'gruppe'},el('label',{class:'mitknopf'},el('span',{text:'Kennwort'}),e,auge)),el('button',{type:'button',class:'still',text:'Ohne Kennwort weiter',on:{click:()=>GEFUEHRT.ohneProfil()}}),el('p',{class:'erkl',text:`Das Kennwort bleibt auf diesem ${RECHNER}. ${ds('Ihr','Dein')} Profil liegt verschlüsselt im Netz und geht erst hier auf.`})],
   async pruef(){if(!e.value.trim()){e.focus();return'Es fehlt noch: das Kennwort.'}try{await oeffne(e.value)}catch(f){e.select();e.focus();return f.message}e.value='';GEFUEHRT.mitProfil();return''}}}
 function zeigen(){const a=UEBERICH.auswahl('umstaende'),offenA=!E.umstaende,P=projekte.items.filter(p=>p.status!=='erledigt').map(p=>p.name),n=gedaechtnis.items.filter(v=>v.wie==='profil').length,ort=UEBERICH.ortKnopf(()=>GEFUEHRT.sag(''),GEFUEHRT.sag),
   Z=[['Name',E.name],['Alter',E.alter],['Wohnort',[E.ort,E.land].filter(Boolean).join(', ')],['Lebenssituation',E.umstaende],['Interessen',E.interessen],['Projekte',P.join(', ')]].filter(z=>z[1]);
  return{titel:`Willkommen${E.anrede?', '+E.anrede:''}`,text:ds('So kenne ich Sie jetzt. Alles lässt sich in den Einstellungen und auf Zuruf ändern.','So kenne ich dich jetzt. Alles lässt sich in den Einstellungen und auf Zuruf ändern.'),
   inhalt:[el('div',{class:'gruppe wissen'},...Z.map(([k,v])=>el('p',{},el('span',{text:k}),el('b',{text:String(v)}))),el('p',{},el('span',{text:'Gemerkt'}),el('b',{text:`${n} ${n===1?'Angabe':'Angaben'} zu Alltag, Geschmack und Arbeitsweise`}))),...(ort?[ort]:[]),...(offenA?[el('h3',{text:ds('Was machen Sie zurzeit?','Was machst du zurzeit?')}),a.k]:[]),el('p',{class:'erkl','data-wohin':''})],
   pruef(){a.los();geklaert();return''}}}
 document.head.append(el('style',{text:`#einr .mitknopf .taste{flex:none}#einr .mitknopf input{font-variant-numeric:tabular-nums}#einr .wissen p{display:grid;grid-template-columns:minmax(92px,.32fr) minmax(0,1fr);gap:4px 16px;margin:0;padding:13px 18px;font-size:16px;line-height:1.4}#einr .wissen p+p{border-top:1px solid rgba(255,255,255,.06)}#einr .wissen span{color:var(--matt)}#einr .wissen b{font-weight:500;color:var(--ink)}`}));

 /* Später nachholen: ein Knopf in „Über Sie“, solange es noch fehlt, und auf Zuruf */
 const knopf=el('button',{type:'button',class:'taste',hidden:true,text:'Profil mit Kennwort laden',on:{click:()=>{fensterZu();GEFUEHRT.profil()}}});$('t-profil').append(knopf);{const b=UEBERICH.zeig;UEBERICH.zeig=()=>{b();knopf.hidden=!geht()||!!E.profil}}
 zuerst(/^(?:(?:bitte|jetzt) )*(?:(?:lade?|hol\w*|öffne|aktiviere?|entsperre?|schalte?|gib|übernimm) (?:bitte |mir |mal )*(?:mein|das|meine) (?:persönliche[sn]? )?(?:profil|daten)(?: (?:mit (?:dem |meinem )?(?:kennwort|passwort)|frei|ein|bitte))*|profil (?:laden|öffnen|freischalten|aktivieren)|kennwort eingeben)$/i,()=>{if(!geht())return huelle?`Zu dieser Fassung gehört kein Profil. ${ds('Erzählen Sie mir einfach von sich','Erzähl mir einfach von dir')}, ich merke es mir.`:`Das Profil mit Kennwort gibt es in der App. Hier ${ds('liegt Ihres schon in Ihrem','liegt deines schon in deinem')} Claude-Konto.`;setTimeout(()=>GEFUEHRT.profil(),60);return'Gern.'});
 return{geht,fehlt:()=>geht()&&!E.profil&&!lies('profilfrage',0),oeffne,nimm,frage,zeigen}})();
