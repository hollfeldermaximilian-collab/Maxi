/* Die eine Seite: Hologramm in der Mitte, links Chat und Kalender, rechts was heute wichtig ist, der Ton und die Mitteilungen. Keine Leiste, keine Unterseiten.
   Karten haben ringsum denselben schlichten Rand. Eckkanten, Striche um das Hologramm, Zielkreuze und Radar gibt es hier nicht und soll es nie geben.
   Von außen: seiteDa()  SEITE.hin('heute')  leuchtet auf  SEITE.gross('chat')  füllt die Spalte, hochkant den Platz über den Knöpfen
              SEITE.tag(datum)  wählt einen Tag  SEITE.zeig()  malt neu, was sich geändert hat
   Erklärt Leo etwas, gehört das Feld „Heute wichtig“ so lange dem Thema: seitenZeig() füllt es, seitenWeg() gibt es zurück. */

/* Lautstärke, 0 bis 1, nach Dezibel: Flüstern bleibt klein, Zimmerlautstärke liegt in der Mitte, Rufen reicht bis oben.
   Am Rechner misst ein eigener Abgriff ohne automatische Verstärkung, denn die gleicht laut und leise gerade an. Er läuft nur, solange das Mikrofon ohnehin offen ist. */
const LAUT=(()=>{let s=null,c=null,a=null,d=null,holt=false,nein=false;const db=v=>v>1e-6?20*Math.log10(v):-120,skala=x=>klemm((x+58)/50);
 const zu=()=>{try{s?.getTracks().forEach(t=>t.stop());c?.close()}catch{}s=c=a=null};
 async function auf(){if(s||holt||nein||OHRAPP||!navigator.mediaDevices?.getUserMedia)return;holt=true;try{const n=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:false,autoGainControl:false}});c=new AudioContext();a=c.createAnalyser();a.fftSize=1024;a.smoothingTimeConstant=0;c.createMediaStreamSource(n).connect(a);d=new Float32Array(1024);s=n;if(B.mik!=='an')zu()}catch{nein=true;zu()}holt=false}
 const offen=()=>B.mik==='an'&&!ohrStumm&&B.z!=='spricht';
 function pflege(){if(offen()&&mikFrei)auf();else if(s&&B.mik!=='an')zu()}
 function ich(){if(!offen())return 0;if(a&&c.state==='running'){a.getFloatTimeDomainData(d);let q=0;for(const v of d)q+=v*v;return skala(db(Math.sqrt(q/d.length)))}
  const p=ohrPegel();if(!p)return 0;if(appPegel&&Date.now()-appPegel[0]<500)return skala(p*45-55);if(ohr?.ruf)return skala(db(p));return skala(db(eigenes()?p/9:p*90/128*.4))}
 const ion=()=>B.z==='spricht'?skala(db(.26*(stimmPegel()||0)**(4/3))):0;
 /* für das Auge: leise deutlich kleiner, laut deutlich größer */
 return{auf,pflege,zu,ich,ion,laeuft:()=>!!s,hoehe:v=>v**1.8,wort:v=>v<.14?'':v<.44?'leise':v<.76?'normal':'laut'}})();

