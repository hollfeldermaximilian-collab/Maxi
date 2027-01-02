/* Stimme: spricht, noch während die Antwort entsteht. Vier Wege, der beste vorhandene zählt:
   huelle  die eigene App spricht, mit demselben Modell
   eigen   Leos eigene Stimme, auf diesem Gerät gerechnet (quelle/stimme)
   geraet  eine Stimme des Geräts
   claude  die Claude-Stimme
   Gewechselt wird nur zwischen zwei Antworten, außer der laufende Weg fällt aus. */
const LOKAL={de:'de-DE',en:'en-US',es:'es-ES',fr:'fr-FR',it:'it-IT',pt:'pt-PT',nl:'nl-NL',pl:'pl-PL',tr:'tr-TR',ru:'ru-RU',uk:'uk-UA',ar:'ar-SA',ja:'ja-JP',zh:'zh-CN',ko:'ko-KR',cs:'cs-CZ',hr:'hr-HR',el:'el-GR',sv:'sv-SE',da:'da-DK',no:'nb-NO',ro:'ro-RO',hu:'hu-HU',hi:'hi-IN'};
let tts=null,ttsTon=null,ttsNein=false,ttsPause=0,ttsSpr=null,rede=null,zeilNr=0;
const gStimmen=c=>(self.speechSynthesis?.getVoices()||[]).filter(v=>v.lang.toLowerCase().replace('_','-').startsWith(c)),stimmen=()=>gStimmen('de');
/* Männerstimmen des Geräts, die natürlichsten zuerst */
const MANN=['Markus (Premium)','Yannick (Premium)','Markus (Enhanced)','Yannick (Enhanced)','Viktor (Enhanced)','Markus','Yannick','Viktor','Conrad','Killian','Florian','Christoph','Martin','Stefan','Reed','Rocko','Eddy'];
const mann=()=>{const v=stimmen();return MANN.map(n=>v.find(q=>q.name.includes(n)&&!/Martina/.test(q.name))).find(Boolean)},beste=()=>{const v=stimmen();return v.find(q=>'g:'+q.name===E.stimme)||mann()||v[0]};

