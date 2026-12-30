/* Bordbefehle im echten Browser: Satz hinein, Antwort und Wirkung prüfen. Feste Uhr: Mittwoch, 30.12.2026, 14:00.
   node befehle.js [-f2 … -f8] [-o] [Suchwort]  zeigt mit „-a“ alle Antworten */
process.env.TZ = 'Europe/Berlin'; /* wie die Seite, sonst stimmt nach Mitternacht der Tag nicht */
const { chromium } = require('playwright'), attrappe = require('./attrappe.js'), datei = process.argv.slice(2).find(a => /^-[f]/.test(a)), F = require(datei ? './faelle' + datei.slice(2) + '.js' : './faelle.js');
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' }), p = await c.newPage(), nur = process.argv.slice(2).filter(a => a[0] !== '-')[0], alle = process.argv.includes('-a'), art = process.argv.includes('-o');
  p.on('pageerror', e => console.log('SEITENFEHLER', e.stack.split('\n').slice(0, 3).join(' | ')));
  await p.clock.install({ time: new Date('2026-12-30T14:00:00+01:00') });
  await c.route(/^https?:/, x => x.abort()); await p.addInitScript(attrappe, F.opt || {});
  await p.goto('file://' + __dirname + '/seite.html'); await p.clock.runFor(1500);
  const r = await p.evaluate(async ({ F, nur, art, mitNach }) => {
    const O = self.__ion, aus = [], warte = v => Promise.race([v, new Promise((_, n) => self.echtUhr ? 0 : 0)]);
    const text = v => v == null ? String(v) : typeof v === 'string' ? v : v.text ?? JSON.stringify(v);
    for (const f of F) {
      const [s, soll, wirk] = f; if (nur && !s.toLowerCase().includes(nur.toLowerCase())) continue;
      f.ist = ''; if (f[3]) (0, eval)(f[3]); for (let satz of s.split(' ⏎ ')) { if (art && satz !== '#neu') satz = (satz.length > 14 && !/^(?:hey )?l\.? ?e\.? ?o\b/i.test(satz) ? 'Leo, ' : '') + satz[0].toUpperCase() + satz.slice(1) + (/^(?:was|wie|wo|wer|wann|warum|kannst|soll|bin|ist|hast|gibt)\b/i.test(satz) ? '?' : '.');
        if (satz === '#neu') { O.neuesGespraech(); O.thema = null; O.rest = ''; continue }
        let v; try { v = O.bord(satz); if (v?.then) v = await v } catch (e) { v = 'FEHLER ' + (e?.stack || JSON.stringify(e)).split('\n').slice(0, 3).join(' | ') }
        f.ist = text(v) + (v?.sprache ? ` [${v.sprache}]` : ''); if (mitNach && v?.nach) { const n = await Promise.race([Promise.resolve(v.nach()).catch(e => 'FEHLER ' + e.message), new Promise(r => setTimeout(r, 6000, 'HAENGT'))]); if (n) f.ist += ' ' + text(n) }
      }
      let w = true, wt = ''; if (wirk) try { w = !!(0, eval)(`(O=>${wirk})`)(O) } catch (e) { w = false; wt = e.message }
      if (f[3]) (0, eval)('schluckt=false'); const ok = new RegExp(soll, 'is').test(f.ist) && w && (f.ist !== 'null' || /null/.test(soll)); aus.push([ok, s, f.ist, soll, w, wt, wirk]); if (!wirk?.includes('/*bleib*/')) { O.dialog = null }
    }
    return aus
  }, { F: [...F], nur, art, mitNach: !!F.opt });
  let falsch = 0; for (const [ok, s, ist, soll, w, wt, wirk] of r) { if (!ok) falsch++; if (!ok || alle) console.log(`${ok ? 'ok ' : 'XX '}> ${s}\n     ${ist.slice(0, 260)}${ok ? '' : `\n     soll: ${soll}${w ? '' : '  WIRKUNG FEHLT ' + wt + '\n     geprüft: ' + String(wirk).slice(0, 400)}`}`) }
  console.log(`${r.length - falsch} richtig, ${falsch} falsch`); await b.close(); process.exit(falsch ? 1 : 0)
})().catch(e => { console.log('ABBRUCH', e.message.slice(0, 900)); process.exit(1) });