document.head.append(el('style',{id:'seitenstil',text:`
:root{--sk-grund:linear-gradient(180deg,rgba(70,126,214,.2),rgba(46,92,172,.17));--sk-zeile:rgba(150,200,255,.1);--sk-ich:rgba(64,138,250,.3)}
:root[data-a=hell]{--sk-grund:linear-gradient(180deg,rgba(255,255,255,.86),rgba(255,255,255,.7));--sk-zeile:rgba(17,24,39,.085);--sk-ich:rgba(17,24,39,.075)}
:root[data-a=schwarz]{--sk-grund:linear-gradient(180deg,rgba(255,255,255,.1),rgba(255,255,255,.075));--sk-zeile:rgba(255,255,255,.085);--sk-ich:rgba(255,255,255,.13)}
#seite{display:none}body[data-ls]:not([data-form=klein]) #seite{display:contents}
/* Ruhiges Glas ohne Rand und ohne Lichtkante: Nur die Fläche hebt sich ab. */
.sk{position:relative;display:flex;flex-direction:column;min-height:0;min-width:0;padding:15px 19px 17px;border-radius:26px;background:var(--sk-grund);-webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5);font-size:14.5px;line-height:1.36;color:var(--ink);text-align:left;overflow:hidden}
.sk>header{display:flex;align-items:center;gap:8px;min-height:28px;margin-bottom:8px;flex:none}.sk h2{margin:0;font-size:15.5px;font-weight:650;letter-spacing:-.012em;white-space:nowrap}.sk>header>small{margin-left:auto;font-size:13px;color:var(--matt);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sk>header>small+button,.sk>header>button:first-of-type:not(small~button){margin-left:auto}.sk>header>small~button{margin-left:0}
.sk>header button{position:relative;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;color:var(--matt);flex:none}.sk>header button::after{content:"";position:absolute;inset:-7px}.sk>header button svg.i{width:17px;height:17px}.sk>header .zurueck svg{transform:scaleX(-1)}@media(hover:hover){.sk>header button:hover{background:var(--f2);color:var(--ink)}}
.sk .rolle{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}.sk .rolle::-webkit-scrollbar{display:none}.sk:not(.sk-chat) .rolle{padding-bottom:10px;-webkit-mask:linear-gradient(#000 calc(100% - 20px),transparent);mask:linear-gradient(#000 calc(100% - 20px),transparent)}
.sk.hin{animation:sk-hin 1.5s ease-out}@keyframes sk-hin{18%,60%{background-color:color-mix(in srgb,var(--akz) 20%,transparent)}}
/* Chat */
.sk-chat .rolle{display:flex;flex-direction:column;gap:7px;-webkit-mask:linear-gradient(transparent,#000 22px);mask:linear-gradient(transparent,#000 22px);padding-top:14px}.sk-chat .rolle::before{content:"";flex:1}.sk-chat p{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}.sk-chat .z{align-self:center;padding:6px 0 1px;font-size:12px;color:var(--matt)}.sk-chat .cich{align-self:flex-end;max-width:86%;padding:7px 12px 8px;border-radius:16px;background:var(--sk-ich)}.sk-chat .cer{padding:1px 2px 3px}.sk-chat .leer,.sk .leer{margin:0;color:var(--matt)}
.sk-chat form{flex:none;display:flex;align-items:center;gap:6px;height:42px;margin:10px -6px -4px;padding:0 5px 0 15px;border-radius:21px;background:var(--f2)}.sk-chat input{flex:1;min-width:0;height:100%;border:0;background:none;color:var(--ink);font:inherit;font-size:15px;outline:0}.sk-chat input::placeholder{color:var(--matt)}.sk-chat form button{position:relative;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;color:#fff;background:var(--blau1)}.sk-chat form button::after{content:"";position:absolute;inset:-5px}.sk-chat form button svg.i{width:17px;height:17px}.sk-chat form:not(:has(input:not(:placeholder-shown))) button{opacity:.35}.sk-chat form:focus-within{box-shadow:inset 0 0 0 1.5px var(--akz)}
.sk-chat .such,.sk-heute .such{height:40px;margin:0 -6px 8px;padding:0 15px}.sk-chat .fund{display:block;width:100%;padding:8px 0;font:inherit;color:var(--ink);text-align:left}.sk-chat .fund+.fund{border-top:1px solid var(--sk-zeile)}.sk-chat .fund small{display:block;font-size:12.5px;color:var(--matt)}.sk-chat .rolle.sucht{display:block;-webkit-mask:none;mask:none;padding-top:0}.sk-chat .treffer{box-shadow:inset 0 0 0 1.5px var(--akz)}
.sk-heute .such{flex:none;display:flex;align-items:center;border-radius:20px;background:var(--f2)}.sk-heute .such input{flex:1;min-width:0;height:100%;border:0;background:none;color:var(--ink);font:inherit;font-size:15px;outline:0}.sk-heute .such:focus-within{box-shadow:inset 0 0 0 1.5px var(--akz)}.sk form[hidden]{display:none!important}
.sk-kalender #fform{flex:none;margin:4px 0 8px}
/* Kalender */
.sk-monat{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));margin:0 -6px;text-align:center;font-variant-numeric:tabular-nums;flex:none}.sk-monat small{padding-bottom:3px;font-size:12px;color:var(--matt)}.sk-monat button{position:relative;isolation:isolate;display:grid;place-items:center;height:clamp(25px,calc(3.5*var(--vh)),36px);padding:0;font-size:14px;color:var(--ink)}.sk-monat .vorbei{color:var(--matt)}.sk-monat button::before{content:"";position:absolute;z-index:-1;width:28px;height:28px;border-radius:50%}.sk-monat .hat{font-weight:700;color:var(--akz)}.sk-monat .hat::before{background:color-mix(in srgb,var(--akz) 17%,transparent)}.sk-monat .heut{font-weight:700;color:#04122a}:root[data-a=hell] .sk-monat .heut{color:#fff}.sk-monat .heut::before{background:var(--akz)}.sk-monat .wahl:not(.heut)::before{box-shadow:inset 0 0 0 1.5px var(--akz)}@media(max-width:999px){.sk-monat button{height:36px}}
.sk-kalender .rolle{margin-top:9px;padding-top:8px;border-top:1px solid var(--sk-zeile)}
/* Zeilen: Kalender, Heute, Mitteilungen */
.sk h3{margin:9px 0 2px;font-size:12.5px;font-weight:500;color:var(--matt)}.sk .rolle>h3:first-child{margin-top:0}
.sk-z{display:flex;align-items:flex-start;gap:10px;width:100%;min-height:32px;padding:6px 0;color:var(--ink);font:inherit;text-align:left}.sk-z+.sk-z{border-top:1px solid var(--sk-zeile)}.sk-z>span{flex:1;min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.sk-z>b{flex:none;min-width:44px;font-weight:600;color:var(--akz);font-variant-numeric:tabular-nums}.sk-z>em{flex:none;font-style:normal;color:var(--matt);font-variant-numeric:tabular-nums;white-space:nowrap}.sk-z.spaet>em{color:var(--warn);font-weight:600}.sk-z.ab>span{color:var(--matt);text-decoration:line-through}.sk-z>svg.i{flex:none;width:19px;height:19px;margin:0;color:var(--akz)}
.sk-h{position:relative;flex:none;width:19px;height:19px;border:1.6px solid var(--akz);border-radius:7px;transition:background .25s}.sk-h::after{content:"";position:absolute;inset:-11px -9px}.sk-h.an,.sk-h:active{background:var(--akz)}.sk-z .weg1{position:relative;flex:none;width:24px;height:24px;margin:-2px -4px 0 0;color:var(--matt);display:none;place-items:center}.sk-z .weg1::after{content:"";position:absolute;inset:-4px}.sk-z .weg1 svg.i{width:15px;height:15px}.sk.sk-voll .sk-z .weg1{display:grid}
.sk-wetter{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:0 12px;align-items:center;flex:none;margin-bottom:8px;padding-bottom:10px;border-bottom:1px solid var(--sk-zeile)}.sk-wetter>svg.i{width:34px;height:34px;color:var(--akz);stroke-width:1.4}.sk-wetter>b{font-size:34px;font-weight:300;letter-spacing:-.04em;line-height:1;font-variant-numeric:tabular-nums}.sk-wetter p{margin:0}.sk-wetter small{display:block;font-size:13px;color:var(--matt)}.sk-folge{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:9px;font-size:14px}.sk-folge span{display:flex;align-items:center;gap:6px;white-space:nowrap}.sk-folge :is(i,em){font-style:normal;color:var(--matt)}.sk-folge em{margin-left:auto}.sk-wetter .wk-quelle{grid-column:1/-1;margin-top:8px}.sk-folge svg.i{width:18px;height:18px;color:var(--akz)}
.sk-meldungen .sk-z{display:block;padding:8px 0}.sk-meldungen .sk-z>small{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:var(--matt)}.sk-meldungen .sk-z>span{color:color-mix(in srgb,var(--ink) 78%,transparent)}.sk-meldungen .neu>span{color:var(--ink);font-weight:600}.sk-meldungen .neu>small{color:var(--akz)}.sk-meldungen .auf>span{-webkit-line-clamp:12}.sk-meldungen .tun{display:flex;gap:18px;padding:6px 0 2px}.sk-meldungen .tun button{padding:4px 0;color:var(--akz);font:inherit;font-weight:600}
.sk-thema dl{display:grid;grid-template-columns:auto minmax(0,1fr);margin:0}.sk-thema :is(dt,dd){margin:0;padding:7px 0 8px}.sk-thema dt{padding-right:16px;color:var(--matt)}.sk-thema dd{text-align:right;font-weight:600;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.sk-thema dd~:is(dt,dd),.sk-thema .wk-punkte li+li,.sk-thema dl+:is(.wk-punkte,dl){border-top:1px solid var(--sk-zeile)}.sk-thema .wk-punkte{list-style:none;margin:0;padding:0}.sk-thema .wk-punkte li{padding:7px 0 8px}
.sk-thema .rolle>*{animation:s-an .6s var(--k) both;animation-delay:calc(var(--n,0)*.08s)}.sk-thema .rolle>.wk-gross:first-child{margin-top:0}.sk-thema .rolle>.wk-klein+dl{margin-top:7px}.sk-thema .wk-quelle{margin-top:3px}.sk:not(.sk-thema)>header .thzu,.sk-voll>header .thzu{display:none}.sk-thema>header .dazu{display:none}
.sk-ton canvas{display:block;width:100%;flex:1;min-height:0;height:104px}.sk-ton{padding-bottom:12px}
/* Kopf */
.s-uhr{text-align:right;white-space:nowrap;pointer-events:none}.s-zahn{position:absolute;z-index:21;width:44px;height:44px;color:var(--matt)}.s-uhr time{display:block;font-size:34px;font-weight:300;line-height:1;letter-spacing:-.035em;font-variant-numeric:tabular-nums}.s-uhr time small{font-size:19px;color:var(--akz);margin-left:4px}.s-uhr p{margin:6px 0 0;font-size:13px;color:var(--matt)}
/* beim Start geht eine Karte nach der anderen an */
body[data-lsaus] :is(.sk,.s-zahn,.s-uhr){opacity:0}body[data-lsan] :is(.sk,.s-zahn,.s-uhr){animation:s-an .8s var(--k) both;animation-delay:calc(var(--i,0)*.14s)}@keyframes s-an{from{opacity:0;transform:translateY(14px) scale(.985)}}
@media(min-width:1000px),(min-width:560px) and (max-height:560px){
 #app{--sb:clamp(248px,25.4vw,430px);--so:94px;--sr:24px}
 .s-band{display:contents}
 .s-zahn{left:24px;top:22px}body:is([data-huelle=mac],[data-fenster=darwin]) .s-zahn{left:94px}.s-uhr{position:absolute;z-index:3;right:24px;top:18px}
 #app:has(#ton.eigen) #kopf>#ton{margin-right:330px}
 .spalte{position:absolute;z-index:2;top:var(--so);bottom:var(--sr);width:var(--sb);display:flex;flex-direction:column;gap:14px;transition:opacity .4s,transform .6s var(--k)}.spalte.l{left:var(--sr)}.spalte.r{right:var(--sr)}
 .sk-chat,.sk-heute,.sk-meldungen{flex:1 1 0;transition:flex-grow .6s var(--k),opacity .4s}.sk-heute{flex-grow:1.25}.sk-heute.sk-thema{flex-grow:2.1}.sk-kalender{flex:0 1 auto;height:calc(52*var(--vh))}.sk-ton{flex:none;height:168px}
 .spalte:has(.sk-voll) .sk:not(.sk-voll){display:none}.sk.sk-voll{flex:1 1 auto;height:auto}
 body[data-ls]:not([data-form=klein],[data-q],[data-wort]):not(:has(#log .karte)):not(:has(#tat .taste)) #buehne{margin-top:0;height:max(130px,calc(100*var(--vh) - 70px - 158px))!important}
 body[data-ls]:not([data-form=klein]) #app>:is(main,#fuss){max-width:min(660px,calc(100vw - 2*var(--sb) - 76px))}body[data-ls] #meldung{top:14px}body[data-ls]:has(#insel:not([hidden])) #meldung{top:76px}
 /* gehört die Fläche der Antwort oder einem Fenster, treten die Karten zurück */
 body[data-q] .spalte{opacity:0;pointer-events:none}body[data-w] .spalte.r{opacity:0;pointer-events:none}}
@media(min-width:1000px) and (max-width:1359px){body[data-w] .spalte.l{opacity:0;pointer-events:none}}
@media(min-width:1000px) and (max-height:760px){.sk{padding:11px 16px 13px;border-radius:23px}#app{--so:84px}.sk-ton{height:128px}.spalte{gap:11px}.sk-kalender{height:calc(56*var(--vh))}}
@media(max-width:559px),(max-width:999px) and (min-height:561px){
 /* hochkant dieselben Felder mit demselben Inhalt: oben das Hologramm, darunter die Felder zum Schieben, unten fest die Knöpfe */
 .s-zahn{left:11px;top:max(9px,env(safe-area-inset-top,0px))}.s-uhr{position:absolute;z-index:3;right:18px;top:calc(max(12px,env(safe-area-inset-top,0px)) + 1px)}.s-uhr time{font-size:26px;font-weight:400}.s-uhr time small{font-size:15px;margin-left:2px}.s-uhr p{margin-top:3px;font-size:12.5px}
 body[data-ls] #insel:not([hidden]){position:absolute;z-index:4;top:calc(max(12px,env(safe-area-inset-top,0px)) + 54px);left:50%;transform:translateX(-50%)}
 body[data-ls] #meldung{top:calc(max(12px,env(safe-area-inset-top,0px)) + 52px);width:calc(100vw - 24px)!important}body:has(.sk-voll) #meldung{top:max(6px,env(safe-area-inset-top,0px))}
 #app{--sk:clamp(150px,calc(31*var(--vh)),300px);--oben:calc(max(12px,env(safe-area-inset-top,0px)) + 50px);--unten:calc(118px + max(14px,env(safe-area-inset-bottom,0px)));--frei1:calc(100*var(--vh) - var(--oben) - var(--unten) - var(--sk))}
 .s-band{position:absolute;z-index:2;inset:var(--oben) 0 var(--unten);max-width:none!important;padding:var(--sk) 12px 26px;display:flex;flex-direction:column;gap:10px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;pointer-events:none;-webkit-mask:linear-gradient(transparent,#000 30px,#000 calc(100% - 26px),transparent);mask:linear-gradient(transparent,#000 30px,#000 calc(100% - 26px),transparent)}.s-band:has(.sk-voll){-webkit-mask:none;mask:none}.s-band::-webkit-scrollbar{display:none}.spalte{display:contents}
 #ohrzeile{min-height:0;margin-top:4px}#app>:is(#bild,#bilder,#hkarten),body[data-h] #hschild,body[data-h=rang] #app>#hrang{opacity:var(--da,1)}#app>.marke{filter:opacity(var(--da,1))}
 .sk{flex:none;pointer-events:auto}.sk .rolle{flex:0 1 auto;max-height:min(340px,calc(48*var(--vh)));overscroll-behavior:auto}
 .sk-ton{order:1;height:62px;flex-direction:row;align-items:center;gap:14px;padding:8px 18px}.sk-ton>header{flex-direction:column;align-items:flex-start;gap:0;width:64px;margin:0;justify-content:center}.sk-ton>header>small{margin:0;line-height:1.25}.sk-ton canvas{height:44px}
 .sk-chat{order:2;height:max(172px,calc(var(--frei1) - 62px - 10px - 24px))}.sk-chat .rolle{flex:1;max-height:none}.sk-heute{order:3}.sk-kalender{order:4}.sk-meldungen{order:5}
 .sk.sk-voll{position:fixed;z-index:7;height:auto;inset:var(--oben) 12px var(--unten);-webkit-backdrop-filter:blur(34px) saturate(1.5);backdrop-filter:blur(34px) saturate(1.5);animation:s-an .32s var(--k)}.sk.sk-voll .rolle{flex:1;max-height:none}.s-band:has(.sk-voll) .sk:not(.sk-voll){opacity:0;pointer-events:none}
 .sk.sk-voll h2{font-size:19px}.sk.sk-voll>header button{width:36px;height:36px}.sk.sk-voll .sk-z{min-height:44px;padding:10px 0}.sk.sk-voll .sk-monat button{height:42px;font-size:16px}.sk.sk-voll .sk-monat button::before{width:34px;height:34px}.sk-chat input,.sk-heute .such input{font-size:16px}
 /* ein Thema steht direkt unter dem Hologramm */
 body[data-wk] #app{--sk:clamp(140px,calc(24*var(--vh)),240px)}body[data-wk] .sk-heute{order:0}body[data-wk] .sk-heute .rolle{max-height:none}
 body[data-ls] #hschild:not(.mitte){top:auto;bottom:7px;gap:1px}body[data-ls] #hschild:not(.mitte) #hwert{font-size:20px}body[data-ls] #hschild:not(.mitte) #hzeile{font-size:12.5px;line-height:1.2;white-space:nowrap}body[data-wk] #hschild:not(.mitte) #hzeile{display:none}
 body:is([data-q],[data-wort][data-s=gespraech]) .s-band:not(:has(.sk-voll)),body:has(#log .karte) .s-band:not(:has(.sk-voll)),body:has(#tat .taste) .s-band:not(:has(.sk-voll)){display:none!important}
 body[data-ls]:not([data-q],[data-wort][data-s=gespraech],[data-form=klein]):not(:has(#log .karte)):not(:has(#tat .taste)) #buehne{margin-top:0!important;height:var(--sk)!important}
 body[data-ls]:not([data-form=klein]):has(.sk-voll) #fuss{position:relative;z-index:8}}
@media(max-width:559px) and (max-height:740px),(min-width:560px) and (max-width:999px) and (min-height:561px) and (max-height:740px){#app{--sk:calc(25*var(--vh))}}
/* genug Breite: zwei Spalten wie am Rechner, unter dem Hologramm */
@media(min-width:640px) and (max-width:999px) and (min-height:561px){.s-band{flex-direction:row;align-items:flex-start;gap:14px;padding-inline:20px}.spalte{flex:1;min-width:0;display:flex;flex-direction:column;gap:14px}body[data-wk] .sk-heute,.sk-heute{order:0}.sk-ton{order:1}.sk-chat{height:max(172px,calc(var(--frei1) - 24px))}}
/* flach und breit, das Handy quer: die Aufteilung des Rechners, die Spalten lassen sich schieben */
@media(min-width:560px) and (max-width:999px) and (max-height:560px){
 body[data-ls] #app{--sb:clamp(168px,31vw,290px);--so:62px;--sr:12px;--bs:max(12px,env(safe-area-inset-bottom,0px))}
 .spalte{bottom:0;padding-bottom:var(--bs);gap:9px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;-webkit-mask:linear-gradient(transparent,#000 var(--auf,0px),#000 calc(100% - 26px),transparent);mask:linear-gradient(transparent,#000 var(--auf,0px),#000 calc(100% - 26px),transparent)}.spalte::-webkit-scrollbar{display:none}.spalte:has(.sk-voll){-webkit-mask:none;mask:none}
 .sk>header{gap:3px}.sk h2{font-size:14.5px;min-width:0;overflow:hidden;text-overflow:ellipsis}.sk>header>small{font-size:12px;flex:none}.sk>header button{width:24px}.sk>header button::after{inset:-8px 0}.sk-kalender>header{gap:1px}.sk-kalender>header button{width:21px}.spalte.l{left:calc(var(--sr) + env(safe-area-inset-left,0px))}.spalte.r{right:calc(var(--sr) + env(safe-area-inset-right,0px))}
 .sk{flex:none!important;padding:11px 15px 13px;border-radius:22px;font-size:14px}.sk .rolle{flex:0 1 auto;max-height:240px;overscroll-behavior:auto}.sk-chat{height:calc(100*var(--vh) - var(--so) - 46px)}.sk-chat .rolle{flex:1;max-height:none}.sk-kalender{height:auto}.sk-ton{height:104px}.sk-chat input,.sk-heute .such input{font-size:16px}
 .sk.sk-voll{height:calc(100*var(--vh) - var(--so) - var(--bs))}.sk.sk-voll .rolle{flex:1;max-height:none}
 .s-zahn{left:calc(12px + env(safe-area-inset-left,0px));top:9px}.s-uhr{right:calc(18px + env(safe-area-inset-right,0px));top:11px}.s-uhr time{font-size:26px;font-weight:400}.s-uhr time small{font-size:15px}.s-uhr p{margin-top:3px;font-size:12.5px}
 body[data-ls] #meldung{top:5px;min-height:50px}body[data-ls]:not([data-form=klein]) #app>:is(main,#fuss){max-width:calc(100vw - 2*var(--sb) - 48px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px));padding-inline:0}
 body[data-ls]:not([data-form=klein],[data-q],[data-wort]):not(:has(#log .karte)):not(:has(#tat .taste)) #buehne{height:max(90px,calc(100*var(--vh) - 62px - 122px))!important}
 #fuss{padding-bottom:var(--bs)}#ohrzeile{min-height:0;margin-top:2px}#leiste{grid-auto-columns:64px;gap:14px}#leiste .knopf span{width:58px;height:58px}#leiste .knopf small{font-size:12.5px}body[data-glas] #sprich::before{top:29px;width:112px;height:112px;margin:-56px 0 0 -56px}}
`}));
/* true, wenn die eine Seite zu sehen ist. Dann stehen Chat, Kalender und Aufgaben schon da und brauchen kein Fenster. */
PFADE.plus??='M12 5.500v13M5.500 12h13';
function seiteDa(){return'ls'in B&&B.form!=='klein'}
/* steht der gesprochene Text lesbar im Chat daneben? */
function seiteLiest(){return seiteDa()&&!('q'in B)}