/* ---------- Aussprache. Im Untertitel bleibt der geschriebene Text. ---------- */
/* für jede Stimme: Abkürzungen, Zeichen, Einheiten */
const MASSWORT={'km/h':'Kilometer pro Stunde','m/s':'Meter pro Sekunde','Mbit/s':'Megabit pro Sekunde','MBit/s':'Megabit pro Sekunde','Gbit/s':'Gigabit pro Sekunde','MB/s':'Megabyte pro Sekunde',kWh:'Kilowattstunden',mAh:'Milliamperestunden',kW:'Kilowatt',kcal:'Kilokalorien',GHz:'Gigahertz',MHz:'Megahertz',Hz:'Hertz',TB:'Terabyte',GB:'Gigabyte',MB:'Megabyte',kB:'Kilobyte',km:'Kilometer',cm:'Zentimeter',mm:'Millimeter','m²':'Quadratmeter',qm:'Quadratmeter','m³':'Kubikmeter',kg:'Kilogramm',mg:'Milligramm',ml:'Milliliter',hPa:'Hektopascal','Std.':'Stunden','Min.':'Minuten','Sek.':'Sekunden',min:'Minuten',ms:'Millisekunden',m:'Meter',g:'Gramm',l:'Liter',h:'Stunden',s:'Sekunden',t:'Tonnen',W:'Watt',V:'Volt'};
const EINZAHL={Kilowattstunden:'Kilowattstunde',Milliamperestunden:'Milliamperestunde',Kilokalorien:'Kilokalorie',Stunden:'Stunde',Minuten:'Minute',Sekunden:'Sekunde',Millisekunden:'Millisekunde',Tonnen:'Tonne'},TAGK={Mo:'Montag',Di:'Dienstag',Mi:'Mittwoch',Do:'Donnerstag',Fr:'Freitag',Sa:'Samstag',So:'Sonntag'};
const AUSS=[[/(?<![\p{L}\d])L\.\s?E\.\s?O(?:\.|(?!\p{L}))/gu,(a,i,s)=>/\.$/.test(a)&&NEUERSATZ.test(s.slice(i+a.length))?'Leo.':'Leo'],[/(?<=(?:unter|auf|über|siehe|von|bei) )https?:\/\/(?:www\.)?([\w.-]+)\S*?(?=[.,;:!?)]*(?:\s|$))/gi,'$1'],[/https?:\/\/\S+/g,''],[/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,m=>m.replace('@',' ät ').replace(/\./g,' Punkt ').replace(/_/g,' Unterstrich ').replace(/-/g,' Minus ')],[/(?<=[\wäöü])\.(?=(?:de|com|org|net|at|ch|eu|info|io|app|tv)(?![\wäöüß]))/g,' Punkt '],[/\[([^\]]*)\]/g,'$1'],[/[„“”"»«]/g,''],[/\bz\. ?B\./g,'zum Beispiel'],[/\bd\. ?h\./g,'das heißt'],[/\bu\. ?a\./g,'unter anderem'],[/\bz\. ?T\./g,'zum Teil'],[/\bi\. ?d\. ?R\./g,'in der Regel'],[/\bu\. ?U\./g,'unter Umständen'],[/\bo\. ?ä\./gi,'oder ähnlich'],[/\bs\. ?o\./g,'siehe oben'],[/\bv\. ?Chr\./g,'vor Christus'],[/\bv\. ?a\./g,'vor allem'],[/\bu\. ?v\. ?m\./g,'und vieles mehr'],[/\bz\. ?Zt?\./g,'zurzeit'],[/\bn\. ?Chr\./g,'nach Christus'],
 [/\bbzw\./g,'beziehungsweise'],[/\bca\./g,'circa'],[/\busw\./g,'und so weiter'],[/\betc\./g,'et cetera'],[/\bggf\./g,'gegebenenfalls'],[/\binkl\./g,'inklusive'],[/\bzzgl\./g,'zuzüglich'],[/\bevtl\./g,'eventuell'],[/\bbzgl\./g,'bezüglich'],[/\bvgl\./g,'vergleiche'],[/\bmind\./g,'mindestens'],[/\bmax\./g,'maximal'],[/\blt\. /g,'laut '],[/\bgeb\. (?=\d)/g,'geboren '],[/\bNr\. ?(?=\d)/g,'Nummer '],[/\bAbs\. ?(?=\d)/g,'Absatz '],[/\bKap\. ?(?=\d)/g,'Kapitel '],[/\bArt\. ?(?=\d)/g,'Artikel '],[/\bAbb\. ?(?=\d)/g,'Abbildung '],[/\bS\. ?(?=\d)/g,'Seite '],[/\bPLZ\b/g,'Postleitzahl'],[/\bHbf\b/g,'Hauptbahnhof'],[/\bSt\. (?=[A-ZÄÖÜ])/g,'Sankt '],[/\bvs\. ?/g,'gegen '],[/Ø ?/g,'durchschnittlich '],[/ [–-] (?=[A-ZÄÖÜ][\wäöüß. ]{2,24} \d{1,2}:\d{1,2}(?!\d| ?Uhr))/g,' gegen '],[/(?<![\d.,])([12]),(\d\d) ?m(?![\wäöüß²³/])/g,(a,b,c)=>`${b} Meter${+c?' '+ +c:''}`],[/\bTel\.:? ?(?=[\d+])/g,'Telefon '],[/\bDr\. /g,'Doktor '],[/\bProf\. /g,'Professor '],[/\bHr\. /g,'Herr '],[/\bFr\. (?=[A-ZÄÖÜ])/g,'Frau '],[/([Ss])tr\./g,'$1traße'],[/\bMwSt\.?/g,'Mehrwertsteuer'],
 [/\b(Mo|Di|Mi|Do|Fr|Sa|So)\.?,? (?=\d{1,2}\.)/g,(a,t)=>TAGK[t]+', '],[/(\d{4})-(\d\d)-(\d\d)/g,'$3.$2.$1'],[/§\s?/g,'Paragraf '],[/\s?&\s?/g,' und '],[/(\d)\s?[×x]\s?(?=\d)/g,'$1 mal '],[/ [+] (?=\d)/g,' plus '],[/ = /g,' gleich '],[/ [*] (?=\d)/g,' mal '],
 [/(\d)\s?Mio\.?(?= ?€)/g,'$1 Millionen'],[/(\d)\s?Mrd\.?(?= ?€)/g,'$1 Milliarden'],[/(\d)\s?Mio\./g,'$1 Millionen'],[/(\d)\s?Mrd\./g,'$1 Milliarden'],[/(\d)\s?Tsd\./g,'$1 Tausend'],[/(Millionen|Milliarden) ?€/g,'$1 Euro'],
 [/\$ ?(\d[\d.]*?)(?:[.,](\d\d))?(?![.,]?\d)/g,(a,b,c)=>b+' Dollar'+(+c?' '+ +c:'')],[/\b24\/7\b/g,'24 7'],[/(?<![\d/])(\d{1,3})\/(\d{1,3})(?![\d/])/g,(a,b,c)=>/^(?:1\/[234]|2\/3|3\/4)$/.test(a)?a:`${b} von ${c}`],[/(\d)\s?x(?![\wäöüß])/g,'$1 mal'],[/(?<!\d)0,(\d\d)\s?(?:€|Euro)/g,(a,c)=>+c+' Cent'],[/(\d+),(\d\d)\s?(?:€|Euro)/g,(a,b,c)=>c==='00'?`${b} Euro`:`${b} Euro ${+c}`],[/€\/(?=\p{L})/gu,'€ pro '],[/(\d)\s?€/g,'$1 Euro'],[/(\d)\s?°\s?C?(?![\wäöüß])/g,'$1 Grad'],[/(\d)\s?‰/g,'$1 Promille'],[/(\d)\s?%/g,'$1 Prozent'],
 [/(?<![\d:])(\d{1,2}):(\d\d) ?(Min|Std|Stunden|h)(?:uten|\.)?(?![\wäöüß])/g,(a,b,c,e)=>{const m=e==='Min';return`${+b} ${m?'Minute':'Stunde'}${+b===1?'':'n'}${+c?` und ${+c} ${m?'Sekunde':'Minute'}${+c===1?'':'n'}`:''}`}],[/\b(\d{1,2})[:.](\d\d)(?::\d\d)? ?Uhr\b/g,(a,b,c)=>`${+b} Uhr${+c?' '+ +c:''}`],[/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g,(a,b,c)=>`${+b} Uhr${+c?' '+ +c:''}`],[/(\d{1,2}):(\d{1,2})(?![\d:])/g,'$1 zu $2'],
 [new RegExp(`(\\d)\\s?(${Object.keys(MASSWORT).map(k=>k.replace(/[./]/g,'\\$&')).join('|')})(?![\\wäöüß/])`,'g'),(a,z,e,i,t)=>z+' '+(/(?:^|[^\d.,])1$/.test(t.slice(0,i+1))&&EINZAHL[MASSWORT[e]]||MASSWORT[e])],
 [/(\d\.?)\s?[–-]\s?(?=\d)/g,(a,b,i,t)=>/[\d/)]\s?-\s?\d{3,}$/.test(t.slice(0,i+b.length)+a.slice(b.length)+(t.slice(i+a.length).match(/^\d+/)||[''])[0])&&/^\+?0/.test(t.slice(0,i+1).match(/[+\d\s/()-]+$/)?.[0].trim()||'')?a:b+' bis '],[/(^|\s)[-−–](?=\d)/g,'$1minus '],[/\s[–—]\s/g,', '],[/\s\/\s/g,', '],[/\s?\(([^)]{2,})\)/g,', $1,'],[/,\s*([.,!?;:])/g,'$1'],[/[*_#]+/g,''],[/\n+/g,' ']];
const sprechbar=t=>AUSS.reduce((a,[r,f])=>a.replace(r,f),t).replace(/\s+/g,' ').trim();

/* nur für Leos eigene Stimme: Zahlen in Worten, Namen so, wie sie auf Deutsch klingen */
const EINER=['null','eins','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf','dreizehn','vierzehn','fünfzehn','sechzehn','siebzehn','achtzehn','neunzehn'],ZEHNER=['','','zwanzig','dreißig','vierzig','fünfzig','sechzig','siebzig','achtzig','neunzig'];
function zahlwort(n,eins='eins'){n=Math.round(n);if(n===1)return eins;if(n<20)return EINER[n];if(n<100){const e=n%10,z=ZEHNER[n/10|0];return e?(e===1?'ein':EINER[e])+'und'+z:z}
 if(n<1e3)return(n<200?'ein':EINER[n/100|0])+'hundert'+(n%100?zahlwort(n%100,eins):'');if(n<1e6)return zahlwort(n/1e3|0,'ein')+'tausend'+(n%1e3?' '+zahlwort(n%1e3,eins):'');
 for(const[g,e,m]of[[1e12,'Billion','Billionen'],[1e9,'Milliarde','Milliarden'],[1e6,'Million','Millionen']])if(n>=g){const k=Math.floor(n/g);return(k===1?'eine '+e:zahlwort(k)+' '+m)+(n%g?' '+zahlwort(n%g,eins):'')}}
const jahrwort=n=>n>1099&&n<2000?zahlwort(n/100|0)+'hundert'+(n%100?zahlwort(n%100):''):zahlwort(n);
const ordnung=(n,e)=>{const r=n%100;return n>99&&r?zahlwort(n-r)+ordnung(r,e):({1:'erst',3:'dritt',7:'siebt',8:'acht'}[n]||(n<20?EINER[n]+'t':zahlwort(n)+'st'))+e};
/* „am dritten“, „der dritte“, „dritter“: das Wort davor entscheidet */
const ordEnde=v=>{const w=(v.match(/([\p{L}]+)[,.]?\s*$/u)||[])[1]||'';if(/^(?:der|die|das|eine|diese[r]?|jede[r]?|jene[r]?|meine|deine|ihre|seine|unsere)$/i.test(w))return'e';if(/^(?:am|vom|zum|zur|im|beim|dem|den|des|einem|einen|einer|ab|seit|bis|nach|vor|jeden|jedem|diesem|diesen|nächsten|letzten|und|oder)$/i.test(w))return'en';return/tag$|^mittwoch$/i.test(w)&&/(?:^|\s)(?:am|vom|den|dem|ab|bis|zum|seit)\s+\p{L}+,?\s*$/iu.test(v)?'en':'er'};
const tagwort=(v,d)=>{const e=ordEnde(v);return(e==='en'&&/(?:tag|mittwoch),\s*$/i.test(v)?'den ':'')+ordnung(+d,e)};
const MONATSNAMEN=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'],MONRE=MONATSNAMEN.join('|');
const einsVor=(v,w)=>{const weib=/(?:e|ung|heit|keit|ion|tät|schaft|ei)$/.test(w)&&!/^(?:Name|Ende|Auge|Junge|Kunde|Kollege|Euro|Käse|Gebäude|Interesse)$/.test(w),wem=/(?:^|\s)(?:in|vor|nach|seit|mit|von|zu|bei|aus|ab)\s*$/i.test(v);return weib?wem?'einer':'eine':wem&&!/^(?:Uhr|Euro|Grad|Prozent|Cent|Dollar|bis|Komma|zu|mal|plus|minus)$/.test(w)?'einem':'ein'};
/* Abkürzungen mit Buchstabennamen („Deh-Hah-Ell“): gemessen in fast jedem Fall verständlich, als „DHL“ nur in jedem zweiten. Ohne Selbstlaut immer, sonst nur die bekannten; NATO oder PIN bleiben Wörter. */
const BUCHSTABE={A:'Ah',B:'Beh',C:'Zeh',D:'Deh',E:'Eh',F:'Eff',G:'Geh',H:'Hah',I:'Ih',J:'Jott',K:'Kah',L:'Ell',M:'Emm',N:'Enn',O:'Oh',P:'Peh',Q:'Kuh',R:'Err',S:'Ess',T:'Teh',U:'Uh',V:'Vau',W:'Weh',X:'Iks',Y:'Ypsilon',Z:'Zett'};
const BUCHSTABIERT=/^(?:AOK|LED|LTE|ARD|FAQ|USB|AGB|UPS|CEO|GPU|CPU|SUV|HDMI|ETF|ADAC|URL|API|UKW|ICE|ABS|EKG|CDU|CSU|IHK|UHD|AMD|EDV|DAK|SAP|DSGVO|EZB|UVP|AG|OHG|UG|IP|UV|ISBN|EAN|DAB)$/;
const wort=(w,s)=>[new RegExp(`(?<!\\p{L})(?:${w})(?!\\p{L})`,'gu'),s];
/* Schreibweisen, die im Vergleich eindeutig besser verstanden wurden als die richtige. „Sir“ wird „Sürr“ geschrieben: Der Laut liegt
   zwischen dem deutschen i und dem englischen Sir und am weitesten weg von „sehr“ (erster Formant 378 statt 538 Hertz bei „Sörr“). Wie geschrieben gelesen wird „sehr“ daraus. */
const NAMEN=[wort('Sir','Sürr'),wort('OK|Ok|ok','Okay'),wort('[Mm]ac ?OS','Mack OS'),wort('Router','Ruhter'),[/(?<!\p{L})((?:Süd|Nord|Ost|West|Zentral|Mittel|Vorder)(?:ost|west)?)(asien|amerika|afrika|europa)(?!\p{L})/gu,(_,x,y)=>x+' '+y[0].toUpperCase()+y.slice(1)],[/(?<!\p{L})(?:Neu-)?Delhi(?!\p{L})/gu,w=>w[0]==='N'?'Neu Dehli':'Dehli'],wort('Wen','Wehn'),wort('KI','K.I.'),wort('ID','Ei-Di'),wort('RAM','Ramm'),wort('TÜV','Tüff'),wort('GmbH','GMBH'),[/(?<!\p{L})(?:Kfz|Lkw|Pkw)(?!\p{Ll})/gu,a=>a.toUpperCase()],
 [/(?<!\p{L})([A-Z]{2,5})(s?)(?!\p{L})/gu,(a,w,s)=>/[AEIOU]/.test(w)&&!BUCHSTABIERT.test(w)?a:[...w].map(c=>BUCHSTABE[c]).join('-')+s]];
/* Geläufige Wörter aus Küche, Technik, Reise, Wetter und Alltag, an denen die Stimme hängen blieb: je Wort bis zu fünf Schreibweisen gesprochen und mit zwei Hörern
   verglichen. Eine Mehrzahl auf s oder n läuft mit. Für „Spaghetti Bolognese“ wurden zwanzig Schreibweisen verglichen, auch nach Lautung und Betonung. */
const ANDERS={Gnocchi:'Njokki',Tagliatelle:'Talja-Telle',Ciabatta:'Tschabatta',"[Pp]enne all['’]arrabbiata":'Penne all Arrabiata',Zucchini:'Zukkini',Cappuccino:'Capputschino','Latte [Mm]acchiato':'Latte Makkiato',Baguette:'Bagette','Crème fraîche':'Kräm Fräsch','Crème brûlée':'Crem Brüleh',Quinoa:'Kinoa',
 'Worcester(?:shire)?(?:sauce|soße)':'Wustersoße',Prosciutto:'Proschutto',Focaccia:'Fokatscha',Mascarpone:'Mascarpohne',Brownie:'Brauni',Smoothie:'Smusie',Mayonnaise:'Majonäse',Gyros:'Güros',Paella:'Pa-Elja',Nachos:'Nattschos',Quesadilla:'Kesadija',Ratatouille:'Ratatuije',
 Quiche:'Kisch',Filet:'Filee',Chardonnay:'Schardonnee',Merlot:'Merloh','Jogh?urt':'Jogurtt',Cornflakes:'Kornflejks',Toast:'Tohst',Workout:'Wörk-Aut',Coach:'Koutsch',Charts:'Tscharts','Iron Man':'Eiron Männ',PayPal:'Pej-Päl',Homeoffice:'Home Office',
 Bugatti:'Buggatti',Peugeot:'Pö-Schoh',Renault:'Renoh','Citro[ëe]n':'Zitroän',Toyota:'Toiota',Jaguar:'Jaguahr',Mallorca:'Majorka','Rio de Janeiro':'Rio de Janehro',Shanghai:'Schanghai',Seoul:'Seh-Uhl',Marrakesch:'Marra-Kesch',Bordeaux:'Bordoh',Beyoncé:'Bijonßeh',
 Nieselregen:'Niesel-Regen',Glatteis:'Glatt Eis',Schneeregen:'Schnee-Regen','Windböen':'Wind Böhen',Restaurant:'Restorang',Chance:'Schangse',Jalousie:'Schalusie',Accessoire:'Axessoahr',Rendezvous:'Rondewu',Tour:'Tuhr',Massage:'Massaasche',Chirurg:'Chirurk',Charakter:'Karakter'};
/* Eigennamen, an denen die Stimme scheiterte. Je Name wurden bis zu neun Schreibweisen gesprochen und wieder abgehört; das hier wurde am zuverlässigsten verstanden. */
const EIGENNAMEN=[wort('Mercedes','Mercédes'),wort('Taycan','Teikan'),wort('Chiron','Schiron'),wort('Revuelto','Rewuelto'),[/(?<!\p{L})Model ([SXY])(?!\p{L})/gu,(_,b)=>'Modell '+{S:'Ess',X:'Iks',Y:'Ypsilon'}[b]],wort('Koenigsegg','Köhnigs-Egg'),wort('McLaren','Meck-Lahren'),wort('Harley[ -]Davidson','Harli Dävidsen'),wort('Harley','Harli'),wort('Rolls[ -]Royce','Rohls Reuss'),
 wort('ChatGPT|Chat GPT','Tschätt-Dschi-Pi-Tih'),wort('GPT','Dschi-Pi-Tih'),wort('MacBook','Mäckbuck'),wort('(?<=Mäckbuck )Air','Ähr'),wort('[KC]olosseum','Koloseum'),[/(?<!\p{L})[Tt]riceratops(?!\p{L})/gu,'Tri-Zeratops'],
 wort('Spaghetti','Spagetti'),wort('Bolognese','Bolonjehse'),
 ...Object.entries(ANDERS).map(([w,s])=>[new RegExp(`(?<!\\p{L})(?:${w})(n?s?)(?!\\p{L})`,'gu'),(_,e)=>s+e])];
/* Namen, die in ihrer eigenen Sprache besser klingen. Leos eigene Stimme liest ‹it:…› italienisch; die anderen bekommen die Umschrift. */
const FREMDNAMEN=[['it','Leonardo da Vinci',()=>'Leonardo da Wintschi'],['es','Real Madrid',()=>'Reh-Al Madritt'],['it','Parmigiano',()=>'Parmidschano'],['fr','Bouillon',()=>'Bulljong'],['fr','Louis Vuitton',()=>'Luih Wüitonn'],
 ['es','Buenos Aires',()=>'Buenos Ayres'],['fr','Versailles',()=>'Wer-Sai'],['fr','[Cc]roissants?',w=>'Kruassong'+(/s$/.test(w)?'s':'')]].map(([k,m,f])=>[wort(m)[0],k,f]);
/* Englische Wörter, deutsch umschrieben: nur für Stimmen, die nicht mitten im Satz die Sprache wechseln können. Leos eigene kann es, siehe zweisprachig(). */
const UMSCHRIFT=[wort('Xcode','Iks-Kohd'),wort('Chrome','Krohm'),wort('Gmail','G-Mail'),wort('Wi-?Fi','Wai-Fai'),wort('Headset','Hedset'),wort('Home ?[Oo]ffice','Hohm-Offis')];
const ZIFFERN=/(?<![\w,.])(?:\+\d{1,3}|0)(?:[\s/()-]*\d){6,}(?!\w)/g,zifferweise=s=>s.split('').map(c=>EINER[c]).join(' ');
/* „Heinrich VIII.“ ist der Achte, „Teil III“ die Drei */
const ROEM={I:1,V:5,X:10},roemisch=s=>[...s].reduce((a,c,i,l)=>a+(ROEM[c]<ROEM[l[i+1]]?-1:1)*ROEM[c],0),HERRSCHER=/^(?:Heinrich|Friedrich|Wilhelm|Ludwig|Karl|Otto|Philipp|Georg|Charles|Elisabeth|Katharina|Paul|Benedikt|Leo|Pius|Franz|Alexander|Peter|Ramses|Napoleon)$/;
/* wechselt: Diese Stimme liest ‹…› englisch */
function lautschrift(t,sp='de',wechselt=false){if(sp!=='de')return t;
 t=t.replace(/(?<!\p{L})(\p{Lu}\p{Ll}+) (X{0,2}(?:IX|IV|VI{1,3}|I{2,3})|X{1,2}[VI])(?!\p{L})(\.(?= \p{Ll}))?/gu,(a,v,z,p)=>{const n=roemisch(z);if(!p&&!HERRSCHER.test(v))return v+' '+n;const o=ordnung(n,'e');return`${v} ${/(?:a|e|th)$/.test(v)?'die':'der'} ${o[0].toUpperCase()+o.slice(1)}`})
  .replace(ZIFFERN,m=>sagNummer(m).replace(/\d+/g,zifferweise)).replace(/(?<=(?:Code|PIN|TAN|PLZ|Postleitzahl|Kennung|Durchwahl|Nummer|Kennwort)(?: ist| lautet| war)?:? )\d{4,}(?![\d,.]*\d)/g,zifferweise)
  .replace(/(?<=(?:Version|Fassung|OS|Android|Kapitel|Abschnitt|Punkt|Python|Windows) )\d+(?:\.\d+)+/g,m=>m.split('.').map(n=>zahlwort(+n)).join(' Punkt '))
  .replace(/(?:(?<![\d.,/])(\d+) ?)?(?:½|(?<![\d/.,])1\/2(?![\d/]))(?: (\p{L}+))?/gu,(a,z,w,i,s)=>{if(z)return(+z===1?'ein':zahlwort(+z))+'einhalb'+(w?' '+w:'');if(!w)return'einhalb';const e=einsVor(s.slice(0,i),w);return(e!=='ein'?e+(e==='eine'?' halbe ':' halben '):/^(?:Kilo|Jahr|Pfund|Dutzend|Glas|Brot|Gramm|Kilogramm|Blech|Ei)$/.test(w)?'ein halbes ':/(?:^|[.,:;!?]\s*)$/.test(s.slice(0,i))?'ein halber ':'einen halben ')+w})
  .replace(/(?<![\d.,/])(\d{1,3})[ -]?mal(?! ?\d)(?![\wäöüß])/g,(a,z)=>zahlwort(+z,'ein')+'mal').replace(/(?<![\d.,])(1\d\d)(?![\d.,]*\d)/g,(a,z,i,s)=>/^11[02567]$/.test(z)&&/(?:notruf|nummer|unter|wähle[n]?|die|rufen sie|ruf)\s*$/i.test(s.slice(0,i))&&!/^\s*(?:Euro|Grad|Prozent|Kilo|Meter|Minuten|Stunden|Tage)/.test(s.slice(i+3))?zifferweise(z):a)
  .replace(/(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d\d(?!\d)))?(?!\d)/g,(a,d,m,j,i,s)=>+d<32&&+d&&+m<13&&+m?tagwort(s.slice(0,i),d)+' '+MONATSNAMEN[m-1]+(j?' '+jahrwort(j.length<4?2e3+ +j:+j):''):a)
  .replace(new RegExp(`(\\d{1,2})\\.(?= (?:bis|und|oder) (?:zum )?\\d{1,2}\\.)`,'g'),(a,d,i,s)=>tagwort(s.slice(0,i),d))
  .replace(new RegExp(`(\\d{1,2})\\. ?(${MONRE})(?: (\\d{4}))?`,'g'),(a,d,m,j,i,s)=>tagwort(s.slice(0,i),d)+' '+m+(j?' '+jahrwort(+j):''))
  .replace(/^(\d{1,2})\. (?=\p{L})/gu,(a,d)=>+d<13?['','Erstens','Zweitens','Drittens','Viertens','Fünftens','Sechstens','Siebtens','Achtens','Neuntens','Zehntens','Elftens','Zwölftens'][+d]+', ':a)
  .replace(/(?<![\d.,])(\d{1,3})\.(?= (?:\p{Lu}?\p{Ll}|FC |SC |SV |OG(?!\p{L})))/gu,(a,d,i,s)=>/(?:^|[(,;:.!?]\s*|(?<!\p{L})(?:d(?:er|ie|as|em|en|es)|diese[rnms]?|jede[rnm]?|[mdsk]?eine?[rnms]?|ihre?[rnm]?|unsere?[rnm]?|am|vom|zum|zur|im|ins|beim|und|oder|bis|ab|seit|nächste[rn]?|letzte[rn]?)\s+)$/iu.test(s.slice(0,i))?ordnung(+d,ordEnde(s.slice(0,i))):a)
  .replace(new RegExp(`((?:Jahr(?:e|es)?|seit|anno|Sommer|Winter|Herbst|Frühjahr|Frühling|geboren|Ende|Anfang|Mitte|${MONRE}) |\\()(1[1-9]\\d\\d)(?![\\d.,]*\\d)`,'g'),(a,v,j)=>v+jahrwort(+j)).replace(/(?<![\d.,/-])(1[1-9]\d\d)(?=[.!?;:,)]*(?:$|\s(?!\p{Lu}|\d|bis )))/gu,(a,j)=>jahrwort(+j))
  .replace(/(?<!\d)([12]\d\d\d)(?=er(?![\wäöüß]))/g,(a,j)=>jahrwort(+j)).replace(/(?<![\d,.])\d{1,3}(?:[.\u202f\u00a0]\d{3})+(?!\d)/g,m=>m.replace(/\D/g,''))
  .replace(/(?<!\d)([13])\/4(?!\d)/g,(a,b)=>(b==='1'?'ein':'drei')+' Viertel').replace(/(?<!\d)([12])\/3(?!\d)/g,(a,b)=>(b==='1'?'ein':'zwei')+' Drittel').replace(/¼/g,'ein Viertel').replace(/¾/g,'drei Viertel')
  .replace(/(\d+),(\d+)/g,(a,b,c)=>zahlwort(+b)+' Komma '+zifferweise(c)).replace(/(\p{Lu})(?=\d)/gu,'$1 ').replace(/(\d)(?=\p{Lu}(?!\p{Ll}))/gu,'$1 ')
  .replace(/(?<!\d)0\d+/g,zifferweise).replace(/(\d+)(?:(\s+)(\p{L}+))?/gu,(a,z,l,w,i,s)=>(z.length>12?zifferweise(z):+z===1&&w&&!/(?<!\p{L})\p{Lu} $/u.test(s.slice(0,i))&&!/^(?:und|oder|ist|war|hat|kann|wird|bis|von|mit|für|in|im|an|am|auf|zu|aus|bei|vor|nach|als|wie|aber)$/.test(w)?einsVor(s.slice(0,i),w):zahlwort(+z,w&&/^(?:Uhr|Euro|Cent|Grad|Dollar|Prozent)$/.test(w)?'ein':'eins'))+(l||'')+(w||''));
 t=(wechselt?[...EIGENNAMEN,...NAMEN]:[...UMSCHRIFT,...EIGENNAMEN,...NAMEN]).reduce((a,[r,f])=>a.replace(r,f),t);
 for(const[r,k,f]of FREMDNAMEN)t=t.replace(r,w=>wechselt?`‹${k}:${w}›`:f(w));return wechselt?t.split(/(‹\p{Ll}{2}:[^›]*›)/u).map((s,i)=>i%2?s:zweisprachig(s)).join(''):t}
/* Ende Aussprache */

const ABK=/(?:^|[\s(.])(?:z|B|d|h|u|a|o|s|i|R|ca|bzw|usw|etc|Dr|Prof|Nr|St|Str|S|Abs|Kap|Art|Abb|vs|v|Tel|inkl|evtl|ggf|max|min|mind|Min|Std|Sek|Mio|Mrd|Tsd|vgl|Hr|Fr|\d{1,2}|[IVX]{2,5})$/;
/* Der Name schreibt sich „L.E.O.“ und spricht sich „Leo“. Sein letzter Punkt beendet den Satz nur, wenn danach erkennbar ein neuer beginnt. */
const NEUERSATZ=/^["“”)]*(?:\s*$|\s*\n|\s+[„"]?(?:Ich|Sie|Du|Er|Es|Wir|Man|Der|Die|Das|Den|Dem|Ein|Eine|Einen|Wie|Was|Wer|Wo|Wann|Warum|Womit|Welche[rnsm]?|Ihr|Ihre|Mein|Meine|Soll|Kann|Darf|Bitte|Guten|Gute|Willkommen|Heute|Dafür|Dazu|Damit|Danach|Dann|Hier|Und|Oder|Aber|Womöglich|Vielleicht|Zu|Im|In|Am|An|Auf|Mit|Für|Bei|Wenn|Sobald|Lassen|Sagen|Nennen|Fragen|Möchten|Haben|Sind|Ist)(?!\p{L}))/u,NAMEENDE=/(?<!\p{L})L\.\s?E\.\s?O$/u,
 satzEnden=t=>{const l=[];for(const m of t.matchAll(/[.!?…]+["“”)]*(?=\s)|:(?=\s)|\n/g)){const vorn=t.slice(0,m.index);if(m[0][0]==='.'&&(m[0]==='.'&&ABK.test(vorn)&&!NAMEENDE.test(vorn)||NAMEENDE.test(vorn)&&(!NEUERSATZ.test(t.slice(m.index+1))||/^\s*$/.test(t.slice(m.index+1))/* da kann noch etwas kommen */)))continue;l.push(m.index+m[0].length)}return l};

/* ---------- Wer spricht? ---------- */
/* Immer dieselbe Stimme: Leos eigene. Solange sie lädt oder das Ja zum Laden fehlt, wartet die Antwort kurz oder steht als Text da, eine andere springt nicht ein.
   Nur wenn sie auf diesem Gerät endgültig nicht geht, spricht eine andere, und dann bleibt es bei dieser einen. */
let ersatzWeg='',huellFehl=0;const fremdeGewaehlt=()=>/^g:/.test(E.stimme),hofft=()=>!huelle&&/^(?:aus|sucht|laedt|wartet)$/.test(kehle.stand)&&!fremdeGewaehlt();
function wegFuer(sp,nicht){const darf=w=>!nicht?.has(w),de=sp==='de',g=self.speechSynthesis&&(de||gStimmen(sp).length)&&darf('geraet')?'geraet':null;
 if(kannHuelle('stimme.sprich')&&huellFehl<3){if(darf('huelle'))return'huelle';if(de)return null}if(g&&de&&stimmen().some(v=>'g:'+v.name===E.stimme))return g;
 if(KEHLSPR.includes(sp)){if(hofft())return null;if(kehle.stand==='bereit')return darf('eigen')&&kehleBereit(sp)?'eigen':null}
 const c=darf('claude')&&tts&&(!ttsTon||ttsTon.on)&&(de||!ttsSpr||ttsSpr.includes(sp))?'claude':null,w={geraet:g,claude:c}[de?ersatzWeg:'']||(de&&ersatzWeg&&nicht?.has(ersatzWeg)?null:g&&de&&mann()?g:c||g);
 return w==='claude'&&Date.now()<=ttsPause?de?null:g:w}
const SELBST=/^(?:huelle|eigen)$/,eigenerMund=()=>SELBST.test(wegFuer('de')||'')||hofft()||kehle.stand==='bereit'&&!fremdeGewaehlt(),/* nur, was die Technik nicht hergibt, und Aufträge vom Handy (50-fern): Abschalten lässt sich seine Stimme nicht */stumm=()=>HAKEN.nurText()||!eigenerMund()&&(ttsNein||!!ttsTon&&ttsTon.war&&!ttsTon.on);
/* alte Werte und „tiefer“ nennen noch eine Claude-Stimme: Dann gilt die zuletzt gewählte eigene weiter */
let ionNr=lies('ionstimme',1);const ionStimme=()=>{const m=/^ion:([123])$/.exec(E.stimme);if(m&&+m[1]!==ionNr)leg('ionstimme',ionNr=+m[1]);return ionNr};
const stimmhoehe=()=>Math.round(Math.max(.88,Math.min(1.16,1+(E.tiefe-.75)*.3))*1e3)/1e3;
let tempoC=lies('takt',{claude:14.5,geraet:15});

/* „mund“ nimmt wachsenden Text entgegen und spricht fertige Sätze sofort. Rechnet das Gerät langsam und geht der Vorrat aus, rechnet die eigene Stimme schon am ersten Teilsatz; zu hören ist er erst, wenn der Rest feststeht (satzDa). Ein einzelnes Wort zwischen zwei Kommas, etwa die Anrede, bleibt am Satzteil davor. */
function mund(n,u,sp='de'){let voll='',da=0;const r=rede=vorige={nr:n,u,sp,zeilen:[],offen:0,zu:false,weg:null,leer:true,voll:'',bis:0};angehalten=null;mundLeise(false);
 const los=(...enden)=>{const l=[];for(const b of enden){const t=voll.slice(da,b);if(LESBAR.test(t))l.push([t,da]);da=b}if(l.length)sprich(r,l)};
 return{sprache(c){r.sp=c;u.e.lang=c},setz(t){r.voll=voll=sauber(t);u.setz(voll);if(stumm()){u.alles();return}const w=r.weg||wegFuer(r.sp),e=satzEnden(voll.slice(da)).map(i=>i+da),l=e.at(-1);if(l&&(r.leer||w!=='claude'||l-da>220))los(r.leer&&!da?e[0]:l);else if(!l&&w==='eigen'&&last2()>.35){const m=/^[^]{14,90}?[,;](?=\s+\S*[^\s,;.!?]\s)/.exec(voll.slice(da));if(m&&kehleRest(r)<rechnet((voll.length-da)/15)+.6)los(da+m[0].length)}},
  zwischen(t){if(!stumm()&&r.leer)sprich(r,[[t,-1]])},
  ende(t){r.voll=voll=sauber(t);u.setz(voll);r.zu=true;if(stumm()){u.alles();redeAus(r,Math.min(1500,300+voll.length*6));return}const l=[];for(let a=da;a<voll.length;){const e=satzEnden(voll.slice(a)).map(i=>i+a).filter(i=>i-a<=420);l.push(a=voll.length-a<=420||!e.length?Math.min(voll.length,a+1900):e.at(-1))}los(...l);if(r.offen<=0)redeAus(r)}}}
const sagt=(r,l)=>{if(r.weg==='eigen')kehleSagt(r,l);else if(r.weg==='huelle')huelleSagt(r,l);else if(r.weg==='claude')claudeSagt(r,l);else if(r.weg==='geraet')l.forEach(geraetSagt);else if(hofft()&&KEHLSPR.includes(r.sp))kehleHoffe(r,l);else verstummt(r)};
/* Die Stimme ist gleich so weit: Die Antwort wartet bis zu acht Sekunden auf sie. Dauert das Laden länger, steht der Text sofort da. */
const nochSek=()=>{const s=(performance.now()-kehle.start)/1e3;return kehle.stand!=='laedt'?2:kehle.da>=kehle.ganz?2:s<1?3:(kehle.ganz-kehle.da)*s/Math.max(1,kehle.da)+2};
function kehleHoffe(r,l){const neu=!r.hofft;(r.hofft??=[]).push(...l);if(!neu)return;/* gleich nach dem Öffnen gefragt: nicht erst auf den ruhigen Moment zum Laden warten */if(kehle.stand==='aus')kehleLaden();const seit=performance.now(),u=setInterval(()=>{const weg=()=>{clearInterval(u);const l=r.hofft.filter(z=>!z.aus);r.hofft=null;return l};if(r!==rede||r.fertig||angehalten?.r===r)return weg();
  if(!hofft()){const l=weg();r.weg=wegFuer(r.sp,r.nicht);return l.length?sagt(r,l):verstummt(r)}if(performance.now()-seit>8e3||nochSek()>8||kehle.stand==='wartet'){weg();verstummt(r);if(kehle.stand==='laedt'&&!kehle.gesagt){kehle.gesagt=true;toast(`Meine Stimme lädt einmalig: ${megabyte(kehle.da)} von ${megabyte(kehle.ganz)} Megabyte.`)}}},120)}
function sprich(r,l){if(r.nr!==nr)return;const zs=l.map(([t,von])=>({id:'z'+(++zeilNr),roh:t,text:sprechbar(t),von,len:t.length,r})).filter(z=>z.text);if(!zs.length)return;r.zeilen.push(...zs);r.offen+=zs.length;r.leer=false;if(angehalten?.r===r&&angehalten.l){angehalten.l.push(...zs);return}r.weg??=wegFuer(r.sp);if(r.sp==='de'&&/^(?:geraet|claude)$/.test(r.weg)&&!fremdeGewaehlt())ersatzWeg=r.weg;sagt(r,zs)}
function zeileAus(z){if(z.aus)return;z.aus=true;const r=z.r;r.offen--;if(z.von>=0)hoerbar(r,z.von+z.len-1);if(z.start&&z.len>25&&tempoC[r.weg]){const d=(performance.now()-z.start)/1e3,c=z.text.length/d/E.tempo;if(c>8&&c<26){tempoC[r.weg]=tempoC[r.weg]*.7+c*.3;leg('takt',tempoC)}}if(r.dran===z)r.dran=null;if(r.offen<=0&&r.nr===nr){r.leer=true;if(r.zu)redeAus(r);else if(B.z==='spricht')setz('denkt')}}
/* der Untertitel läuft mit: bei der eigenen Stimme nach dem wirklichen Ton, sonst nach Meldung oder gelerntem Sprechtempo */
let taktUhr=0;function takt(){const r=rede,z=r?.dran;if(r?.weg==='eigen'&&!r.fertig&&r.zeilen.some(q=>!q.aus))return kehleTakt(r);if(!z||!tempoC[r.weg]){clearInterval(taktUhr);taktUhr=0;return}if(z.genau)return;const u=(performance.now()-z.start)/1e3*tempoC[r.weg]*E.tempo/z.text.length;if(z.von>=0)hoerbar(r,z.von+Math.min(.97,u)*z.len);if(u>1.12&&r.weg==='claude'&&!r.meldet){const w=r.zeilen[r.zeilen.indexOf(z)+1];if(w)beginnt(w)}}
const beginnt=z=>{const r=z.r;if(r.nr!==nr||z.start)return;for(const v of r.zeilen){if(v===z)break;zeileAus(v)}z.start=performance.now();r.dran=z;gesagtes.push([Date.now(),z.text]);if(gesagtes.length>12)gesagtes.shift();taktUhr||=setInterval(takt,40);if(B.z!=='spricht')setz('spricht')};
function redeAus(r,warte=0){if(r.nr!==nr||r.fertig)return;r.fertig=true;r.u.fertig();tonart(false);kehleGuete(r);setTimeout(()=>{if(r.nr===nr){setz('ruhe');nachRede(r.nr);kehleVorrat();kehleFrag()}},warte)}

/* ---------- Leos eigene Stimme: gerechnet in quelle/stimme/arbeiter.js, hier geladen, geschnitten und abgespielt ---------- */
const kehle={stand:'aus',da:0,ganz:0,fest:.15,je:.4,w:null,inhalt:null,nr:0,ruf:new Map(),hat:new Set(),art:'',mal:0,wackel:0,seit:0,rand:1.15,sorge:1.15,start:0,tote:0,war:false};
/* So viele Sekunden rechnet dieses Gerät an einem Stück. Über LAHM müsste jede Rede lange auf sich warten lassen: Dann spricht auf diesem Gerät dauerhaft eine andere Stimme. */
const LAHM=1.3,rechnet=s=>kehle.fest+kehle.je*s,last2=()=>rechnet(2)/2,kennung=()=>kehle.inhalt.teile.map(t=>t.sha256.slice(0,8)).join('');
const KEHLSPR='de en es fr it pt nl pl tr ru uk ar ja ko cs hr el sv da ro hu hi bg fi et lt lv sk sl id vi'.split(' ');
const megabyte=n=>Math.round(n/1e6),sparsam=()=>!!navigator.connection?.saveData||/2g|3g/.test(navigator.connection?.effectiveType||'');
const kehleBereit=sp=>TONWEG.frei&&kehle.stand==='bereit'&&KEHLSPR.includes(sp)&&(ac?.state==='running'||navigator.userActivation?.hasBeenActive!==false);
/* Sie lädt von selbst im Hintergrund. Im Sparmodus erst nach dem Ja, es sei denn, sie liegt schon hier. */
const kehleMoeglich=()=>/^https?:/.test(new URL('stimme/',document.baseURI).href)&&self.Worker&&self.DecompressionStream&&(self.AudioContext||self.webkitAudioContext);
async function kehleLaden(ja){if(huelle||/sucht|laedt|bereit/.test(kehle.stand))return;const wo=new URL('stimme/',document.baseURI).href;kehle.stand='sucht';
 if(!kehle.inhalt&&kehleMoeglich())kehle.inhalt=await fetch(wo+'inhalt.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).catch(()=>null);
 const i=kehle.inhalt;if(!i?.teile)return kehleAus('fehlt');kehle.ganz=i.bytes;
 if(!ja&&sparsam()&&await caches.open('ion-stimme').then(c=>c.keys()).then(l=>i.teile.some(t=>!l.some(q=>q.url.endsWith(t.sha256)))).catch(()=>true))return kehleAus('wartet');
 /* schon gemessen und zu langsam? Dann eine Woche lang gar nicht erst laden */
 const m=lies('kehlmass',null);if(!ja&&m?.v===kennung()&&m.f>LAHM&&Date.now()-m.z<6048e5){kehle.je=m.f;kehle.fest=0;return kehleAus('langsam')}
 /* Ist das Gerät beim Laden zweimal ausgestiegen, etwa mangels Speicher, versucht es Leo nicht noch einmal ungefragt */
 const probe=ja?0:lies('kehlprobe',0);if(probe>1)return kehleAus('kaputt');leg('kehlprobe',probe+1);
 kehle.stand='laedt';LEBT.marke('Stimme','lädt');kehle.start=performance.now();kehle.da=0;kehle.mal=0;kehleZeig();try{const neuer=()=>new Worker(wo+'arbeiter.js',{type:'module'}),w=kehle.w=neuer();let port=null;
  /* ab sechs Kernen rechnet ein zweiter Arbeiter mit, am Handy nicht: Dort reicht der Speicher für zwei nicht sicher */
  if(!MOBIL&&navigator.hardwareConcurrency>5){const k=new MessageChannel(),n=kehle.w2=neuer();n.onerror=e=>e.preventDefault();n.postMessage({art:'neben',port:k.port2},[k.port2]);port=k.port1}
  w.onmessage=({data:d})=>{if(kehle.w===w)KEHLRUF[d.art]?.(d)};w.onerror=e=>{e.preventDefault();if(kehle.w===w)kehleStirbt()};w.postMessage({art:'laden',wo,port},port?[port]:[])}catch{kehleAus('kaputt')}}
/* Bricht sie mitten im Betrieb weg, startet sie neu und spricht dort weiter, wo sie war. Erst beim dritten Mal gilt sie als kaputt. */
function kehleStirbt(){if(!kehle.war||++kehle.tote>2)return kehleAus('kaputt');kehleAus('aus');kehleLaden(true)}
addEventListener('pagehide',()=>{if(kehle.stand==='laedt')leg('kehlprobe',0)});
function kehleAus(s){if(s!=='sucht'&&s!=='laedt')leg('kehlprobe',s==='kaputt'?lies('kehlprobe',0):0);if(s!=='wartet'){kehle.w?.terminate();kehle.w2?.terminate();kehle.w=kehle.w2=null;kehle.ruf.clear();LEBT.marke('Stimme','')}kehle.stand=s;if(rede?.weg==='eigen'&&rede.st)kehleBricht(rede.st);stimmZeig();zeigTon();zeigSysteme()}
/* Fällt ein Stück aus, ist erst zu hören, was schon fertig ist. Dann setzt sie am Satzanfang neu an (kehleTakt). */
const kehleBricht=l=>{for(const s of l)if(!s.b&&!s.fertig)s.weg=true;taktUhr||=setInterval(takt,40)};
const KEHLRUF={stand(d){kehle.da=d.da;kehle.ganz=d.ganz;kehleZeig()},ton:d=>kehleTon(d),hat(d){kehle.hat.add(d.text)},
 /* „zu langsam“ gilt erst nach vier Messungen im Abstand: Beim Start ist oft noch anderes los. Das Ergebnis merkt sich das Gerät. */
 bereit(d){kehle.fest=d.fest;kehle.je=d.je;const f=last2(),zu=f>LAHM;kehle.war=true;leg('kehlprobe',0);LEBT.marke('Stimme','bereit');if(zu&&++kehle.mal<4){kehle.stand='bereit';setTimeout(()=>kehle.w?.postMessage({art:'miss'}),2e4*kehle.mal)}else{leg('kehlmass',{v:kennung(),f:Math.round(f*100)/100,z:Date.now()});if(zu)return kehleAus('langsam');kehle.mal=0;kehle.stand='bereit';}stimmZeig();zeigTon();zeigSysteme();kehleVorrat()},
 fehler(d){if(d.id==null)return kehleStirbt();const s=kehle.ruf.get(d.id);kehle.ruf.delete(d.id);if(s&&s.z.r===rede)kehleBricht([s])}};
/* kurze Sätze, die oft fallen, liegen fertig bereit */
const OFT=[...BRUECKE.sonst,...BRUECKE.netz,'Kurz abwägen.','Ich rechne kurz.','Ich formuliere kurz.','Ich höre.','Gut.','Erledigt.','Gern.','Ja.','Verstanden.','Notiert.','Gemerkt.','Gelöscht.','Läuft.','Aus.','Es geht weiter.','Gut, dann nicht.','Dann nicht.','Dann lasse ich es.','Dann bleibt alles.','Wieder wie zuvor.','Alles wieder da.','Ich bin ganz Ohr.','Keine Ursache.','Ich bleibe still.','So?','So besser?','Gut, schneller.','Und weiter?','Wen soll ich anrufen?','Was ist zu tun?','Um wie viel Uhr?','An wen?','Wie lange?','Die Zeit ist um.','Es läuft kein Timer.'];
/* „Tempo 1“ in den Einstellungen ist L.E.O.s ruhiges Grundtempo; das Modell selbst redet bei 1 deutlich schneller. Pausen werden mit dem Tempo nur wenig kürzer. */
const GANG=1.12,redetempo=()=>klemm(E.tempo*GANG,.6,1.4),pausenmass=()=>klemm(Math.sqrt(1/E.tempo),.8,1.3);
const kehleArt=()=>({stil:ionStimme()-1,tempo:redetempo(),hoehe:stimmhoehe(),hz:tonwerk().hz});
function kehleVorrat(){if(kehle.stand!=='bereit'||!ac)return;const a=kehleArt(),k=JSON.stringify(a);if(k===kehle.art)return;kehle.art=k;kehle.hat.clear();kehle.w.postMessage({art:'vorrat',lang:'de',...a,texte:[...OFT,`${gruss()}${anrede()}.`].map(t=>lautschrift(sprechbar(t),'de',true))})}
function kehleFrag(immer){if(kehle.stand!=='wartet'||/^g:/.test(E.stimme)||!immer&&(kehle.gefragt||lies('stimmfrage',0)>2))return;kehle.gefragt=true;leg('stimmfrage',lies('stimmfrage',0)+1);toast(`Meine eigene Stimme lädt einmalig ${megabyte(kehle.ganz)} Megabyte.`,'Laden',()=>kehleLaden(true))}

/* Tonwerk: je Antwort ein Regler, dahinter einer zum Absenken und ein Messgerät */
/* vor dem ersten Hinweiston, sonst legte der das Tonwerk mit dem kleinen Puffer an */
addEventListener('pointerdown',e=>{if(!ac&&e.target?.closest?.('#kern,#stumm,#kstumm,#insel'))try{tonAuf()}catch{}},{capture:true});
/* iPhone: auch bei Stummschalter sprechen; ist das Mikrofon offen, beides zugleich */
const tonart=an=>{if(IOS&&navigator.audioSession)try{navigator.audioSession.type=!an?'auto':'o'in B||hoert?'play-and-record':'playback'}catch{}};
let tonw=null;function tonwerk(){tonAuf();if(tonw?.ac!==ac){const l=ac.createGain(),m=ac.createAnalyser();l.gain.value=E.lautheit*HAKEN.laut();m.fftSize=1024;l.connect(m).connect(ac.destination);tonw={ac,l,m,d:new Float32Array(1024),hz:ac.sampleRate}}if(ac.state!=='running')ac.resume().catch(()=>{});return tonw}
const blende=(p,z,s)=>{const t=ac.currentTime;p.cancelScheduledValues(t);p.setValueAtTime(p.value,t);p.linearRampToValueAtTime(z,t+s)};
/* Schneidet nur zwischen Sätzen: Jedes Stück bekommt eine eigene Satzmelodie, ein zerteilter Satz klingt abgehackt.
   Mitten im Satz nur, wenn sonst länger als HOECHSTENS Sekunden Stille wäre, dann am Komma, und an einem Bindewort nur im Notfall. */
const BINDEWORT=/\s(?=(?:und|aber|oder|denn|sondern|dass|weil|wenn|damit|sobald|bis|während|obwohl|sodass|doch|danach|dann|falls|nachdem|bevor)\s+\S+\s+\S)/g,HOECHSTENS=1.35;
function kehleTeile(t,vor,sp){const zps=15*redetempo(),l=[],S=[...new Set([...satzEnden(t),t.length])].filter(i=>i===t.length||LESBAR.test(t.slice(i))),stille=n=>rechnet(n/zps)-vor;
 for(let a=0;a<t.length;){const saetze=S.filter(i=>i>a);let b=saetze[0];
  /* ein fertiger kurzer Satz vorneweg überbrückt die Rechenzeit, sonst so viele ganze Sätze, wie ohne Warten fertig werden */
  if(l.length||vor>0||b-a>45||!kehle.hat.has(lautschrift(sprechbar(t.slice(a,b)),sp,true)))for(const i of saetze.slice(1))if(i-a<=190&&stille(i-a)<=(vor>0?-.2*vor:.45))b=i;
  if(stille(b-a)>HOECHSTENS){const teil=t.slice(a,b),passt=re=>[...teil.matchAll(re)].map(m=>m.index+(/[,;–—]/.test(m[0])?1:0)).filter(i=>i>=24&&teil.length-i>=16&&!/\s(?:und|aber|oder|denn|doch|sondern)$/.test(teil.slice(0,i))),K=passt(/[,;–—](?=\s+\S*[^\s,;.!?]\s)/g),gut=(M,g)=>M.filter(i=>stille(i)<=g).at(-1);
   const i=gut(K,HOECHSTENS)??(K[0]<=80?K[0]:undefined)??gut(passt(BINDEWORT),HOECHSTENS)??(stille(b-a)>2.4*HOECHSTENS?K[0]??passt(BINDEWORT)[0]:undefined);if(i)b=a+i}
  const d=(b-a)/zps;vor=Math.max(0,vor-rechnet(d))+d;l.push([a,b]);a=b}return l}
/* So lange rechnet das Gerät an diesem Stück: Zum hörbaren Teil kommt fast eine halbe Sekunde Rand, der abgeschnitten wird */
const kostet=s=>rechnet(s.soll+.45/redetempo());
/* so viele Sekunden Ton liegen noch vor uns, die ausstehende Rechnung eingerechnet */
const kehleRest=r=>{let v=0;const t=ac?.currentTime||0;for(const s of r.st||[])if(!s.fertig)v=s.an!=null?Math.max(v,s.an+s.dauer-(s.ab||0)-t):s.b?v+s.dauer:Math.max(0,v-kostet(s))+s.soll;return v};
function kehleSagt(r,l){const w=tonwerk();if(!r.st){r.st=[];r.g=ac.createGain();r.g.connect(w.l);tonart(true)}clearTimeout(r.wacht);r.wacht=setTimeout(()=>{if(r.nr===nr&&ac.state!=='running')verstummt(r)},1500);
 for(const z of l){z.st=[];const v=kehleRest(r);
  for(const[a,b]of kehleTeile(z.roh,v,r.sp)){const roh=z.roh.slice(a,b);let text=lautschrift(sprechbar(roh),r.sp,true);if(!LESBAR.test(text))continue;if(b<z.roh.length&&!/[.,;:!?…]›?["“”)]*$/.test(text))text+=',';const s={id:++kehle.nr,z,von:z.von+a,roh,soll:(.12+text.length*.067)/redetempo(),am:ac.currentTime};z.st.push(s);r.st.push(s);if(!kehle.ruf.size)kehle.seit=performance.now();if(!kehle.w){kehleBricht([s]);continue}kehle.ruf.set(s.id,s);kehle.w.postMessage({art:'sprich',id:s.id,text,lang:r.sp,...kehleArt()})}
  if(!z.st.length)zeileAus(z)}
 if(r===rede)kehlePlan(r)}
function kehleTon(d){const s=kehle.ruf.get(d.id),n=d.ton.length/d.hz;if(!s)return;kehle.ruf.delete(d.id);
 /* Schwankt die Rechenzeit, plant die nächste Zeit mehr Vorsprung ein */const q=(performance.now()-kehle.seit)/1e3/kostet(s);kehle.rand=Math.max(kehle.sorge,Math.min(2.2,Math.max(q,kehle.rand*.9)));kehle.seit=performance.now();kehle.fest=d.fest;kehle.je=d.je;const r=s.z.r;if(r!==rede||r.weg!=='eigen')return;s.b=ac.createBuffer(1,d.ton.length,d.hz);s.b.copyToChannel(d.ton,0);s.dauer=n;s.pausen=d.pausen;kehlePlan(r)}
/* Stille zwischen zwei Stücken: dasselbe Maß wie im Stück (ruhe() in stimme/arbeiter.js). Nach einem langen Satz holt man länger Luft als nach „Guten Tag“.
   Jedes Stück bringt vorn 30 und hinten 70 Millisekunden eigene Stille mit, die zählen mit. Steht an der Naht kein Zeichen, greifen die Ränder ineinander:
   Sonst wäre dort eine Zehntelsekunde Loch, wo niemand Luft holt. */
const kehlePause=s=>{const t=s.roh.trim().replace(/["“”)]+$/,''),e=t.at(-1),satz=(t.slice(0,-1).split(/[.!?…]\s/).at(-1).match(/[\p{L}\p{N}]/gu)||[]).length,
 v=/\n\s*$/.test(s.roh)?.64:/[.!?…]/.test(e)?.34+.2*Math.sqrt(Math.min(1,satz/90))+(/[?…]/.test(e)?.05:0):e===':'?.3:/[;–—]/.test(e)?.22:e===','?.18:0;return v?v*pausenmass()-.1:-.055};
/* Der Beginn liegt genau auf einem Abtastwert, sonst rechnet der Browser den Ton um */
const kehleLos=(s,wann,r)=>{s.an=wann=Math.round(wann*ac.sampleRate)/ac.sampleRate;s.q=ac.createBufferSource();s.q.buffer=s.b;s.q.connect(r.g);s.q.start(wann,s.ab||0)};
/* Damit nichts hakt: Rechnet das Gerät knapp, werden zuerst alle Pausen zwischen den Sätzen gleichmäßig länger, höchstens um ATEM Sekunden, so spricht
   auch ein bedächtiger Mensch. Reicht das nicht, beginnt die Rede später, höchstens um WARTEN. fluss() rechnet beides aus, ab dem Stück i, das in „ab“ Sekunden an der Reihe wäre. */
const ATEM=.16,WARTEN=5,satzAuf=v=>!v||kehlePause(v)>.155;
function fluss(r,i,ab){let fertig=(kehle.seit-performance.now())/1e3,t=ab,n=i&&ab&&satzAuf(r.st[i-1])?1:0,erst=true,atem=0;const L=[];
 for(const s of r.st.slice(i)){if(s.weg)break;if(!s.b){const k=kostet(s)*kehle.rand;fertig=erst?Math.max(k*.15,fertig+k):fertig+k;erst=false;L.push([fertig-t,n])}t+=(s.b?s.dauer:s.soll)+kehlePause(s);if(satzAuf(s))n++}
 const w=e=>Math.max(0,...L.map(([f,n])=>f-n*e));while(atem<ATEM&&w(atem)>.04)atem+=.08;return{warte:w(atem),atem,ton:t-ab}}
/* Ein angefangener Satz klingt erst, wenn sein Ende feststeht: Der Text könnte mitten darin ins Stocken kommen. */
const satzDa=(r,i)=>r.zu||r.st[i].z.von<0||r.st.slice(i).some(satzAuf);
function kehlePlan(r){if(angehalten?.r===r||r!==rede)return;clearTimeout(r.spaeter);let v=null,i=-1;for(const s of r.st){i++;if(s.an==null&&!s.fertig){if(!s.b)break;const jetzt=ac.currentTime+.02,laeuft=v?.an!=null,ende=laeuft?v.an+v.dauer-(v.ab||0)+kehlePause(v):0,satz=satzAuf(v),steht=!laeuft||satz&&ende<jetzt,f=satz?fluss(r,i,steht?0:ende-jetzt):null;let wann=ende+(!steht&&satz?f.atem:0);
   if(steht||!satzDa(r,i)){r.wartet??=jetzt;const schon=jetzt-r.wartet,lahm=last2(),knapp=!r.zu&&s.z.von>=0&&lahm>.25&&f?.ton<(lahm>.5?3.2:2)&&schon<(lahm>.5?1.2:.4),w=!satzDa(r,i)||knapp?.12:f?.warte||0;if(w>.04&&schon<WARTEN){r.spaeter=setTimeout(()=>kehlePlan(r),Math.min(120,w*1e3));break}}
   r.wartet=null;/* zu spät, obwohl rechtzeitig bestellt: Dann war es die Rechnung und nicht der Text, der auf sich warten ließ */if(v&&jetzt-ende>(satz?.7:.08)&&s.am<ende-kostet(s)-.1)r.stockt=(r.stockt||0)+1;kehleLos(s,Math.max(jetzt,wann),r)}v=s}taktUhr||=setInterval(takt,40)}
/* Hat es gestockt, plant sie ab der nächsten Antwort mehr Vorsprung ein und bleibt dieselbe. Nur wo sie viermal nacheinander nicht nachkommt, gibt dieses Gerät auf und merkt es sich. */
function kehleGuete(r){if(r.weg!=='eigen')return;kehle.sorge=Math.max(1.15,Math.min(2.2,kehle.sorge+(r.stockt?.35:-.05)));kehle.wackel=last2()>LAHM*1.25?kehle.wackel+1:0;if(kehle.wackel>3){leg('kehlmass',{v:kennung(),f:Math.round(last2()*100)/100,z:Date.now()});kehle.wackel=0;kehleAus('langsam')}}
/* Was ist wirklich zu hören? Die Laufzeit bis zum Lautsprecher zählt mit. */
function kehleTakt(r){if(angehalten?.r===r)return;const t=ac.currentTime-Math.min(.4,ac.outputLatency||ac.baseLatency||0);
 for(const z of r.zeilen){if(z.aus)continue;const a=z.st?.[0];if(a?.weg)return ausweichen(r);if(!a||!z.start&&(a.an==null||t<a.an))break;if(!z.start)beginnt(z);
  for(const s of z.st){if(s.fertig)continue;if(s.weg)return ausweichen(r);if(s.an==null||t<s.an)break;const u=(s.ab||0)+t-s.an;if(u>=s.dauer)s.fertig=true;if(z.von>=0)hoerbar(r,s.von+(s.fertig?s.roh.length-1:stelleVon(s,u)));if(!s.fertig)break}
  if(!z.st.at(-1).fertig)break;zeileAus(z)}}
/* Zeichenstelle zur Zeit u: Silben je geschriebenem Wort, Pausen im Ton zählen nicht mit */
const silben=t=>(t.match(/[aeiouyäöüáéíóúàèìòùâêîôûãõåæøœ]+/gi)||[]).length,worttafel=(roh,sp,f)=>{let g=0;const l=[...roh.matchAll(/\S+/g)].map(m=>{const v=g;g+=f(lautschrift(sprechbar(m[0]),sp));return[v,m.index,m[0].length]});return{g,l}};
const stelleIn=({l},x)=>{let i=l.length-1;while(i>0&&l[i][0]>x)i--;const[v,von,len]=l[i]||[0,0,0],bis=l[i+1]?.[0]??v+1;return von+Math.max(0,Math.min(.95,(x-v)/Math.max(.01,bis-v)))*len};
function stelleVon(s,u){s.tafel??=worttafel(s.roh,s.z.r.sp,w=>.3+silben(w));let p=0,still=0;for(const[a,b]of s.pausen){still+=b-a;if(u>a)p+=Math.min(u,b)-a}return stelleIn(s.tafel,Math.max(0,Math.min(1,(u-p-.03)/Math.max(.05,s.dauer-still-.1)))*s.tafel.g)}
/* Kommt die Stimme kaum nach, zeichnet die Bühne solange nur jedes dritte Bild: Der Ton geht vor. */
{const bild=self.requestAnimationFrame?.bind(self);let n=0;const eng=()=>kehle.ruf.size>0&&rede?.weg==='eigen'&&last2()>.4,mal=f=>bild(t=>eng()&&++n%3?mal(f):f(t));if(bild)self.requestAnimationFrame=f=>f.name==='lauf'?mal(f):bild(f)}
function kehleStill(r){const g=r.g;if(!g)return;const t=ac.currentTime;blende(g.gain,0,.02);for(const s of r.st){kehle.ruf.delete(s.id);try{s.q?.stop(t+.025)}catch{}}setTimeout(()=>g.disconnect(),150);kehle.w?.postMessage({art:'weg'})}
/* Anhalten merkt sich für jedes Stück die Stelle auf das Sample genau */
function kehleHalt(r){const t=ac.currentTime;blende(r.g.gain,0,.015);for(const s of r.st){if(s.an==null||s.fertig)continue;const u=t-s.an;s.q.stop(t+.02);if(u>=s.dauer-(s.ab||0)){s.fertig=true;continue}s.ab=(s.ab||0)+Math.max(0,u);s.rest=Math.max(0,-u);s.an=s.q=null}}
function kehleWeiter(r){const t=ac.currentTime+.02;blende(r.g.gain,1,.015);for(const s of r.st)if(s.rest!=null){kehleLos(s,t+s.rest,r);s.rest=null}kehlePlan(r)}

/* ---------- Die eigene App spricht ---------- */
let huellPegel=0;const eigenLaut=()=>klemm(E.lautheit*HAKEN.laut(),.05,1);function huelleSagt(r,l){for(const z of l)huelle.tu('stimme.sprich',{laut:eigenLaut(),id:z.id,text:lautschrift(z.text,r.sp),tempo:redetempo(),sprecher:ionStimme()-1,hoehe:stimmhoehe(),sprache:r.sp}).catch(()=>{huellFehl++;if(r===rede&&r.weg==='huelle')ausweichen(r)})}
beimStart(()=>{if(!kannHuelle('stimme.sprich'))return;const z=id=>rede?.weg==='huelle'?rede.zeilen.find(q=>q.id===id&&!q.aus):null;
 huelle.an('stimme.beginnt',d=>{huellFehl=0;const q=z(d.id);if(q)beginnt(q)});huelle.an('stimme.pegel',d=>huellPegel=+d.wert||0);huelle.an('stimme.ende',d=>{const q=z(d.id);if(q)zeileAus(q)});
 huelle.an('stimme.stelle',d=>{const q=z(d.id);if(q&&q.von>=0){q.tafel??=worttafel(q.roh,q.r.sp,w=>w.length+1);hoerbar(q.r,q.von+stelleIn(q.tafel,d.zeichen))}})});

/* ---------- Claude-Stimme und Gerätestimme ---------- */
function claudeSagt(r,l){clearTimeout(r.wacht);r.zuletzt=performance.now();
 r.wacht=setTimeout(()=>{if(r.nr===nr&&!r.zeilen.some(z=>z.start))ausweichen(r)},9000);
 tts.add(l.map(z=>({text:z.text,id:z.id})),{language:r.sp,rate:klemm(E.tempo*.92,.7,1.5),voice:'rounded'}).catch(e=>{if(r.nr!==nr||r.weg!=='claude')return;if(e?.code==='not_granted'){ttsNein=true;verstummt(r)}else if(e?.code==='stopped')verstummt(r);else{if(e?.code==='rate_limited')ttsPause=Date.now()+(e.retryAfterMs||6e4);ausweichen(r)}})}
/* nichts zu hören? dann steht der Text sofort hell da */
function verstummt(r){clearTimeout(r.wacht);const w=r.weg;r.weg=null;if(SELBST.test(w))verstumme(w,r);for(const z of r.zeilen){z.start=0;z.aus=true}r.offen=0;r.dran=null;r.leer=true;r.u.alles();if(r.zu)redeAus(r,300)}
/* ein Weg fällt aus: der Rest wird neu angesetzt, ohne ganz gehörte Sätze zu wiederholen */
function ausweichen(r){clearTimeout(r.wacht);const l=r.zeilen.filter(z=>!z.aus);if(r.weg==='eigen')for(const z of l){const k=z.start&&z.von>=0?satzEnden(z.roh).filter(i=>z.von+i<=r.bis&&LESBAR.test(z.roh.slice(i))).at(-1):0;if(k){z.roh=z.roh.slice(k);z.von+=k;z.len-=k;z.text=sprechbar(z.roh)}}verstumme(r.weg,r);if(r.weg!=='eigen')(r.nicht??=new Set()).add(r.weg);else if((r.neu=(r.neu||0)+1)>2){r.weg=null;kehleAus('kaputt')}r.st=r.g=null;angehalten=null;r.weg=wegFuer(r.sp,r.nicht);r.dran=null;for(const z of l)z.start=0;if(l.length)sagt(r,l);else verstummt(r)}
const haelt=new Set();
function geraetSagt(z){const r=z.r,u=new SpeechSynthesisUtterance(z.text),v=r.sp==='de'?beste():gStimmen(r.sp)[0];if(v)u.voice=v;u.lang=v?.lang||LOKAL[r.sp]||'de-DE';u.rate=E.tempo*.92;u.volume=eigenLaut();u.pitch=r.sp==='de'?E.tiefe:1;haelt.add(u);
 const aus=()=>{haelt.delete(u);clearTimeout(z.wacht);if(r.weg==='geraet')zeileAus(z)};u.onstart=()=>beginnt(z);u.onboundary=e=>{if(r.nr!==nr||z.von<0)return;z.genau=true;stoss=Math.max(stoss,.35);hoerbar(r,z.von+(e.charIndex+1)/z.text.length*z.len)};u.onend=u.onerror=aus;
 speechSynthesis.speak(u);const warte=()=>{z.wacht=setTimeout(()=>{if(z.aus||r.nr!==nr)return;if(!z.start&&r.zeilen.find(q=>!q.aus)===z){speechSynthesis.cancel();verstummt(r)}else if(z.start&&performance.now()-z.start>z.text.length/6*1e3+4e3)aus();else warte()},4500)};warte()}

/* ---------- Für das Dazwischenreden: absenken, anhalten, an der Stelle weiterreden, und was war schon zu hören ---------- */
let vorige=null,angehalten=null;const gesagtes=[],hoerbar=(r,k)=>{r.bis=Math.max(r.bis,Math.min(r.voll.length,Math.ceil(k)+1));r.u.bis(k)};
function mundLeise(an){if(rede?.weg==='huelle'&&kannHuelle('stimme.leise'))huelle.tu('stimme.leise',{an:!!an,laut:eigenLaut()}).catch(()=>{});if(tonw)tonw.l.gain.setTargetAtTime((an?.25:1)*E.lautheit*HAKEN.laut(),ac.currentTime,.03)}
/* 0 bis 1: bei der eigenen Stimme und in der App gemessen, sonst geschätzt, weil Claude und das Gerät keinen Ton herausgeben */
function stimmPegel(){const w=rede?.weg;if(w==='huelle')return huellPegel;if(w==='eigen'&&tonw){tonw.m.getFloatTimeDomainData(tonw.d);let q=0;for(const v of tonw.d)q+=v*v;return Math.min(1,(Math.sqrt(q/tonw.d.length)/.26)**.75)}return B.z==='spricht'?.35+stoss*.6:0}
const gesprochen=()=>{if(rede?.weg==='eigen')takt();return{ganz:vorige?.voll||'',bis:vorige?.bis||0,satz:rede?.dran?.text||'',letzte:gesagtes.filter(([z])=>Date.now()-z<12e3)}};
function verstumme(weg,r){if(weg==='eigen')return r&&kehleStill(r);if(weg==='huelle')return void huelle.tu('stimme.stopp').catch(()=>{});if(tts&&weg==='claude')tts.stop?.()?.catch?.(()=>{});if(self.speechSynthesis&&(speechSynthesis.speaking||speechSynthesis.pending))speechSynthesis.cancel()}
function mundHalt(){const r=rede;if(!r||r.fertig||angehalten||!r.zeilen.some(z=>!z.aus))return false;clearTimeout(r.wacht);const weg=r.weg;if(weg==='eigen'){takt();if(r!==rede||r.fertig)return false;kehleHalt(r);angehalten={r};return true}if(weg==='huelle'){huelle.tu('stimme.halt').catch(()=>{});angehalten={r};return true}
 angehalten={r,l:r.zeilen.filter(z=>!z.aus)};r.weg=null;r.dran=null;for(const z of angehalten.l){z.start=0;clearTimeout(z.wacht)}verstumme(weg);return true}
function mundWeiter(){const a=angehalten;angehalten=null;if(!a||a.r!==rede||a.r.nr!==nr)return false;const r=a.r;if(a.l){r.weg=wegFuer(r.sp);sagt(r,a.l);return true}if(r.weg==='eigen')kehleWeiter(r);else huelle.tu('stimme.weiter').catch(()=>ausweichen(r));if(r.dran&&B.z!=='spricht')setz('spricht');return true}
function mundZu(){const r=rede;rede=null;angehalten=null;if(r){clearTimeout(r.wacht);for(const z of r.zeilen){z.aus=true;clearTimeout(z.wacht)}r.fertig=true;r.u.alles();tonart(false)}verstumme(r?.weg,r)}
/* danach: Übung, oder das Mikrofon geht wieder auf */
function nachRede(n){if(n!==nr)return;rufAngebot();if(nachher){const f=nachher;nachher=null;return f()}ansagen();if(n!==nr)return;if((frei||dialog&&dialog.art!=='alarm'&&srOk&&!getippt)&&!hoert)setTimeout(()=>{if(n===nr&&!hoert)hoere(true)},160)}

function ttsDa(v){tts=v;if(!v)return;try{ttsSpr=v.languages?.()||null;if(ttsSpr?.then)ttsSpr.then(l=>ttsSpr=l?.map?.(x=>String(x.code||x).slice(0,2)),()=>ttsSpr=null),ttsSpr=null;else ttsSpr=ttsSpr?.map?.(x=>String(x.code||x).slice(0,2))||null}catch{ttsSpr=null}
 const find=id=>rede?.zeilen.find(z=>z.id===id);
 v.onLine?.(e=>{const z=find(e?.id);if(z){z.r.meldet=true;beginnt(z)}});
 v.onPosition?.(e=>{stoss=Math.min(.5,stoss+.1);const z=e?.id&&find(e.id);if(z&&!z.start)beginnt(z)});
 v.onState(({state,reason})=>{const r=rede;if(!r||r.weg!=='claude'||r.nr!==nr)return;if(state==='speaking'){clearTimeout(r.wacht);const z=r.zeilen.find(q=>!q.aus);if(z&&!r.dran)beginnt(z);return}if(state!=='idle')return;
  if(reason==='viewer_stopped'){ttsPause=0;setzFrei(false);return verstummt(r)}if(reason==='not_granted'){ttsNein=true;return verstummt(r)}if(/^(?:stopped|replaced)$/.test(reason||''))return;if(/interrupted|hidden/.test(reason||'')){setzFrei(false);return verstummt(r)}if(/rate_limited|unavailable|upstream_error|time_limit/.test(reason||'')){if(reason==='rate_limited')ttsPause=Date.now()+6e4;return ausweichen(r)}
  /* fertig, sofern nicht gerade eben Neues nachgereicht wurde */
  const l=r.zeilen.filter(z=>!z.aus&&z.start),spaet=performance.now()-r.zuletzt<120;l.forEach(zeileAus);if(!spaet)r.zeilen.filter(z=>!z.aus).forEach(zeileAus)})}

/* ---------- Auswahl und Anzeige ---------- */
/* ein ehrlicher Satz für das Fenster: wer spricht, und was dafür noch fehlt */
function stimmeStand(){const w=wegFuer('de'),wer=w==='huelle'||w==='eigen'?'':w==='claude'?'die Claude-Stimme':w==='geraet'?`die Gerätestimme${beste()?' '+beste().name:''}`:'niemand, Antworten stehen als Text da',m=megabyte(kehle.ganz),bis=hofft()?' Bis dahin stehen Antworten als Text da.':wer&&` Bis dahin spricht ${wer}.`;
 if(w==='huelle')return'Eigene Stimme, gerechnet in der App.';if(w==='geraet'&&/^g:/.test(E.stimme))return`Es spricht ${wer}.`;if(w==='eigen')return`Eigene Stimme, gerechnet auf diesem Gerät. ${m} MB sind geladen.`;
 return kehle.stand==='laedt'?(kehle.da<kehle.ganz?`Eigene Stimme lädt: ${megabyte(kehle.da)} von ${m} MB.`:'Eigene Stimme ist geladen und macht sich bereit.')+bis:kehle.stand==='wartet'?`Eigene Stimme: ${m} MB, noch nicht geladen.${bis}`:kehle.stand==='langsam'?`Für die eigene Stimme rechnet dieses Gerät gerade zu langsam (${String(Math.round(last2()*10)/10).replace('.',',')} Sekunden je Sekunde Ton). Es spricht ${wer}.`:kehle.stand==='kaputt'?`Die eigene Stimme ließ sich nicht laden. Es spricht ${wer}.`:kehle.stand==='fehlt'?`Die eigene Stimme ist hier nicht dabei. Es spricht ${wer}.`:`Es spricht ${wer||'L.E.O'}.`}
/* Die Zeile erscheint nur, wenn es etwas zu tun gibt: laden oder noch einmal messen. */
function kehleZeig(){const b=$('stimmladen');if(!b)return;const s=kehle.stand,geht=/wartet|kaputt|langsam/.test(s);b.hidden=!geht;if(geht)b.replaceChildren(el('span',{},s==='kaputt'?'Stimme noch einmal laden':s==='langsam'?'Stimme noch einmal messen':'Stimme laden',el('small',{text:stimmeStand()})))}
/* Zur Claude-Stimme gehört in Safari und Firefox ein eigener Tonknopf. Spricht Leo selbst, gilt wieder der eigene. */
const zeigTon=()=>{const c=!!ttsTon&&!eigenerMund();$('ton').classList.toggle('eigen',c);if($('tonplatz'))$('tonplatz').hidden=!c;stimmZeig()};
const probe=()=>antworte(`${gruss()}${anrede()}. Ich habe mir die Lage angesehen. Sie ist besser als ${ds('Ihr','dein')} Schlafrhythmus.`);
/* „Andere Stimme“: Es gibt nur diese eine. */
const andereStimme=()=>'Ich habe nur diese eine Stimme. Langsamer, schneller, tiefer, lauter oder leiser geht auf Zuruf.';
const stimmZeig=()=>{kehleZeig();kehleVorrat()};
beimStart(()=>{auf('probe',probe);$('probe').before(el('button',{id:'stimmladen',hidden:'',type:'button',on:{click:()=>kehle.w&&kehle.stand==='langsam'?kehle.w.postMessage({art:'miss'}):kehleLaden(true)}}));kehleZeig();
 claudeDa('tts').then(async v=>{if(v){const p=el('span',{id:'tonplatz'});$('ton').append(p);v.onSound?.(({drawn,on})=>{if(!drawn&&!ttsTon)return;if(on&&!ttsTon?.on)ersatzWeg='';ttsTon={on:!!on,war:!!on||!!ttsTon?.war};zeigTon();if(!on&&rede?.weg==='claude')verstummt(rede)});const da=await v.soundButton?.(p).catch(()=>false);if(da)ttsTon??={on:false,war:false};else p.remove()}
  if(ttsTon&&lies('tonhinweis',0)<3){const w=setInterval(()=>{if(hofft())return;if(ttsTon.on||eigenerMund())return clearInterval(w);if(B.z==='ruhe'&&letzteAntwort&&!frei){clearInterval(w);leg('tonhinweis',lies('tonhinweis',0)+1);toast('Meine Stimme '+ds('hören Sie,','hörst du,')+' sobald oben rechts der Ton an ist.')}},1500)}ttsDa(v);stimmZeig();zeigTon();zeigSysteme()});
 if(huelle||!kehleMoeglich())kehle.stand='fehlt';else /* spätestens nach zwei Sekunden, sonst käme sie auf einem ausgelasteten Gerät nie dran */setTimeout(()=>(self.requestIdleCallback||setTimeout)(()=>kehle.stand==='aus'&&kehleLaden(),{timeout:2e3}),1500)});
/* Safari gibt den Ton erst nach einer Berührung frei */
let entsperrt=false;addEventListener('pointerdown',()=>{if(entsperrt)return;entsperrt=true;if(self.speechSynthesis&&!speechSynthesis.speaking){const u=new SpeechSynthesisUtterance(' ');u.volume=0;speechSynthesis.speak(u)}},{capture:true});
for(const e of['pointerup','touchend','keydown'])addEventListener(e,()=>{if(/laedt|bereit/.test(kehle.stand)&&ac?.state!=='running')try{tonwerk()}catch{}},{capture:true,passive:true});
/* Bildschirm wach halten, solange gesprochen, mitgeschrieben oder gezählt wird */
let sperre=null,wachWunsch=false,wachNein=!navigator.wakeLock||document.featurePolicy?.allowsFeature?.('screen-wake-lock')===false;
async function wachBleiben(){wachWunsch=frei||!!mitschrift||wach||laufende().length>0||!!HAKEN.wach?.();if(!wachWunsch)return wachAus();if(wachNein||sperre||document.hidden)return;try{sperre=await navigator.wakeLock.request('screen')||null;sperre?.addEventListener('release',()=>sperre=null)}catch(e){sperre=null;if(e?.name==='NotAllowedError'&&!document.hidden)wachNein=true}}
function wachAus(){const s=sperre;sperre=null;s?.release?.().catch?.(()=>{})}
