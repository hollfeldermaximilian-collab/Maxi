"""Zeichnet das L.E.O.-Zeichen als SVG: python3 symbol.py <ordner> legt gross.svg, mittel.svg und klein.svg ab, für Windows zusätzlich randlos.
Gerastert hat sie ein Browser: gross ab 128 Punkten, mittel für 48 und 64, klein darunter. Die Bögen stehen ebenso in Mac/Menueleiste.swift und Windows/App/Zeichen.cs."""
import math,sys
def pol(r,a): a=math.radians(a-90); return 512+r*math.cos(a),512+r*math.sin(a)
def bogen(r,a,b,w,f='url(#m)',o=1,cap='butt'):
    x,y=pol(r,a); X,Y=pol(r,b); return f'<path d="M{x:.2f} {y:.2f}A{r} {r} 0 {1 if (b-a)%360>180 else 0} 1 {X:.2f} {Y:.2f}" fill="none" stroke="{f}" stroke-width="{w}" stroke-opacity="{o}" stroke-linecap="{cap}"/>'
def ring(r,w,o=1,f='url(#m)'): return f'<circle cx="512" cy="512" r="{r}" fill="none" stroke="{f}" stroke-width="{w}" stroke-opacity="{o}"/>'
def wort(h,w,cx=512,cy=512,punkte=True):
    # L . E . O . : einfache Striche, O als Kreis
    b=h*.60; e=h*.62; o=h; p=h*.13; lu=h*.17; d=w*1.15
    teile=[]; x=0; top=cy-h/2; bot=cy+h/2; s=w/2
    def L(x): return f'M{x+s} {top}V{bot-s}H{x+b}'
    def E(x): return f'M{x} {top+s}H{x+e}M{x} {cy}H{x+e*.86}M{x} {bot-s}H{x+e}'
    breite=b+e+o+(3 if punkte else 0)*d+ (5 if punkte else 2)*lu + (0 if punkte else 2*lu*.8)
    X=cx-breite/2; aus=''; st='fill="none" stroke="url(#t)" stroke-linecap="butt" stroke-linejoin="miter" stroke-width="%s"'%w
    dot=lambda x:f'<rect x="{x:.1f}" y="{bot-d:.1f}" width="{d:.1f}" height="{d:.1f}" rx="{d/2:.1f}" fill="url(#t)"/>'
    l2=lu if punkte else lu*1.8
    aus+=f'<path d="{L(X)}" {st}/>'; X+=b+l2*(.75 if punkte else 1)
    if punkte: aus+=dot(X); X+=d+l2*1.1
    aus+=f'<path d="{E(X)}" {st}/>'; X+=e+l2*(.9 if punkte else 1)
    if punkte: aus+=dot(X); X+=d+l2
    aus+=f'<circle cx="{X+o/2}" cy="{cy}" r="{o/2-s}" {st}/>'; X+=o+l2*.6
    if punkte: aus+=dot(X)
    return aus
DEF='''<defs>
<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1e24"/><stop offset=".5" stop-color="#0d0f13"/><stop offset="1" stop-color="#050608"/></linearGradient>
<radialGradient id="h" gradientUnits="userSpaceOnUse" cx="512" cy="512" r="420"><stop offset="0" stop-color="#8fc4ff" stop-opacity=".16"/><stop offset=".62" stop-color="#7fb8ff" stop-opacity=".07"/><stop offset="1" stop-color="#65b7ff" stop-opacity="0"/></radialGradient>
<linearGradient id="m" gradientUnits="userSpaceOnUse" x1="250" y1="190" x2="780" y2="840"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#eef5ff"/><stop offset="1" stop-color="#b9d6f5"/></linearGradient>
<linearGradient id="t" gradientUnits="userSpaceOnUse" x1="0" y1="430" x2="0" y2="600"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dcebfb"/></linearGradient>
<linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".4" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".03"/></linearGradient></defs>'''
def svg(art,voll=False):
    if voll: x,s=0,1024
    else: x,s=100,824
    rr=s*.2237
    f=f'<rect x="{x}" y="{x}" width="{s}" height="{s}" rx="{rr}" fill="url(#g)"/><rect x="{x}" y="{x}" width="{s}" height="{s}" rx="{rr}" fill="url(#h)"/>'
    kante=f'<rect x="{x+1.5}" y="{x+1.5}" width="{s-3}" height="{s-3}" rx="{rr-1.5}" fill="none" stroke="url(#k)" stroke-width="3"/>'
    q=1024/824 if voll else 1
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{DEF}{f}<g transform="translate(512 512) scale({q}) translate(-512 -512)">{art}</g>{kante}</svg>'
ARME=[(-60,60),(118,173),(187,242)]
def arme(r,w): return ''.join(bogen(r,a,b,w) for a,b in ARME)
# gross: das ganze Zeichen; mittel: weniger Striche, kräftiger; klein: nur Ring und L
A=ring(304,4,.30)+arme(304,20)+''.join(bogen(266,a-.8,a+.8,15,o=.42) for a in range(0,360,6))+bogen(232,62,208,8,o=.92)+bogen(232,242,388,8,o=.92)+wort(100,14.5)
C=arme(302,34)+bogen(226,62,208,13,o=.85)+bogen(226,242,388,13,o=.85)+wort(108,20,punkte=False)
K=arme(304,62)+f'<path d="M442 374V636H606" fill="none" stroke="url(#t)" stroke-width="72"/>'
if __name__=='__main__':
    for n,a in dict(gross=A,mittel=C,klein=K).items():
        for v in (False,True): open(f"{sys.argv[1]}/{n}{'-randlos' if v else ''}.svg",'w').write(svg(a,v))
