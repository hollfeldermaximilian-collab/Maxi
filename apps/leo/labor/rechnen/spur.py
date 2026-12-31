"""Setzt Messstellen in eine Kopie des Arbeiters."""
import pathlib, sys
q = pathlib.Path(sys.argv[1])
c = (q / 'auge/arbeiter.js').read_text('utf-8').replace('/*GESTALT*/', (q / 'js/02-gestalt.js').read_text('utf-8').strip())
def rein(alt, neu):
    global c
    assert c.count(alt) == 1, (c.count(alt), alt[:60])
    c = c.replace(alt, neu)
hilfe = '''
const zahl = (was, v, mehr = {}) => { let k = 0, erst = -1, min = 1/0, max = -1/0; for (let i = 0; i < v.length; i++) { const u = v[i]; if (!(u - u === 0)) { k++; if (erst < 0) erst = i } else { if (u < min) min = u; if (u > max) max = u } } postMessage({ art: 'spur', was, n: v.length, krumm: k, erst, wert: erst < 0 ? null : String(v[erst]), min, max, womit, ...mehr }) };
'''
rein('const melde = ', hilfe + 'const melde = ')
rein("v = r[s.outputNames[0]].data; let min", "v = r[s.outputNames[0]].data; zahl('netz ' + netz, v, { soll: w * h, dims: r[s.outputNames[0]].dims.join('x'), typ: v.constructor.name }); let min")
rein("} catch { d = GESTALT.woelben(B) }", "; zahl('tiefe normiert', d, { a, e, q: q.length }) } catch (f) { d = GESTALT.woelben(B); zahl('gewoelbt', d, { warum: String(f.message || f) }) }")
rein("m = y1 / z; for (let i = 0; i < d.length; i++) d[i] -=", "m = y1 / z; zahl('vor dem Aufrichten', d, { s, m, z, y1, d1, yy, yd }); for (let i = 0; i < d.length; i++) d[i] -=")
rein("const g = GESTALT.ausBild(B, d, n,", "zahl('aufgerichtet', d); const g = GESTALT.ausBild(B, d, n,")
rein("}), mass = GESTALT.rahmen(g.orte).mass;\n  /* der Ausschnitt", "}), mass = GESTALT.rahmen(g.orte).mass; for (const k of ['orte', 'farben', 'normalen']) zahl('fertig ' + k, g[k], { zart: g.zart, mass: mass.join(' '), sorte, guete: JSON.stringify(guete) });\n  /* der Ausschnitt")
rein("d=ebnen(wachsen(roh,w,h,4),A,w,h,zart);", "gew=wachsen(roh,w,h,4),d=(self.SPUR?.('gewachsen',gew),ebnen(gew,A,w,h,zart));self.SPUR?.('geebnet',d,{zart,voll,um,tief});")
rein("const Z=ziehe(G,N),s=1/Math.max(w,h),orte=new Float32Array(N*3),farben=new Float32Array(N*3),normalen=new Float32Array(N*3);\n  for(let k=0;k<N;k++){const i=Z[k],x=i%w", "self.SPUR?.('gewicht',G);const Z=ziehe(G,N);self.SPUR?.('gezogen',Z);const s=1/Math.max(w,h),orte=new Float32Array(N*3),farben=new Float32Array(N*3),normalen=new Float32Array(N*3);\n  for(let k=0;k<N;k++){const i=Z[k],x=i%w")
rein("return Object.assign(fertig({orte,farben,normalen}),{zart})}", "self.SPUR?.('orte roh',orte);self.SPUR?.('normalen roh',normalen);const O=folge(orte);self.SPUR?.('folge',O);return Object.assign(fertig({orte,farben,normalen}),{zart})}")
c = c.replace('onmessage = (', 'self.SPUR = zahl;\nonmessage = (', 1)
c = c.replace("if (!eng) { try { chip =", "if (!eng && !location.search) { try { chip =", 1)
pathlib.Path(sys.argv[2]).write_text(c, 'utf-8')
