/* Abgebrochene Sätze. „Erinnere mich morgen um acht an …“ legte eine Erinnerung „An“ an, „Trag einen Termin ein mit …“ stand als „Mit“ im Kalender.
   Endet eine Bitte auf ein Wort, dem etwas folgen muss, geschieht nichts. L.E.O. fragt nur nach dem fehlenden Stück und führt danach den ganzen Satz aus.
   Viele dieser Wörter beenden auch ganze Sätze („Mach das Licht an“, „Ruf mich an“, „Hör auf“, „Bring ihn mit“). Sie zählen nur, wo davor etwas steht, das den Rest verlangt. */
const HALBSATZ=(()=>{
 const E='(?<!\\p{L})',POST='(?:e-?mail|mail|nachricht|brief|sms|whats ?app|gruß|grüße|anfrage|antwort|einladung|erinnerung)',TREFFEN='(?:termin|treffen|gespräch|essen|verabredung|meeting|telefonat|besprechung|date|interview)',
  /* das Wort am Ende, was davor stehen muss, die Frage */
  ART=[
   [/zwischen$/iu,0,'Zwischen was?'],[/und$/iu,/\S+\s+\S+\s+und$/iu,t=>`${gross(wort(t,2))} was?`],[/(?:dass|weil|ob|sondern)$/iu,0,t=>/merk|notier/iu.test(t)?'Was soll ich mir merken?':`${gross(wort(t,1))} was?`],
   [/als$/iu,/\p{L}{3,}er als$/iu,t=>`${gross(wort(t,2))} was?`],[/wie$/iu,/(?<!\p{L})(?:so|genauso|ebenso) \S+ wie$/iu,t=>`${gross(wort(t,3))} was?`],
   [/an$/iu,new RegExp(E+'erinner\\p{L}* (?:mich|uns).* an$|'+E+POST+' an$','iu'),t=>new RegExp(E+POST+' an$','iu').test(t)&&!/erinnerung an$/iu.test(t)?'An wen?':'Woran?'],
   [/mit$/iu,new RegExp(E+TREFFEN+'(?: ein)? mit$|'+E+'(?:unterschied|vergleich|vergleiche) .* mit$','iu'),t=>/unterschied|vergleich/iu.test(t)?'Womit?':'Mit wem?'],
   [/um$/iu,new RegExp(E+'(?:(?:erinner|weck)\\p{L}* (?:mich|uns).*|wecker|timer|'+TREFFEN+'(?: ein)?|morgen|heute|übermorgen|\\p{L}+tag) um$','iu'),'Um wie viel Uhr?'],
   [/auf$/iu,/(?<!\p{L})(?:verschieb\p{L}* .+|(?:wecker|timer|heizung|licht|lautstärke|helligkeit|budget)) auf$/iu,t=>/verschieb/iu.test(t)?'Auf wann?':/wecker|timer/iu.test(t)?'Auf welche Zeit?':'Auf welchen Wert?'],
   [/nach$/iu,/(?<!\p{L})(?:such\p{L}* .{4,}|wie weit .*|.*(?:flug|flüge|zug|route|fahrt|reise|weg|anfahrt|bus|strecke)) nach$/iu,t=>/^(?:\S+ )?such/iu.test(t)?'Wonach?':'Wohin?'],
   [/zu$/iu,/(?<!\p{L})(?:route|weg|anfahrt|fahrt|infos?|informationen|nachrichten|fragen|musik|etwas|alles) zu$/iu,t=>/(?:route|weg|fahrt) zu$/iu.test(t)?'Wohin?':'Wozu?'],
   [/bis$/iu,/\S+\s+\S+\s+bis$/iu,'Bis wann oder wohin?'],
   [/(?:von|vom)$/iu,/\S+\s+\S+\s+\S+$/iu,'Von wem oder wovon?'],[/für$/iu,/\S+\s+\S+\s+\S+$/iu,t=>/was .{0,24}für$/iu.test(t)?'':'Für wen oder wofür?'],[/(?:zum|zur)$/iu,/\S+\s+\S+\s+\S+$/iu,t=>/route|weg|fahrt|weit|navigier/iu.test(t)?'Wohin?':'Wozu?'],
   [/(?:beim|bei)$/iu,/\S+\s+\S+\s+\S+$/iu,'Bei wem oder wobei?'],[/(?:am|im)$/iu,/\S+\s+\S+\s+\S+$/iu,t=>gross(wort(t,1))+' was?'],[/in$/iu,/\S+\s+\S+\s+in$/iu,'Wo oder wann?'],
   [/(?:gegen|ohne|über|unter|wegen|pro)$/iu,/\S+\s+\S+\s+\S+$/iu,t=>({gegen:'Wogegen?',ohne:'Ohne was?','über':'Worüber?',unter:'Unter was?',wegen:'Weswegen?',pro:'Pro was?'})[wort(t,1).toLowerCase()]],
   [/(?:mein|meine|meinen|meinem|meiner)$/iu,/\S+\s+\S+\s+\S+$/iu,t=>({mein:'Ihr',meine:'Ihre',meinen:'Ihren',meinem:'Ihrem',meiner:'Ihrer'})[wort(t,1).toLowerCase()].replace(/^Ihr/,ds('Ihr','Dein'))+' was?']];
 const ENDE=/[\s.,!;:…–-]+$/,wort=(t,n)=>t.split(/\s+/).slice(-n).join(' ');
 /* Hier steht kein Auftrag offen: Es ist ganz ein Satz („Was ist das für“ und „bei“ als Nachklapp bleiben), eine Frage an ihn, ein eingefügter Text oder ein Wort für sich */
 const GANZ=/\?$|^(?:was|wo|wer) (?:ist|war|sind|kommt) (?:das|die|der|es)(?: \p{L}+)? (?:für|von|bei|über)$|(?<!\p{L})(?:dafür|davon|dabei|darum|sowie|genauso|trotzdem) \p{L}+$/iu;
 function fehlt(roh){const t=String(roh||'').replace(ENDE,'').trim();/* „Zeig mir die Nachricht an“, „Nimm die Unterlagen zum Termin mit“: Das Verb holt sich sein zweites Stück am Ende */if(t.length>160||/^(?:bitte |mal |und )*(?:zeig|schau|sieh|hör|guck|nimm|bring|komm|mach|fang|pass)\p{L}*(?!\p{L}).* (?:an|mit)$/iu.test(t)||/\n/.test(t)||t.split(/\s+/).length<2||GANZ.test(String(roh).trim()))return'';
  for(const[ende,davor,frage]of ART){if(!new RegExp(E+ende.source,'iu').test(t)||davor&&!davor.test(t))continue;return typeof frage==='function'?frage(t)||'':frage}return''}
 /* „um“ + „gegen acht“, „an“ + „daran, dass …“: Bringt die Antwort ihr eigenes Wort mit, gilt das. Wer den Satz ganz neu sagt, meint den neuen. */
 const VERH='an|auf|aus|bei|beim|bis|für|gegen|im|in|ins|am|mit|nach|ohne|über|um|unter|vom|von|wegen|zu|zum|zur|pro',EIGEN=new RegExp('^(?:'+VERH+'|dar\\p{L}+|dafür|damit|dazu|davon|dagegen)(?!\\p{L})','iu'),anfang=t=>t.toLowerCase().replace(/[^\p{L}\p{N} ]/gu,'').split(/\s+/).slice(0,2).join(' ');
 function fuege(t,a){t=t.replace(ENDE,'');a=String(a).trim().replace(/^(?:na|äh+m*|also|ja)[,\s]+/iu,'');if(a.split(/\s+/).length>3&&anfang(a)===anfang(t))return a;const l=wort(t,1);
  return new RegExp('^(?:'+VERH+')$','i').test(l)&&EIGEN.test(a)||a.toLowerCase().startsWith(l.toLowerCase()+' ')?t.slice(0,-l.length)+a:t+' '+a}
 GANZES.unshift([/(?:^|\s)\p{L}{2,8}[\s.,!;:…–-]*$/u,(m,t,roh)=>{if(dialog||telefonat||dolmetsch||mitschrift)return;const s=ohneAnrede(roh||t),f=fehlt(s);if(!f)return;
  return fragText(f,a=>{const g=fuege(s,ohneAnrede(a));const r=bord(g);if(r!=null)return r;offenerRest=g;return''},1)}]);
 return{fehlt,fuege}})();
