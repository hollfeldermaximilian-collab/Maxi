/* Alle Prüfungen gleichzeitig, jede in ihrem eigenen Browser. Kein echter Dienst wird berührt.
   node alle.js [Suchwort …] [-n <gleichzeitig>]   vorher: python3 ../bau.py --pruefe */
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), pfad = require('path');
const da = f => fs.existsSync(pfad.join(__dirname, f)), roh = process.argv.slice(2), n = roh.indexOf('-n');
const zugleich = n >= 0 ? +roh.splice(n, 2)[1] : os.cpus().length + 1, nur = roh.filter(a => a[0] !== '-');
const laeufe = [];
for (const f of ['', '-f2', '-f3', '-f4', '-f5', '-f6', '-f7', '-f8', '-f9', '-f10']) if (da(f ? `faelle${f.slice(2)}.js` : 'faelle.js')) laeufe.push(['befehle.js', f], ['befehle.js', f, '-o']);
laeufe.push(['satzbau.js'], ['zeit.test.js'], ['gestalt.js']);
/* Teile von ablauf.js stehen in seiner Kopfzeile, so geht keiner verloren */
const kopf = fs.readFileSync(pfad.join(__dirname, 'ablauf.js'), 'utf8'), teile = [...kopf.matchAll(/^ {2}async (\w+)\(\)/gm)].map(v => v[1]);
for (const t of teile) t === 'ansicht' ? ['schmal', 'mittel', 'breit'].forEach(b => laeufe.push(['ablauf.js', 'ansicht:' + b])) : laeufe.push(['ablauf.js', t]);
/* weitere Prüfdateien melden ihre Teile selbst mit „--teile“ (eine Zeile je Teil) */
for (const f of ['telefon.js', 'stimme.js', 'stimmfluss.js', 'buehne.js', 'einseite.js', 'nativ.js', 'steuern.js', 'dienste2.js', 'rufwort.js', 'gehoer.js', 'fenster.js', 'wetter.js', 'ich.js', 'auftakt.js', 'holo-dinge.js', 'leute.js', 'bilder.js', 'moodboard.js', 'netz.js', 'papier.js', 'hintergrund.js', 'helfer.js', 'pc.js', 'besprechung.js', 'anhang.js', 'geraet.js', 'abschrift.js', 'bildmass.js', 'system.js', 'sprache.js']) if (da(f)) { const m = fs.readFileSync(pfad.join(__dirname, f), 'utf8').match(/(?:\/\*|^) *Teile: ([^*]+)\*\//m); m ? m[1].trim().split(/[\s,]+/).forEach(t => laeufe.push([f, t])) : laeufe.push([f]) }
/* die neueren schreiben jeden Teil als „  async name(…)“; von dort kommen die Namen, keiner muss sie nachtragen */
for (const f of ['szene', 'felder', 'foto', 'vergleich', 'welt', 'simulation', 'tag', 'gedaechtnis', 'regie', 'zeitbild', 'raeume', 'haende', 'atelier', 'wissen', 'koennen', 'schutz', 'zeigen', 'nachrichten', 'vorstellen', 'leitstand', 'papier2', 'playlist', 'diktat', 'neben', 'post2', 'rechner2', 'word', 'spiele', 'werke', 'boerse', 'lernen', 'deuten', 'geist', 'vortrag', 'alltag2', 'alltag3', 'denken', 'arbeit', 'genau', 'probe', 'projekt', 'konto', 'mitarbeiten', 'start', 'strivon'].map(n => n + '.js')) if (da(f)) for (const m of fs.readFileSync(pfad.join(__dirname, f), 'utf8').matchAll(/^ {2}async (\w+)\(/gm)) laeufe.push([f, m[1]]);
for (const f of ['wiki.js', 'blick.js', 'server.js', 'schach.js']) if (da(f)) laeufe.push([f]);
const plan = laeufe.map(l => l.filter(Boolean)).filter(l => !nur.length || nur.some(w => l.join(' ').includes(w)));
let i = 0, schlecht = 0, fertig = 0; const t0 = Date.now(), aus = [];
const einer = async () => { while (i < plan.length) { const l = plan[i++], s = Date.now(); const [code, text] = await new Promise(ja => { let t = ''; const p = spawn(process.execPath, [pfad.join(__dirname, l[0]), ...l.slice(1)], { cwd: __dirname }); p.stdout.on('data', d => t += d); p.stderr.on('data', d => t += d); const uhr = setTimeout(() => { t += '\nABGEBROCHEN nach fünf Minuten'; p.kill('SIGKILL') }, 3e5); /* mit SIGKILL beendet gibt es keinen Rückgabewert: das ist ein Fehler */ p.on('close', c => { clearTimeout(uhr); ja([c === null ? 1 : c, t.trim()]) }) });
    const letzte = text.split('\n').pop() || ''; fertig++; if (code) { schlecht++; aus.push(`\n### ${l.join(' ')}\n${text.slice(0, 3500)}`) } console.log(`${code ? 'XX' : 'ok'} ${l.join(' ').padEnd(26)} ${letzte.slice(0, 90)}  (${Math.round((Date.now() - s) / 1e3)} s)`) } };
Promise.all(Array.from({ length: Math.max(1, zugleich) }, einer)).then(() => { if (aus.length) console.log(aus.join('\n')); console.log(`\n${fertig - schlecht} von ${fertig} Läufen sauber, ${Math.round((Date.now() - t0) / 1e3)} s`); process.exit(schlecht ? 1 : 0) });