const SEITE=(()=>{
 const K={},IDS={Chat:'chat',Plan:'kalender',Heute:'heute',Mitteilungen:'meldungen'};let offen='';
 /* ---- Karten ---- */
 const taste=(name,zeichen,f,kl='')=>el('button',{class:kl,'aria-label':name,on:{click:e=>{e.stopPropagation();f(e)}}},icon(zeichen));
 function sk(id,name,...k){const r=el('small'),g=taste(name+' vergrößern','weit',()=>gross(id));const e=el('section',{class:'sk sk-'+id,'aria-label':name},el('header',{},el('h2',{text:name}),r,g),...k);K[id]={e,r,g,name,h:e.querySelector('h2'),key:''};
  return e}
 const such=el('input',{type:'text','aria-label':'Im Chat suchen',placeholder:'Suchen',autocomplete:'off',enterkeyhint:'search'}),suchF=el('form',{class:'such',hidden:true,on:{submit:e=>{e.preventDefault();suche()}}},such),neu=el('input',{type:'text','aria-label':'Neue Aufgabe',placeholder:'Neue Aufgabe',autocomplete:'off',enterkeyhint:'done'}),neuF=el('form',{class:'such',hidden:true,on:{submit:e=>{e.preventDefault();const t=neu.value.trim();neu.value='';if(t)neueAufgabe(t)}}},neu),
  /* hier setzt sich das Bild zum Thema zusammen (22-bilder.js) */
  bildF=el('div',{class:'sk-bild'});
 const roll=()=>el('div',{class:'rolle'}),cR=roll(),kR=roll(),hR=roll(),mR=roll(),monat=el('div',{class:'sk-monat'}),wetterP=el('div'),ton=el('canvas',{'aria-hidden':'true'}),feld=el('input',{id:'nachricht',type:'text','aria-label':'Nachricht an Leo',placeholder:'Nachricht an Leo',autocomplete:'off',enterkeyhint:'send'}),
  form=el('form',{on:{submit:e=>{e.preventDefault();const t=feld.value.trim();feld.value='';if(!t&&!bildDatei)return;getippt=true;setzFrei(false);frage(t);setTimeout(()=>{chatZ();unten()},30)}}},feld,el('button',{'aria-label':'Senden'},icon('hoch')));cR.setAttribute('role','log');
 const links=el('div',{class:'spalte l'},sk('chat','Chat',suchF,cR,form),sk('kalender','Kalender',monat,kR)),rechts=el('div',{class:'spalte r'},sk('heute','Heute wichtig',wetterP,neuF,bildF,hR),sk('ton','Ton',ton),sk('meldungen','Mitteilungen',mR));K.ton.g.remove();
 const uhrT=document.createTextNode(''),uhrH=el('small'),datum=el('p'),zahnK=el('button',{class:'rund s-zahn','aria-label':'Einstellungen',on:{click:e=>{if(e.detail)e.currentTarget.blur();offenT()?fensterZu():blatt('Einstellungen')}}},icon('zahn')),uhrE=el('div',{class:'s-uhr'},el('time',{},uhrT,uhrH),datum);
 $('log').parentElement.after(el('div',{id:'seite'},zahnK,uhrE,el('div',{class:'s-band'},links,rechts)));[zahnK,...links.children,...rechts.children,uhrE].forEach((e,i)=>e.style.setProperty('--i',i));
 K.kalender.r.after(taste('Voriger Monat','pfeil',()=>blaettern(-1),'zurueck'),taste('Nächster Monat','pfeil',()=>blaettern(1)),taste('Termin eintragen','plus',()=>{if(offen!=='kalender')gross('kalender');const f=$('fform');f.hidden=!f.hidden;if(!f.hidden){$('fdatum').value=iso(W||jetzt());$('fname').focus()}},'von'));
 K.chat.r.after(taste('Im Chat suchen','suche',()=>{if(offen!=='chat')gross('chat');suchF.hidden=!suchF.hidden;if(suchF.hidden){such.value='';suche()}else such.focus()}));
 K.heute.r.after(taste('Aufgabe eintragen','plus',()=>{if(offen!=='heute')gross('heute');neuF.hidden=!neuF.hidden;if(!neuF.hidden)neu.focus()},'dazu'));
 {const f=$('fform');monat.after(f);f.addEventListener('submit',()=>setTimeout(()=>{if(!$('fname').value){f.hidden=true;zeig()}},40))}

 function gross(id){const zu=offen===id;if(offen){K[offen].e.classList.remove('sk-voll');K[offen].g.setAttribute('aria-label',K[offen].name+' vergrößern');K[offen].g.replaceChildren(icon('weit'))}offen=zu||!id?'':id;if(offen){const k=K[offen];k.e.classList.add('sk-voll');k.g.setAttribute('aria-label',k.name+' verkleinern');k.g.replaceChildren(icon('weg2'));if(id==='meldungen')gelesen()}if(offen!=='chat')suchZu();if(offen!=='kalender')$('fform').hidden=true;if(offen!=='heute')neuF.hidden=true;zeig();unten()}
 const zu=()=>{if(!offen)return false;gross(offen);return true};
 /* eine Karte leuchtet auf, wenn die Antwort dort steht */
 /* liegt sie außerhalb des Fensters, rückt sie zuerst ins Bild */
 const roller=e=>[e.parentNode,e.parentNode.parentNode].find(x=>x.scrollHeight>x.clientHeight+4&&/auto/.test(getComputedStyle(x).overflowY)),herbei=e=>{const R=roller(e);if(!R||offen)return;const a=e.getBoundingClientRect(),b=R.getBoundingClientRect(),v=a.bottom>b.bottom?Math.min(a.bottom-b.bottom+10,a.top-b.top):a.top<b.top?a.top-b.top:0;if(v)R.scrollBy({top:v,behavior:ruhig?'auto':'smooth'})};
 let hinZeit=0;function hin(...l){hinZeit=Date.now();l.forEach((id,i)=>setTimeout(()=>{const e=K[id].e;if(l.length<2)herbei(e);e.classList.remove('hin');void e.offsetWidth;e.classList.add('hin');setTimeout(()=>e.classList.remove('hin'),1600)},i*700));return true}
 const mal=(id,ziel,L)=>{const k=L.map(e=>e.outerHTML).join('');if(K[id].key===k)return false;K[id].key=k;ziel.replaceChildren(...L);return true},rechtsZ=(id,t)=>{if(K[id].r.textContent!==t)K[id].r.textContent=t};

 /* ---- Chat: alles, was gesagt wurde, und was gerade gesagt wird. Älteres kommt beim Hochschieben. ---- */
 let mehr=0,holt=false;const amBoden=()=>cR.scrollHeight-cR.scrollTop-cR.clientHeight<70,unten=()=>cR.scrollTop=cR.scrollHeight;
 function lebend(l){const q=zug?.ich||'',a=zug?.u.text||'',z=l.at(-1),da=z&&q&&z.ich.toLowerCase()===q.toLowerCase()&&(!a||z.er===a||B.z==='ruhe'),da2=z&&!q&&a&&z.er===a;
  return B.z==='hoert'?live?[[live,'cich']]:[]:da||da2||!q&&!a?[]:[[q,'cich'],[a||(B.z==='denkt'?'…':''),'cer']]}
 function chatZ(){if(gesucht)return;const l=chatZeilen(0,24+mehr),L=[];let tag='';for(const z of l){const t=tagText(z.zeit);if(t!==tag)L.push(el('p',{class:'z',text:tag=t}));if(z.ich)L.push(el('p',{class:'cich',text:z.ich,'data-zeit':z.zeit}));if(z.er&&z.er!=='(leer)')L.push(el('p',{class:'cer',text:z.er}))}
  for(const[t,c]of lebend(l))if(t)L.push(el('p',{class:c,text:gross1(t)}));if(!L.length)L.push(el('p',{class:'leer',text:'Noch wurde nichts gesprochen.'}));const b=amBoden(),h=cR.scrollHeight-cR.scrollTop;if(mal('chat',cR,L)){if(b)unten();else if(holt)cR.scrollTop=cR.scrollHeight-h}holt=false}
 const gross1=t=>t.charAt(0).toUpperCase()+t.slice(1);cR.addEventListener('scroll',()=>{if(cR.scrollTop<40&&!holt&&mehr<2000&&cR.scrollHeight>cR.clientHeight+60){holt=true;mehr+=30;setTimeout(chatZ,60)}},{passive:true});

 /* Suche über den ganzen Chat und alle Listen; ein Treffer im Chat springt an die Stelle */
 let gesucht='';async function suche(){const q=such.value.trim();gesucht=q;if(!q){cR.classList.remove('sucht');K.chat.key='';mehr=0;chatZ();return unten()}const T=await sucheAlles(q);if(gesucht!==q)return;cR.classList.add('sucht');K.chat.key='';cR.replaceChildren(...(T.length?T.map(v=>el('button',{class:'fund',on:{click:()=>{suchZu();v.f()}}},v.t,el('small',{text:v.a}))):[el('p',{class:'leer',text:'Nichts gefunden.'})]));cR.scrollTop=0}
 const suchZu=()=>{such.value='';suchF.hidden=true;gesucht='';cR.classList.remove('sucht');K.chat.key=''};such.addEventListener('input',suche);
 function stelle(z){suchZu();if(offen!=='chat')gross('chat');const l=chatZeilen(0,1e6),i=l.findIndex(v=>v.zeit>=z);mehr=Math.max(0,l.length-i-24+6);K.chat.key='';chatZ();const e=cR.querySelector(`[data-zeit="${z}"]`);if(e){cR.scrollTop=Math.max(0,e.offsetTop-cR.offsetTop-60);e.classList.add('treffer');setTimeout(()=>e.classList.remove('treffer'),2600)}}

 /* ---- Kalender ---- */
 let M=null,W=null;const blaettern=n=>{const j=M||jetzt();M=new Date(j.getFullYear(),j.getMonth()+n,1);W=null;kalZ()},wegT=(l,v)=>taste('Löschen: '+(v.name||v.text||''),'weg2',()=>l.weg(v),'weg1');
 function tag(d){W=d?tagNull(d):null;M=d?new Date(d.getFullYear(),d.getMonth(),1):null;kalZ();return hin('kalender')}
 function kalZ(){const J=jetzt(),m=M||J,v=new Date(m.getFullYear(),m.getMonth(),1),e=new Date(m.getFullYear(),m.getMonth()+1,1),n=Math.round((e-v)/864e5),heute=iso(J),hat=new Set(eintraege(v,e).map(x=>x.d.getDate())),titel=gross1(m.toLocaleDateString('de-DE',{month:'long',year:'numeric'}));if(K.kalender.h.textContent!==titel)K.kalender.h.textContent=titel;
  const T=[...['Mo','Di','Mi','Do','Fr','Sa','So'].map(t=>el('small',{text:t,'aria-hidden':'true'})),...Array.from({length:n},(_,i)=>{const t=new Date(m.getFullYear(),m.getMonth(),i+1),k=iso(t);return el('button',{class:[k===heute?'heut':k<heute?'vorbei':'',hat.has(i+1)?'hat':'',W&&k===iso(W)?'wahl':''].filter(Boolean).join(' '),text:String(i+1),style:i?'':`grid-column:${(t.getDay()+6)%7+1}`,tabindex:(W&&W.getMonth()===m.getMonth()&&W.getFullYear()===m.getFullYear()?k===iso(W):m.getMonth()===J.getMonth()&&m.getFullYear()===J.getFullYear()?k===heute:!i)?'0':'-1','aria-label':t.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'})+(hat.has(i+1)?', mit Eintrag':''),on:{click:()=>{W=W&&iso(W)===k?null:t;kalZ()}}})})],k=T.map(x=>x.className+x.textContent).join();if(monat.dataset.k!==k){monat.dataset.k=k;monat.replaceChildren(...T)}
  const f=W&&feiertagAm(W),l=(W?eintraege(W,plusTage(W,1)):eintraege(tagNull(),plusTage(tagNull(),42))).filter(x=>W||!x.zeit||+x.d>=+J-36e5).slice(0,offen==='kalender'?60:8),L=[];let a='';
  if(f)L.push(el('h3',{text:FNAME(f)}));for(const x of l){const t=gross1(W?W.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'}):kkTag(x.d));if(t!==a)L.push(el('h3',{text:a=t}));L.push(el('div',{class:'sk-z'},el('b',{text:x.zeit?uhr(x.d):'Tag'}),el('span',{text:x.text}),x.liste&&x.v&&x.liste!==fremdKal?wegT(x.liste,x.v):null))}
  if(!l.length)L.push(el('p',{class:'leer',text:W?`${gross1(W.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'}))}: nichts eingetragen.`:'In den nächsten Wochen ist nichts eingetragen.'}));mal('kalender',kR,L)}

 monat.addEventListener('keydown',e=>{const n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key],L=[...monat.querySelectorAll('button')],b=n&&L[L.indexOf(document.activeElement)+n];if(!n)return;e.preventDefault();e.stopPropagation();b?.focus()});

 /* ---- Heute wichtig: Überfälliges, heutige Termine, Fälliges, dann was sonst offen ist ---- */
 const haken=(an,name,f)=>el('button',{class:'sk-h'+(an?' an':''),'aria-label':(an?'Wieder öffnen: ':'Erledigt: ')+name,on:{click:f}}),aufZ=(a,em='',kl='')=>el('div',{class:['sk-z',a.erledigt?'ab':'',kl].filter(Boolean).join(' ')},haken(a.erledigt,a.text,()=>{if(!a.erledigt)klang(...TON.fertig);aufgaben.setze({...a,erledigt:a.erledigt?0:Date.now()})}),el('span',{text:gross1(a.text)}),em?el('em',{class:em==='heute'?'jetzt':'',text:em}):null,wegT(aufgaben,a));
 const zeichenFuer=e=>/Rechnung/.test(e.art)?'geld':/Erinnerung/.test(e.art)?'glocke':/Wecker/.test(e.art)?'wecker':/Geburtstag/.test(e.art)?'herz':/Termin/.test(e.art)?'uhr':'kalender';
 function wetterZ(){const d=typeof wetterMerk==='object'&&wetterFrisch()?wetterMerk.d:null,h=d&&wetterHeute(d)||{},j=d?.jetzt||{},g=j.grad??h.max;if(g==null&&!j.wort&&!h.wort)return null;const f=j.lage||h.lage,r=[h.regen!=null?`Regen ${h.regen} %`:'',h.menge?liter(h.menge):'',h.ab?`ab ${h.ab.replace(/^0/,'').replace(/:00$/,'')} Uhr`:''].filter(Boolean).join(', '),F=(d.tage||[]).filter(t=>t.tag>iso(jetzt())&&(t.min!=null||t.max!=null||t.wort)).slice(0,2);
  return el('div',{class:'sk-wetter'},f?icon('w-'+f):icon('wetter'),el('b',{text:g!=null?gradZ(g):''}),el('p',{},gross1(j.wort||h.wort||''),el('small',{text:[r,d.ort].filter(Boolean).join(', ')})),F.length?el('div',{class:'sk-folge'},...F.map(t=>el('span',{},el('i',{text:tagAus(t.tag).toLocaleDateString('de-DE',{weekday:'short'}).replace('.','')}),t.lage?icon('w-'+t.lage):null,gradZ(t.min,t.max)||gross1(t.wort||''),t.regen!=null?el('em',{text:t.regen+' %','aria-label':`Regen ${t.regen} Prozent`}):null))):null,offen==='heute'?wetterQuelle(d):null)}
 /* ---- Das Thema der Antwort: Stichpunkte, Zahlen, Wetter. Mit der nächsten Frage oder eine Weile nach dem letzten Wort kommt der Tag zurück. ---- */
 let thema=null;K.heute.g.before(taste('Zurück zu heute','weg2',()=>{WK.zu=zug;seitenWeg()},'thzu'));
 const nameH=t=>{K.heute.name=t;K.heute.h.textContent=t;K.heute.e.setAttribute('aria-label',t);K.heute.g.setAttribute('aria-label',t+(offen==='heute'?' verkleinern':' vergrößern'))};
 function themaZeig(art,k){const titel=k.querySelector(':scope>h3>span')?.textContent||'Dazu',body=[...k.children].filter(e=>e.tagName!=='H3');
  const neu=!thema||thema.art!==art||thema.titel!==titel;thema={art,titel};K.heute.key='';nameH(titel);K.heute.e.classList.add('sk-thema');neuF.hidden=true;wetterP.hidden=true;rechtsZ('heute','');body.forEach((e,i)=>neu?e.style.setProperty('--n',i):e.style.animation='none');hR.replaceChildren(...body);if(neu)hR.scrollTop=0}
 function themaWeg(){if(!thema)return;thema=null;nameH('Heute wichtig');K.heute.e.classList.remove('sk-thema');wetterP.hidden=false;hR.scrollTop=0;heuteZ()}

 function heuteZ(){if(thema)return;const L=[],l=lage(),h=l.filter(e=>e.t<=0),bald=l.filter(e=>e.t>0&&e.t<=3),frischAb=aufgaben.items.filter(a=>a.erledigt&&a.erledigt>Date.now()-6e4),rest=offene().filter(a=>!a.frist&&!/^einkauf$/i.test(a.projekt||''));let n=0;
  const z=(e,em)=>{const kl=e.t<0?'spaet':'';if(e.liste===aufgaben)return aufZ(e.v,em,kl);if(e.art==='Rechnung')return el('div',{class:'sk-z '+kl},haken(false,e.text+' bezahlt',()=>{klang(...TON.fertig);const f=e.v;rechnungAb(f);toast(f.name+' ist als bezahlt vermerkt.','Rückgängig',()=>fristen.setze(f))}),el('span',{text:e.text}),el('em',{class:em==='heute'?'jetzt':'',text:em}));return el('div',{class:'sk-z '+kl},icon(PFADE[zeichenFuer(e)]?zeichenFuer(e):'uhr'),el('span',{text:e.text}),el('em',{text:em}))};
  for(const e of h){n++;L.push(z(e,e.t<0?'überfällig':e.zeit?uhr(e.d):e.liste===aufgaben||e.art==='Rechnung'?'heute':''))}for(const a of frischAb)L.push(aufZ(a));if(!L.length)L.push(el('p',{class:'leer',text:'Heute steht nichts Dringendes an.'}));
  if(bald.length){L.push(el('h3',{text:'Demnächst'}));for(const e of bald.slice(0,offen==='heute'?20:4))L.push(z(e,(e.t===1?'morgen':gross1(e.d.toLocaleDateString('de-DE',{weekday:'short'}).replace('.','')))+(e.zeit?' '+uhr(e.d):'')))}
  if(rest.length){L.push(el('h3',{text:'Offen'}));for(const a of rest.slice(0,offen==='heute'?60:8))L.push(aufZ(a,a.projekt||''))}
  rechtsZ('heute',n?`${n} offen`:'');mal('heute',hR,L);const w=wetterZ(),k=w?.outerHTML||'';if(wetterP.dataset.k!==k){wetterP.dataset.k=k;wetterP.replaceChildren(...(w?[w]:[]))}}

 /* ---- Mitteilungen und neue Post ---- */
 let auf='';const gelesen=()=>{for(const m of mitteilungen.items)if(m.neu)mitteilungen.setze({...m,neu:false})};
 function meldZ(){const voll=offen==='meldungen',R=rechnungen(),P=kkFrisch().slice(0,voll?12:3),alle=mitteilungen.items.slice(-60).reverse().filter(m=>!R.some(([,f])=>String(m.id).startsWith('f-'+f.id.replace(/[^\w-]/g,'-')))),geld=alle.filter(m=>m.fach==='Finanzen'),rest=alle.filter(m=>m.fach!=='Finanzen').slice(0,voll?40:9),l=[...geld,...rest],n=l.filter(m=>m.neu).length+R.length,L=[];
  /* offene Rechnungen haben ihr eigenes Abteil. Bezahlen kann Leo nicht, nur als bezahlt vermerken. */
  if(voll&&(R.length||geld.length))L.push(el('h3',{text:'Finanzen'}));
  for(const[d,f]of R)L.push(el('div',{class:'sk-z neu geld'},el('small',{},el('i',{style:'font-style:normal',text:voll?(inTagen(d)<0?'überfällig':'offen'):'Finanzen'}),inTagen(d)<0?spaetS(d):'fällig '+sagTag(d)),el('span',{text:f.name+(f.betrag?', '+euro(f.betrag):'')}),voll?el('div',{class:'tun'},el('button',{text:'Bezahlt','aria-label':f.name+' ist bezahlt',on:{click:e=>{e.stopPropagation();rechnungAb(f);toast(f.name+' ist als bezahlt vermerkt.','Rückgängig',()=>fristen.setze(f))}}})):null));
  for(const m of P)L.push(el('button',{class:'sk-z neu',on:{click:()=>frage2('Lies die Mail von '+m.name,()=>postVor(m))}},el('small',{},el('i',{style:'font-style:normal',text:'Mail von '+m.name}),m.zeit?wannMit(m.zeit):''),el('span',{text:m.betreff})));
  for(const m of l){if(voll&&m===rest[0]&&L.length)L.push(el('h3',{text:'Mitteilungen'}));const b=auf===m.id,z=el('div',{class:['sk-z',m.neu?'neu':'',b?'auf':''].filter(Boolean).join(' '),role:'button',tabindex:'0','aria-expanded':String(b),on:{click:()=>{auf=b?'':m.id;if(m.neu)mitteilungen.setze({...m,neu:false});meldZ()},keydown:e=>{if(e.key==='Enter'&&e.target===e.currentTarget)e.currentTarget.click()}}},el('small',{},el('i',{style:'font-style:normal',text:m.quelle||'Leo'}),wannMit(m.zeit)),el('span',{text:m.text}));
   if(b){const t=(x,f)=>el('button',{text:x,on:{click:e=>{e.stopPropagation();f()}}});z.append(el('div',{class:'tun'},m.start?t('Starten',()=>{mitteilungen.setze({...m,start:''});frage(m.start)}):null,m.routine?t('Routine anlegen',()=>{routinen.setze({text:gross1(m.routine),zeit:'07:00',tage:'alle'});mitteilungen.setze({...m,routine:''});toast('Ab morgen um sieben.')}):null,t('An mein WhatsApp',()=>{SEITE.zu();frage2('An mein WhatsApp',()=>selbstKarte(m.text))}),t('Entfernen',()=>mitteilungen.weg(m))))}L.push(z)}
  if(!L.length)L.push(el('p',{class:'leer',text:'Keine Mitteilungen.'}));rechtsZ('meldungen',n+P.length?`${n+P.length} neu`:'');mal('meldungen',mR,L)}

 /* ---- Ton: Wellen, so hoch wie die Stimme laut ist. Sie laufen von der Mitte nach außen, bei Stille ist die Linie flach. Der Verlauf liegt in festen Schritten
    von einer Sechzigstelsekunde, damit die Linie auch bei wenigen Bildern je Sekunde glatt bleibt. ---- */
 const H=new Float32Array(256);let hz=0,hAlt=0,hRest=0,glatt1=0;const hoch=d=>{let s=0;for(let k=-2;k<=2;k++){const q=Math.max(0,d+k*1.6),i=Math.floor(q),f=q-i;s+=H[(hz-i+512)%256]*(1-f)+H[(hz-i-1+512)%256]*f}return s/5};
 function malTon(t){const w=ton.clientWidth,h=ton.clientHeight;if(!w||!h)return;const D=Math.min(2,devicePixelRatio||1);if(ton.width!==Math.round(w*D)||ton.height!==Math.round(h*D)){ton.width=Math.round(w*D);ton.height=Math.round(h*D)}
  const ion=B.z==='spricht',roh=ion?LAUT.ion():LAUT.ich(),dt=Math.min(.25,t-hAlt);hAlt=t;for(hRest+=dt*60;hRest>=1;hRest--){glatt1+=(roh-glatt1)*(roh>glatt1?.3:.13);H[hz=(hz+1)%256]=LAUT.hoehe(glatt1)}
  const g=ton.getContext('2d'),m=h/2,F=KERN.hell?(ion?'20,60,120':'10,92,203'):ion?'226,241,255':'114,208,255';g.setTransform(D,0,0,D,0,0);g.clearRect(0,0,w,h);g.lineJoin='round';const P=Array.from({length:Math.ceil(w/4)+1},(_,i)=>hoch(i*4/w*24));
  for(const[f,v,ph,a,b,k]of[[2.3,5.2,1.9,.24,1.2,.62],[3.4,-6.4,.7,.42,1.4,.8],[2.8,8.2,0,1,2.2,1]]){g.beginPath();for(let x=0;x<=w;x+=2){const u=x/w*2-1,d=Math.abs(u),e=Math.cos(d*Math.PI/2)**1.3,p=P[Math.round(d*w/4)],y=m+p*e*k*(m-3)*Math.sin(u*f*Math.PI*1.7+(ruhig?0:t*v)+ph);x?g.lineTo(x,y):g.moveTo(x,y)}
   const c=g.createLinearGradient(0,0,w,0);c.addColorStop(0,`rgba(${F},${a*.12})`);c.addColorStop(.5,`rgba(${F},${a})`);c.addColorStop(1,`rgba(${F},${a*.12})`);g.strokeStyle=c;g.lineWidth=b;g.stroke()}
  if(runde%3===0)rechtsZ('ton',ion?'Leo spricht':LAUT.wort(glatt1)||(B.mik==='an'?'hört zu':B.mik==='wartet'?'bereit':'aus'))}

 let runde=0,bv=0;
 function bild(ms){requestAnimationFrame(bild);if(document.hidden||!seiteDa())return;const t=ms/1e3;if(t-bv<.0145)return;bv=t;runde++;const J=new Date(),u=J.toLocaleTimeString('de-DE');if(uhrT.data!==u)uhrT.data=u;const hs=','+String(Math.floor(J.getMilliseconds()/10)).padStart(2,'0');if(runde%2)uhrH.textContent=hs;malTon(t)}
 /* schieben sich die Felder über das Hologramm, tritt es zurück, damit die Schrift lesbar bleibt */
 links.parentNode.addEventListener('scroll',e=>{const s=e.target.scrollTop;$('app').style.setProperty('--da',(1-.86*klemm(s/150)).toFixed(3))},{passive:true});for(const s of[links,rechts])s.addEventListener('scroll',()=>s.style.setProperty('--auf',Math.min(26,s.scrollTop)+'px'),{passive:true});
 /* sobald Leo antwortet, rücken Hologramm und Chat wieder ins Bild */
 let zugVor=null;function takt(){if(document.hidden||!seiteDa())return;if(zug!==zugVor){if(zug&&!offen&&Date.now()-hinZeit>1500)for(const x of[links.parentNode,links])if(x.scrollTop>4)x.scrollTo({top:0,behavior:ruhig?'auto':'smooth'});zugVor=zug}LAUT.pflege();chatZ();const n=jetzt(),t=n.toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long',year:'numeric'});if(datum.textContent!==t)datum.textContent=t;}
 function zeig(){if(!seiteDa())return;chatZ();kalZ();heuteZ();meldZ()}
 function schreib(){if(innerWidth<1000&&offen!=='chat')gross('chat');feld.focus({preventScroll:true})}
 function an(){B.ls='';B.lsaus='';mass();setTimeout(zeichne,40);zeig();unten();requestAnimationFrame(bild);setInterval(takt,250);setInterval(zeig,2e4);let n=0;const u=setInterval(()=>{if(auftaktOffen()&&++n<250)return;clearInterval(u);zeig();unten();delete B.lsaus;B.lsan='';setTimeout(()=>delete B.lsan,2400)},120)}
 return{an,bildF,thema:themaZeig,themaWeg,zeig,hin,tag,stelle,gross,zu,schreib,feld,IDS,karten:K,get offen(){return offen}}})();

addEventListener('keydown',e=>{if(e.key==='Escape'&&seiteDa()&&!offenT()&&B.z==='ruhe'&&SEITE.zu())e.stopImmediatePropagation()},true);
/* das Wetter als ein Feld: jetzt groß, heute mit Einzelheiten, jeder weitere Tag in einer Zeile, zuletzt die Quelle */
function wetterFeld(d){const h=wetterHeute(d),zeile=t=>[gradZ(t.min,t.max),t.wort?gross(t.wort):'',t.regen!=null?`${t.lage==='schnee'?'Schnee':'Regen'} ${t.regen} %`:''].filter(Boolean).join(', '),T=d.tage.filter(t=>t.tag>iso(jetzt())&&zeile(t)),k=wetterKopf(d)||wkKarte(d.ort||'Draußen','weg');
 k.append(...[h&&tagWerte(h,1),T.length?el('dl',{},...T.flatMap(t=>[el('dt',{text:inTagen(tagAus(t.tag))>1?tagAus(t.tag).toLocaleDateString('de-DE',{weekday:'long'}):'Morgen'}),el('dd',{text:zeile(t)})])):null,wetterQuelle(d)].filter(Boolean));return k}
/* Wird nach einem Land gefragt, stehen dessen Angaben schon im Feld, während Leo noch nachdenkt */
{const s=sacheZeigen;sacheZeigen=function(){const r=s(),l=r&&HOLO.sache?.form==='land'&&HOLO.jetzt?.land;if(l&&zug&&KK.landZug!==zug&&!WK.art){KK.landZug=zug;landKarte(l)}return r}}
/* Leertaste kurz: Gespräch an oder aus. Gehalten: Leo hört zu, solange sie gedrückt ist, und antwortet beim Loslassen. */
{let h=null;addEventListener('keydown',e=>{if(e.code!=='Space'||e.repeat||e.metaKey||e.ctrlKey||e.altKey||/INPUT|TEXTAREA|SELECT|BUTTON|^A$/.test(e.target.tagName)||'b'in B)return;h=!frei&&B.z==='ruhe'?Date.now():null},true);
addEventListener('keyup',e=>{if(e.code!=='Space'||!h)return;const lang=Date.now()-h>450;h=null;if(!lang||!hoert||mitschrift)return;setzFrei(false);const zu=()=>{if(hoert)live.trim()?ohrStopp():halt()};live.trim()?zu():setTimeout(zu,900)})}
beimStart(()=>SEITE.an());
