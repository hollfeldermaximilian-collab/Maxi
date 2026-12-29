/* Stimme: spricht, noch während die Antwort entsteht. Zwei Wege: Claude-Stimme oder Gerätestimme. */
const CL=['rounded','buttery','airy','glassy'],LOKAL={de:'de-DE',en:'en-US',es:'es-ES',fr:'fr-FR',it:'it-IT',pt:'pt-PT',nl:'nl-NL',pl:'pl-PL',tr:'tr-TR',ru:'ru-RU',uk:'uk-UA',ar:'ar-SA',ja:'ja-JP',zh:'zh-CN',ko:'ko-KR',cs:'cs-CZ',hr:'hr-HR',el:'el-GR',sv:'sv-SE',da:'da-DK',no:'nb-NO',ro:'ro-RO',hu:'hu-HU',hi:'hi-IN'};
let tts=null,ttsTon=null,ttsNein=false,ttsPause=0,ttsSpr=null,rede=null,zeilNr=0;
const gStimmen=c=>(self.speechSynthesis?.getVoices()||[]).filter(v=>v.lang.toLowerCase().replace('_','-').startsWith(c)),stimmen=()=>gStimmen('de');
/* bevorzugt tiefe, ruhige Stimmen des Geräts */
const beste=()=>{const v=stimmen();return v.find(q=>'g:'+q.name===E.stimme)||['Markus (Premium)','Yannick (Premium)','Markus (Enhanced)','Yannick (Enhanced)','Markus','Yannick','Conrad','Killian','Martin','Viktor','Florian','Reed','Rocko','Eddy','Stefan','Google Deutsch'].map(n=>v.find(q=>q.name.includes(n))).find(Boolean)||v[0]};
/* so geschrieben, wie man es spricht */
const AUSS=[[/\bz\. ?B\./g,'zum Beispiel'],[/\bd\. ?h\./g,'das heißt'],[/\bu\. ?a\./g,'unter anderem'],[/\bbzw\./g,'beziehungsweise'],[/\bca\./g,'circa'],[/\busw\./g,'und so weiter'],[/\bggf\./g,'gegebenenfalls'],[/\binkl\./g,'inklusive'],[/\bevtl\./g,'eventuell'],[/\bNr\. ?(?=\d)/g,'Nummer '],[/\bDr\. /g,'Doktor '],[/\bStr\./g,'Straße'],[/(\d)\s?°\s?C?\b/g,'$1 Grad'],[/(\d)\s?km\/h/g,'$1 Kilometer pro Stunde'],[/(\d)\s?%/g,'$1 Prozent'],[/(\d+),(\d\d)\s?(?:€|Euro)/g,(a,b,c)=>c==='00'?`${b} Euro`:`${b} Euro ${+c}`],[/(\d)\s?€/g,'$1 Euro'],[/\b(\d{1,2})[:.](\d\d) Uhr\b/g,(a,b,c)=>`${+b} Uhr${+c?' '+ +c:''}`],[/(\d{4})-(\d\d)-(\d\d)/g,'$3.$2.$1'],[/[„“”"»«]/g,''],[/\s[–—]\s/g,', '],[/\[([^\]]*)\]/g,'$1'],[/https?:\/\/\S+/g,''],[/\n+/g,' ']];
const sprechbar=t=>AUSS.reduce((a,[r,f])=>a.replace(r,f),t).replace(/\s+/g,' ').trim();
const ABK=/(?:^|[\s(.])(?:z|B|d|h|u|a|o|ca|bzw|usw|Dr|Prof|Nr|St|Str|Tel|inkl|evtl|ggf|max|min|Mio|Mrd|vgl|Hr|Fr|\d{1,2})$/;
const satzEnden=t=>{const l=[];for(const m of t.matchAll(/[.!?…]+["“”)]*(?=\s)|:(?=\s)|\n/g)){if(m[0]==='.'&&ABK.test(t.slice(0,m.index)))continue;l.push(m.index+m[0].length)}return l};
const stumm=()=>!E.vorlesen||ttsNein||!!ttsTon&&ttsTon.war&&!ttsTon.on;
const wegFuer=sp=>tts&&!E.stimme.startsWith('g:')&&Date.now()>ttsPause&&(!ttsTon||ttsTon.on)&&(sp==='de'||!ttsSpr||ttsSpr.includes(sp))?'claude':self.speechSynthesis&&(sp==='de'||gStimmen(sp).length)?'geraet':null;
let tempoC=lies('takt',{claude:14.5,geraet:15});

/* „mund“ nimmt wachsenden Text entgegen und spricht fertige Sätze sofort */
function mund(n,u,sp='de'){let voll='',da=0;const r=rede=vorige={nr:n,u,sp,zeilen:[],offen:0,zu:false,weg:null,leer:true,voll:'',bis:0};angehalten=null;
 const los=(...enden)=>{const l=[];for(const b of enden){const t=voll.slice(da,b);if(LESBAR.test(t))l.push([t,da]);da=b}if(l.length)sprich(r,l)};
 return{sprache(c){r.sp=c;u.e.lang=c},setz(t){r.voll=voll=sauber(t);u.setz(voll);if(stumm()){u.alles();return}const e=satzEnden(voll.slice(da)).map(i=>i+da),l=e.at(-1);if(l&&(r.leer||wegFuer(r.sp)!=='claude'||l-da>220))los(r.leer&&!da?e[0]:l)},
  zwischen(t){if(!stumm()&&r.leer)sprich(r,[[t,-1]])},
  ende(t){r.voll=voll=sauber(t);u.setz(voll);r.zu=true;if(stumm()){u.alles();redeAus(r,Math.min(1500,300+voll.length*6));return}const l=[];for(let a=da;a<voll.length;){const e=satzEnden(voll.slice(a)).map(i=>i+a).filter(i=>i-a<=420);l.push(a=voll.length-a<=420||!e.length?Math.min(voll.length,a+1900):e.at(-1))}los(...l);if(r.offen<=0)redeAus(r)}}}
function sprich(r,l){if(r.nr!==nr)return;const zs=l.map(([t,von])=>({id:'z'+(++zeilNr),text:sprechbar(t),von,len:t.length,r})).filter(z=>z.text);if(!zs.length)return;r.zeilen.push(...zs);r.offen+=zs.length;r.leer=false;if(angehalten?.r===r){angehalten.l.push(...zs);return}r.weg??=wegFuer(r.sp);if(r.weg==='claude')claudeSagt(r,zs);else if(r.weg==='geraet')zs.forEach(geraetSagt);else verstummt(r)}
function zeileAus(z){if(z.aus)return;z.aus=true;const r=z.r;r.offen--;if(z.von>=0)hoerbar(r,z.von+z.len-1);if(z.start&&z.len>25){const d=(performance.now()-z.start)/1e3,c=z.text.length/d/E.tempo;if(c>8&&c<26){tempoC[r.weg]=tempoC[r.weg]*.7+c*.3;leg('takt',tempoC)}}if(r.dran===z)r.dran=null;if(r.offen<=0&&r.nr===nr){r.leer=true;if(r.zu)redeAus(r);else if(B.z==='spricht')setz('denkt')}}
/* der Untertitel läuft mit: nach Meldung der Stimme, sonst nach gelerntem Sprechtempo */
let taktUhr=0;function takt(){const r=rede,z=r?.dran;if(!z||!r.weg){clearInterval(taktUhr);taktUhr=0;return}if(z.genau)return;const u=(performance.now()-z.start)/1e3*tempoC[r.weg]*E.tempo/z.text.length;if(z.von>=0)hoerbar(r,z.von+Math.min(.97,u)*z.len);if(u>1.12&&r.weg==='claude'&&!r.meldet){const w=r.zeilen[r.zeilen.indexOf(z)+1];if(w)beginnt(w)}}
const beginnt=z=>{const r=z.r;if(r.nr!==nr||z.start)return;for(const v of r.zeilen){if(v===z)break;zeileAus(v)}z.start=performance.now();r.dran=z;gesagtes.push([Date.now(),z.text]);if(gesagtes.length>12)gesagtes.shift();taktUhr||=setInterval(takt,60);if(B.z!=='spricht')setz('spricht')};
function redeAus(r,warte=0){if(r.nr!==nr||r.fertig)return;r.fertig=true;r.u.fertig();setTimeout(()=>{if(r.nr===nr){setz('ruhe');nachRede(r.nr)}},warte)}

function claudeSagt(r,l){clearTimeout(r.wacht);const v=CL.includes(E.stimme)?E.stimme:'rounded';r.zuletzt=performance.now();
 r.wacht=setTimeout(()=>{if(r.nr===nr&&!r.zeilen.some(z=>z.start))ausweichen(r)},9000);
 tts.add(l.map(z=>({text:z.text,id:z.id})),{language:r.sp,rate:Math.max(.7,Math.min(1.5,E.tempo)),voice:v}).catch(e=>{if(r.nr!==nr||r.weg!=='claude')return;if(e?.code==='not_granted'){ttsNein=true;zeigLaut();verstummt(r)}else if(e?.code==='stopped')verstummt(r);else{if(e?.code==='rate_limited')ttsPause=Date.now()+(e.retryAfterMs||6e4);ausweichen(r)}})}
/* nichts zu hören? dann steht der Text sofort hell da */
function verstummt(r){clearTimeout(r.wacht);r.weg=null;for(const z of r.zeilen){z.start=0;z.aus=true}r.offen=0;r.dran=null;r.leer=true;r.u.alles();if(r.zu)redeAus(r,300)}
/* Claude-Stimme fällt aus: den Rest übernimmt die Gerätestimme */
function ausweichen(r){clearTimeout(r.wacht);const l=r.zeilen.filter(z=>!z.aus);tts?.stop?.()?.catch?.(()=>{});if(!self.speechSynthesis||r.sp!=='de'&&!gStimmen(r.sp).length)return verstummt(r);r.weg='geraet';for(const z of l){z.start=0;geraetSagt(z)}}
const haelt=new Set();
function geraetSagt(z){const r=z.r,u=new SpeechSynthesisUtterance(z.text),v=r.sp==='de'?beste():gStimmen(r.sp)[0];if(v)u.voice=v;u.lang=v?.lang||LOKAL[r.sp]||'de-DE';u.rate=E.tempo;u.pitch=r.sp==='de'?E.tiefe:1;haelt.add(u);
 const aus=()=>{haelt.delete(u);clearTimeout(z.wacht);if(r.weg==='geraet')zeileAus(z)};u.onstart=()=>beginnt(z);u.onboundary=e=>{if(r.nr!==nr||z.von<0)return;z.genau=true;stoss=Math.max(stoss,.35);hoerbar(r,z.von+(e.charIndex+1)/z.text.length*z.len)};u.onend=u.onerror=aus;
 speechSynthesis.speak(u);const warte=()=>{z.wacht=setTimeout(()=>{if(z.aus||r.nr!==nr)return;if(!z.start&&r.zeilen.find(q=>!q.aus)===z){speechSynthesis.cancel();verstummt(r)}else if(z.start&&performance.now()-z.start>z.text.length/6*1e3+4e3)aus();else warte()},4500)};warte()}
/* Für das Dazwischenreden: absenken, anhalten, an der Stelle weiterreden, und was war schon zu hören */
let vorige=null,angehalten=null;const gesagtes=[],hoerbar=(r,k)=>{r.bis=Math.max(r.bis,Math.min(r.voll.length,Math.ceil(k)+1));r.u.bis(k)};
const mundLeise=an=>{},stimmPegel=()=>B.z==='spricht'?.35+stoss*.6:0;
const gesprochen=()=>({ganz:vorige?.voll||'',bis:vorige?.bis||0,satz:rede?.dran?.text||'',letzte:gesagtes.filter(([z])=>Date.now()-z<12e3).map(v=>v[1]).join(' ')});
const verstumme=weg=>{if(tts&&weg==='claude')tts.stop?.()?.catch?.(()=>{});if(self.speechSynthesis&&(speechSynthesis.speaking||speechSynthesis.pending))speechSynthesis.cancel()};
function mundHalt(){const r=rede;if(!r||r.fertig||angehalten||!r.zeilen.some(z=>!z.aus))return false;const weg=r.weg;angehalten={r,l:r.zeilen.filter(z=>!z.aus)};clearTimeout(r.wacht);r.weg=null;r.dran=null;for(const z of angehalten.l){z.start=0;clearTimeout(z.wacht)}verstumme(weg);return true}
function mundWeiter(){const a=angehalten;angehalten=null;if(!a||a.r!==rede||a.r.nr!==nr)return false;const r=a.r;r.weg=wegFuer(r.sp);if(r.weg==='claude')claudeSagt(r,a.l);else if(r.weg==='geraet')a.l.forEach(geraetSagt);else verstummt(r);return true}
function mundZu(){const r=rede;rede=null;angehalten=null;if(r){clearTimeout(r.wacht);for(const z of r.zeilen){z.aus=true;clearTimeout(z.wacht)}r.fertig=true;r.u.alles()}verstumme(r?.weg)}
/* danach: Übung, oder das Mikrofon geht wieder auf */
function nachRede(n){if(n!==nr)return;if(nachher){const f=nachher;nachher=null;return f()}ansagen();if(n!==nr)return;if((frei||dialog&&dialog.art!=='alarm'&&srOk&&!getippt)&&!hoert)setTimeout(()=>{if(n===nr&&!hoert)hoere(true)},160)}

function ttsDa(v){tts=v;if(!v)return;try{ttsSpr=v.languages?.()||null;if(ttsSpr?.then)ttsSpr.then(l=>ttsSpr=l?.map?.(x=>String(x.code||x).slice(0,2)),()=>ttsSpr=null),ttsSpr=null;else ttsSpr=ttsSpr?.map?.(x=>String(x.code||x).slice(0,2))||null}catch{ttsSpr=null}
 const find=id=>rede?.zeilen.find(z=>z.id===id);
 v.onLine?.(e=>{const z=find(e?.id);if(z){z.r.meldet=true;beginnt(z)}});
 v.onPosition?.(e=>{stoss=Math.min(.5,stoss+.1);const z=e?.id&&find(e.id);if(z&&!z.start)beginnt(z)});
 v.onState(({state,reason})=>{const r=rede;if(!r||r.weg!=='claude'||r.nr!==nr)return;if(state==='speaking'){clearTimeout(r.wacht);const z=r.zeilen.find(q=>!q.aus);if(z&&!r.dran)beginnt(z);return}if(state!=='idle')return;
  if(reason==='viewer_stopped'){ttsPause=0;setzFrei(false);return verstummt(r)}if(reason==='not_granted'){ttsNein=true;zeigLaut();return verstummt(r)}if(/^(?:stopped|replaced)$/.test(reason||''))return;if(/interrupted|hidden/.test(reason||'')){setzFrei(false);return verstummt(r)}if(/rate_limited|unavailable|upstream_error|time_limit/.test(reason||'')){if(reason==='rate_limited')ttsPause=Date.now()+6e4;return ausweichen(r)}
  /* fertig, sofern nicht gerade eben Neues nachgereicht wurde */
  const l=r.zeilen.filter(z=>!z.aus&&z.start),spaet=performance.now()-r.zuletzt<120;l.forEach(zeileAus);if(!spaet)r.zeilen.filter(z=>!z.aus).forEach(zeileAus)})}
const zeigLaut=()=>{const b=$('laut'),an=!stumm();b.replaceChildren(icon(an?'laut':'still'));b.classList.toggle('aus',!an);b.setAttribute('aria-label',an?'Ton ausschalten':'Ton einschalten')};
/* Safari gibt die Gerätestimme erst nach einer Berührung frei */
let entsperrt=false;addEventListener('pointerdown',()=>{if(entsperrt)return;entsperrt=true;if(self.speechSynthesis&&E.vorlesen&&!speechSynthesis.speaking){const u=new SpeechSynthesisUtterance(' ');u.volume=0;speechSynthesis.speak(u)}},{capture:true});
/* Bildschirm wach halten, solange gesprochen, mitgeschrieben oder gezählt wird */
let sperre=null,wachWunsch=false,wachNein=!navigator.wakeLock||document.featurePolicy?.allowsFeature?.('screen-wake-lock')===false;
async function wachBleiben(){wachWunsch=frei||!!mitschrift||wach||laufende().length>0;if(!wachWunsch)return wachAus();if(wachNein||sperre||document.hidden)return;try{sperre=await navigator.wakeLock.request('screen')||null;sperre?.addEventListener('release',()=>sperre=null)}catch(e){sperre=null;if(e?.name==='NotAllowedError'&&!document.hidden)wachNein=true}}
function wachAus(){const s=sperre;sperre=null;s?.release?.().catch?.(()=>{})}
