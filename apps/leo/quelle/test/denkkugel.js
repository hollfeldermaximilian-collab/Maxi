/* Weltkugel beim Nachdenken: lang, kurz, Übergang, Fehler, aktives Motiv, kleines Fenster. Aufruf: node test/denkkugel.js gross|motiv|klein [bildordner] */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const was = process.argv[2] || 'gross', bild = process.argv[3], dir = __dirname; let gut = 0, falsch = 0;
const ok = (n, b, d) => { if (b) gut++; else { falsch++; console.log('XX ' + n + '\n      ' + JSON.stringify(d ?? '').slice(0, 700)); } };
(async () => {
  const attrappe = require('./attrappe.js');
  const seite = fs.readFileSync(path.join(dir, 'seite.html'), 'utf8').replace(/}\n<\/script>(?![\s\S]*}\n<\/script>)/, () => '\nself.__d={frage,holo,holoWeg,HOLO,KERN,halt:()=>{try{haltAlles()}catch{}},get z(){return B.z},get form(){return HOLO.jetzt?.form||""},get klein(){return DENKKUGEL.an},formSetzen,MOODBOARD,get nr(){return nr}};}\n</script>');
  const sv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(seite); }); await new Promise(f => sv.listen(0, f));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), c = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: bild ? 2 : 1, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  await c.route(u => !/^http:\/\/localhost/.test(u.href), r => r.abort());
  const p = await c.newPage(), F = [], an = (f, a) => p.evaluate(f, a), zeit = ms => new Promise(r => setTimeout(r, ms)), foto = async n => { if (bild) await p.screenshot({ path: path.join(bild, n + '.png') }); }; p.on('pageerror', e => F.push(e.message));
  await p.addInitScript(() => localStorage.setItem('ion.einst', JSON.stringify({ name: 'Erika', ort: 'Nürnberg', tagesbericht: 'aus', m: { begruessung: false } }))); await p.addInitScript(attrappe, { leer: true }); await p.goto('http://localhost:' + sv.address().port + '/'); await p.waitForFunction(() => self.__d && self.__ion, null, { timeout: 30000 }); await zeit(1500); await an(() => { try { __ion.halt?.(); } catch {} });
  /* schreibt auf, was wann in der Mitte stand */
  await an(() => { self.spur = []; let alt = ''; setInterval(() => { const s = (__d.form || '-') + (__d.klein ? '+klein' : ''); if (s !== alt) { alt = s; spur.push([s, Date.now(), __d.z]); } }, 40); });
  const denk = (t, ms, a = 'Ich empfehle drei feste Blöcke am Vormittag.') => an(([t, ms, a]) => { self.denkzeit = ms; self.antwort = a; spur.length = 0; self.t0 = Date.now(); self.fertig = 0; Promise.resolve(__d.frage(t)).then(() => { self.fertig = Date.now(); }); }, [t, ms, a]);
  const bis = (f, ms = 12000) => p.waitForFunction(f, null, { timeout: ms, polling: 50 }).then(() => true, () => false), spur = () => an(() => spur.map(s => [s[0], s[1] - t0, s[2]]));
  if (was === 'gross') {
    await denk('Wie plane ich am besten meine nächste Woche', 5200);
    ok('bei langem Denken kommt die Weltkugel', await bis(() => __d.form === 'denkt', 5000), await spur());
    const S = await spur(), ab = S.find(s => s[0] === 'denkt')?.[1]; ok('nicht sofort, erst nach gut einer Sekunde', ab > 900, S); ok('und nur, während er denkt', S.find(s => s[0] === 'denkt')?.[2] === 'denkt', S);
    await zeit(1900); const A = await an(() => [__d.KERN.dreh, __d.HOLO.jetzt?.form, __d.KERN.m]); await foto('denk-gross'); await zeit(700); const Z = await an(() => __d.KERN.dreh); ok('sie dreht sich ruhig', Z > A[0] && Z - A[0] < 1.2, [A, Z]);
    const g = await an(() => { const r = __d.KERN.roh; if (!r) return null; let n = 0, w = 0; for (let i = 0; i < r.hell.length; i++) if (r.hell[i] > 0) { n++; const o = Math.hypot(r.orte[i * 3], r.orte[i * 3 + 1], r.orte[i * 3 + 2]); if (o > .9 && o < 1.1) w++; } return [n, w / n]; });
    ok('viele einzelne Punkte auf einer Kugel', !g || g[0] > 6000 && g[1] > .99, g); ok('kein Ringgebilde', await an(() => __d.KERN.denkt.w) < .2);
    await bis(() => self.fertig, 9000); ok('danach geht sie von selbst', await bis(() => __d.form !== 'denkt', 4000), await spur());
    /* kurz */
    await an(() => { self.dz = []; self.dw = setInterval(() => { if (__d.z === 'denkt') dz.push(Date.now()); }, 20); }); await denk('Und wie am Montag', 40); await bis(() => self.fertig, 5000); await zeit(1500); const D = await an(() => { clearInterval(dw); return dz.length ? dz.at(-1) - dz[0] : 0; }); ok('bei kurzer Antwort bleibt sie aus (' + D + ' ms)', D > 1200 || !(await spur()).some(s => /denkt|klein/.test(s[0])), await spur());
    /* Übergang in das Ergebnis: kein Loch dazwischen */
    await denk('Worauf sollte ich bei gesundem Schlaf achten', 6000); ok('wieder da', await bis(() => __d.form === 'denkt', 6000), await spur()); await zeit(600); await an(() => __d.holo('globus', {})); await zeit(300); const U = await spur(); ok('verwandelt sich in das Ergebnis', U.findIndex(s => /^globus/.test(s[0])) > 0 && U[U.findIndex(s => /^globus/.test(s[0])) - 1][0] === 'denkt', U);
    await bis(() => self.fertig, 9000); await an(() => __d.holoWeg());
    /* unterbrochen */
    await denk('Wie lerne ich am besten für eine Prüfung', 9000); await bis(() => __d.form === 'denkt', 6000); await an(() => { __ion.halt(); }); ok('nach einem Stopp bleibt kein Denken stehen', await bis(() => __d.form !== 'denkt' && __d.z !== 'denkt', 3500), [await spur(), await an(() => __d.z)]);
    /* Fehler */
    await an(() => { self.denkzeit = 2600; self.spur.length = 0; const alt = self.claude?.complete; if (alt) { self.altRuf = alt; self.claude.complete = async () => { await new Promise(r => setTimeout(r, 2600)); throw Error('weg'); }; } self.fertig = 0; Promise.resolve(__d.frage('Wie plane ich den Februar')).then(() => { self.fertig = 1; }); }); await bis(() => self.fertig, 15000); ok('nach einem Fehler ebenso', await bis(() => __d.form !== 'denkt' && __d.z !== 'denkt', 4500), await an(() => [__d.form, __d.z]));
  }
  if (was === 'motiv') {
    await an(() => __d.holo('globus', {})); await zeit(1800); const vor = await an(() => __d.HOLO.jetzt?.form);
    await denk('Wie plane ich am besten meine nächste Woche', 4200); ok('oben kommt die kleine Kugel', await bis(() => __d.klein, 5000), await spur()); await zeit(900); await foto('denk-motiv');
    ok('das Motiv bleibt stehen', await an(() => __d.form) === vor && !(await spur()).some(s => /^denkt/.test(s[0])), await spur());
    const r = await an(() => { const e = document.getElementById('denkkugel'), k = e.getBoundingClientRect(), x = e.getContext('2d').getImageData(0, 0, e.width, e.height).data; let n = 0; for (let i = 3; i < x.length; i += 4) if (x[i] > 40) n++; return { k: [k.x + k.width / 2, k.y, k.width], n, o: getComputedStyle(e).opacity, l: e.getAttribute('aria-label') }; }); ok('sichtbar, oben in der Mitte, aus Punkten', r.n > 150 && Math.abs(r.k[0] - 640) < 260 && r.k[1] < 90 && +r.o > .5 && /denkt nach/.test(r.l), r);
    await bis(() => self.fertig, 9000); ok('danach ganz weg', await bis(() => !__d.klein && document.getElementById('denkkugel').hidden, 4000)); await an(() => __d.holoWeg());
  }
  if (was === 'klein') {
    await p.setViewportSize({ width: 300, height: 340 }); await an(() => __d.formSetzen('klein', true)); await zeit(700);
    await denk('Wie plane ich am besten meine nächste Woche', 4200); ok('auch im kleinen Fenster', await bis(() => __d.form === 'denkt', 5000), [await spur(), await an(() => document.body.dataset.form)]); await zeit(1900); await foto('denk-klein'); await bis(() => self.fertig, 9000); ok('und danach weg', await bis(() => __d.form !== 'denkt', 4000), await spur());
  }
  ok('keine Seitenfehler', !F.length, F); console.log(`${was}: ${gut} richtig, ${falsch} falsch`); await b.close(); sv.close(); process.exit(falsch ? 1 : 0);
})().catch(e => { console.log('XX ' + e.stack); process.exit(1); });
