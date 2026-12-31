/* Holt Übungen, Lebensmittel und Rechenregeln aus apps/strivon nach L.E.O. (js/48-strivon-daten.js und js/48-strivon-regeln.js).
   Nur nötig, wenn sich dort etwas geändert hat:   cd apps/leo/quelle && npm i --prefix /tmp/es esbuild@0.24 && node strivon/bau.mjs /tmp/es/node_modules/.bin/esbuild
   Die beiden Dateien nie von Hand ändern. */
import{execFileSync}from'node:child_process';import{deflateRawSync}from'node:zlib';import{writeFileSync}from'node:fs';import{fileURLToPath}from'node:url';import{dirname,join}from'node:path';
import{EXERCISES}from'../../../strivon/js/data/exercises.js';import{FOODS}from'../../../strivon/js/data/foods.js';
const hier=dirname(fileURLToPath(import.meta.url)),js=join(hier,'..','js'),es=process.argv[2]||'esbuild';
/* ---- Regeln ---- */
let r=execFileSync(es,[join(hier,'regeln.mjs'),'--bundle','--minify','--format=iife','--global-name=STRIVON_REGELN','--charset=utf8','--target=es2022'],{maxBuffer:1e8}).toString();
/* Texte, die auf Knöpfe der STRIVON-App zeigen, passen hier nicht */
for(const[a,b]of[['schlägt STRIVON keine Kalorienziele vor','gibt es hier keine Kalorienziele'],['schlägt STRIVON kein Kaloriendefizit vor','gibt es hier kein Kaloriendefizit'],['Schlaf eintragen oder Apple Health bzw. eine Uhr verbinden.','Sag zum Beispiel „Ich habe 7,5 Stunden geschlafen“.'],['(Apple Health, Uhr oder von Hand)','(gesagt oder vom Gesundheitsdienst)'],['Trag ein paar Nächte ein oder verbinde Apple Health','Trag ein paar Nächte ein']]){if(!r.includes(a))throw Error('Text fehlt in den Regeln: '+a);r=r.replace(a,()=>b)}
if(/STRIVON(?!_REGELN)|Apple Health/.test(r))throw Error('Noch ein App-Bezug in den Regeln: '+r.match(/.{60}(?:STRIVON(?!_REGELN)|Apple Health).{60}/)?.[0]);
writeFileSync(join(js,'48-strivon-regeln.js'),`/* Erzeugt von strivon/bau.mjs aus apps/strivon/js/core. Nicht von Hand ändern. */\n${r.replace(/^var /,'const ').trim()}\n`);
/* ---- Daten ---- */
const F=['id','family','name','synonyms','pattern','equipment','implement','position','bench','grip','laterality','skill','compound','load_basis','log_type','anim','rest','rep_time','setup','cues','breathing','safety','subs'],
 ueb={felder:F,zeilen:EXERCISES.map(x=>[...F.map(f=>x[f]??null),x.muscles.primary,x.muscles.secondary])},
 G=['id','name','synonyms','cat','unit','kcal','protein','carbs','fat','fiber','sugar','salt','alcohol'],
 ess={felder:G,zeilen:FOODS.map(x=>[...G.map(f=>x[f]??null),x.servings.map(s=>[s.label,s.g])])};
const pack=o=>deflateRawSync(JSON.stringify(o),{level:9}).toString('base64');
const z=[['UEBUNGEN',pack(ueb)],['ESSEN',pack(ess)]];
writeFileSync(join(js,'48-strivon-daten.js'),`/* Erzeugt von strivon/bau.mjs aus apps/strivon/js/data: ${EXERCISES.length} Übungen, ${FOODS.length} Lebensmittel (Richtwerte je 100 g oder ml). Nicht von Hand ändern. Gepackt (deflate, base64), STRIVON packt sie beim ersten Gebrauch aus. */\nconst STRIVON_DATEN={${z.map(([n,t])=>`${n}:'${t}'`).join(',\n')}};\n`);
console.log('regeln',r.length,'daten',z.map(([n,t])=>n+' '+t.length).join(', '));
