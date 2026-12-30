/* Das Bild des Auftakts, ganz auf der Grafikkarte. Es erzählt, wie aus einem Lichtpunkt L.E.O. wird, und das Lied treibt jede Bewegung:
   ein Punkt im Schwarz – 0,73 er öffnet sich zur nächtlichen See, durch die der Klang als Welle läuft – 2,89 sie hebt ab und zieht als Schwarm –
   5,06 der Schwarm wird zum Namen, erst aus Punkten, dann aus Glas – 6,14, 7,17, 7,69 je eine Druckwelle – ab 8,12 zerfällt alles in den Kern der Seite.
   Es sind immer dieselben Punkte. Wo jeder steht, rechnet der Schattierer allein aus der Zeit: Fallen Bilder aus, bleibt der Takt.
   auftaktMaler(leinwand, ort) gibt {mal(t,warte), klang(aufnahme), weg()} zurück oder null, wenn das Gerät es nicht kann. ort() sagt, wo der Name steht: {x,y,h}.
   mal() liefert false, wenn der Rechner selbst mit der kleinsten Stufe nicht mitkommt: Dann übernimmt der schlichte Name. weg() gibt alles wieder frei.
   Zur Seite hin gibt es nur diese Übergabe: KERN.orte(z,n) füllt je Punkt x, y, Farbe und Helligkeit, Größe; KERN.saat(i) die Tönung; KERN.n und KERN.RUHE sagen, wie viele es in Ruhe sind. */
const AUFTAKTSCHLAG=[.73,2.89,5.06,6.14,7.17,7.69],AUFTAKTZERFALL=8.12;
/* Lautstärke der Aufnahme über neun Sekunden, 256 Werte von 0 bis z. Kommt der Ton, wird sie an ihm neu gemessen. */
const AUFTAKTHUELLE='000000000000000000015uzzrrtvustutsstwwvvvwvvlda52222211111111111111000000110000024fuzzzvyzyyxyuvqtsvvwxzztnk743322211111111111110000000000101222pzxwwwyyvxvquqsuuuvutvshc43322aowxwuuvvwustwuuwxxzyuwoha4332jsuywzwwrkb4337qtzvwtvryzyxtyxpjc6322222111111111110';
/* Maße des Namens in Versalhöhen, von der Mitte aus: L, Punkt, E, Punkt, O, Punkt. Sie gelten für das Glas und für die Punkte, in die es zerfällt. */
const LEOFORM={breite:3.86,L:-1.93,p1:-1.075,E:-.70,p2:.175,O:1.04,p3:1.81};
const LEOECKEN=(()=>{const r=.045,s=.215,a=r,b=1-r,c=s-r,L=[[a,a],[.63-r,a],[.63-r,c],[c,c],[c,b],[a,b]],w=.64-r,m=.58-r,u=(1-s)/2+r,o=(1+s)/2-r,k=1-s+r,E=[[a,a],[w,a],[w,c],[c,c],[c,u],[m,u],[m,o],[c,o],[c,k],[w,k],[w,b],[a,b]];return[...L.map(p=>[p[0]+LEOFORM.L,p[1]-.5]),...E.map(p=>[p[0]+LEOFORM.E,p[1]-.5])].map(p=>`vec2(${p.map(v=>v.toFixed(4))})`).join()})();
function leoPunkte(n){const s=.215,F=LEOFORM,T=[[F.L,-.5,s,1],[F.L+s,-.5,.63-s,s],[F.E,-.5,s,1],[F.E+s,-.5,.64-s,s],[F.E+s,-.5+(1-s)/2,.58-s,s],[F.E+s,.5-s,.64-s,s]],K=[F.p1,F.p2,F.p3],A=T.map(t=>t[2]*t[3]),r1=.535,r0=r1-s,rp=.118,AO=Math.PI*(r1*r1-r0*r0),AP=Math.PI*rp*rp,ganz=A.reduce((a,b)=>a+b)+AO+3*AP,aus=new Float32Array(n*2);
 for(let i=0;i<n;i++){let u=((i*.7548776662)%1)*ganz,v=(i*.5698402910)%1,w=(i*.3819660113+.13*Math.sin(i))%1,k=0;w=(w+1)%1;for(;k<T.length&&u>A[k];k++)u-=A[k];
  if(k<T.length){aus[i*2]=T[k][0]+v*T[k][2];aus[i*2+1]=T[k][1]+w*T[k][3];continue}
  if(u<AO){const r=Math.sqrt(r0*r0+w*(r1*r1-r0*r0)),a=v*6.28319;aus[i*2]=F.O+Math.cos(a)*r;aus[i*2+1]=Math.sin(a)*r;continue}
  const r=Math.sqrt(w)*rp,a=v*6.28319;aus[i*2]=K[Math.min(2,Math.floor((u-AO)/AP))]+Math.cos(a)*r;aus[i*2+1]=-.5+rp+Math.sin(a)*r}
 return aus}
/* Stufen des Bildes: 0 voll; 1 weniger Punkte und kein großer Schimmer; 2 und 3 je halbe Auflösung und halbe Punktzahl; 4 nur noch der schlichte Name.
   Ohne Grafikchip geht es gleich bei 2 los, und die gefundene Stufe gilt auch fürs nächste Öffnen. */
let auftaktStufe=2;
function auftaktMaler(leinwand,ort){let g=null;try{g=leinwand.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,powerPreference:'high-performance'})}catch{}if(!g||!g.getExtension('EXT_color_buffer_float')&&!g.getExtension('EXT_color_buffer_half_float'))return null;
 /* R: Ziel in Bildpunkten, Bildpunkte je Bildschirmpunkt, Größe der Punkte. C: Mitte und Versalhöhe in Bildpunkten. T: Zeit, Lautstärke, Glas, Zerfall. */
 const KOPF=`#version 300 es
precision highp float;precision highp int;uniform vec4 R,C,T;uniform highp sampler2D H;
/* schwer und weich: zieht an, holt auf, kommt zur Ruhe */
float zieh(float x,float a){x=max(x,0.)*a;return 1.-(1.+x)*exp(-x);}
/* die Druckwellen der drei letzten Anschläge: Verschiebung und Stärke am Ort p. Sie kommen von weit unten links, von unten und von rechts. */
vec3 stoss(vec2 p){vec3 v=vec3(0.);
#define W(z,o) {float t=T.x-z;if(t>0.&&t<1.6){vec2 d=p-o;float l=length(d),x=l-length(o)+2.6-t*7.5,k=exp(-x*x*2.6)*exp(-t*1.5);v+=vec3(d/l*k,k);}}
W(6.14,vec2(-7.,-2.6)) W(7.17,vec2(.6,-8.)) W(7.69,vec2(7.5,3.))
return v;}
`,VOLL=`#version 300 es
in vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`,
 SCHWARMV=KOPF+`in vec4 a,b,c;out vec4 f;flat out float weit;uniform vec4 K,B,P;uniform highp sampler2D Z;
float laut(float t){return textureLod(H,vec2(t/9.,.5),0.).r;}
vec2 dr(vec2 p,float w){float c=cos(w),e=sin(w);return vec2(c*p.x-e*p.y,e*p.x+c*p.y);}
float kamm(float w){return exp((sin(w)-1.)*1.35);}
/* die See: Dünung aus drei Richtungen. Der Klang kommt aus der Mitte und trägt die Lautstärke jedes Augenblicks nach außen. */
vec2 see(vec2 s,float r,float t){float e=laut(t-r/8.5),q=.5*sin(s.x*.47+s.y*.31+t*.5),w1=kamm(dot(s,vec2(.62,1.15))-t*2.1+q),w2=kamm(dot(s,vec2(-1.35,.75))-t*2.7-q*1.6),w3=kamm(r*1.55-t*6.2+q*2.4),w4=sin(dot(s,vec2(2.9,-2.2))+t*3.4+q*3.);
 return vec2(.15*w1+.09*w2-.10+e*(.46*w3+.24*w1*w2+.05*w4),e);}
/* der Schwarm: ein langes, dünnes Tuch aus Punkten, das sich dreht, faltet und einschnürt wie Stare am Abend; wo es sich faltet, wird es dicht */
vec3 stare(vec3 g,float t){float x=g.x*2.05,w=t*1.35-x*.55,spitz=exp(-g.x*g.x*.62),eng=spitz*(.22+.78*pow(.5+.5*sin(x*1.35-t*1.5+.9),1.4));vec3 p=vec3(x,g.y*1.55*eng,g.z*(.05+.16*eng));
 p.z+=.85*eng*sin(g.y*2.7+x*1.1+t*1.2);p.y+=.26*eng*sin(g.y*4.6-x*2.1-t*1.9);p.yz=dr(p.yz,.35+1.35*sin(x*.70+t*.95));
 p.y+=.74*sin(x*.95+w)+.16*sin(x*2.2-t*1.9);p.z+=.70*cos(x*.75-w*.9);p.x+=.34*sin(p.y*1.9+t*1.2);
 p+=.075*sin(p.yzx*3.3+vec3(0.,2.,4.)+t*2.1)+.022*sin(p.zxy*9.3+t*3.);return p*(1.+.14*T.y);}
void main(){float t=T.x,z1=a.w,z2=b.w;gl_PointSize=1.;gl_Position=vec4(3.,3.,0.,1.);f=vec4(0.);weit=0.;
 /* der erste Punkt, aus dem alles wird: ein heller Kern und zwei weiche Höfe */
 float keim=1.-zieh(t-.73,5.4);if(gl_VertexID<3&&keim>.02){float i=float(gl_VertexID),at=B.w,s=(i<.5?.075:i<1.5?.34:1.5)*C.z*(1.+.10*at)*(1.+2.2*(1.-keim)+.5*T.y);gl_Position=vec4(C.x/R.x*2.-1.,1.-C.y/R.y*2.,0.,1.);gl_PointSize=max(s,3.);f=vec4(i<.5?vec3(.96,.99,1.):i<1.5?vec3(.50,.82,1.):vec3(.16,.44,.95),(i<.5?1.:i<1.5?.40:.13)*(.80+.20*at+.9*T.y)*keim);return;}
 if(t<.73)return;
 float r=length(a.xy),auf=zieh(t-.73-.014*r-.22*z2*z2,4.6)*(1.-.22*z1*(1.-zieh(t-.8,3.))),hebt=zieh(t-2.89-.012*r-.16*z1,6.),nah=zieh(t-5.06-.09*z2-.03*abs(b.x),10.),staub=step(.5,c.w),hell=1.;
 vec3 p=vec3(0.);
 if(hebt<.999){vec2 s=a.xy*auf,h=see(a.xy,r,t);p=vec3(s.x,h.x*auf,s.y);hell=(.27+.9*max(h.x,0.)+3.9*h.x*h.x+.55*h.y*max(h.x,0.))*mix(.03,1.,auf)*(.55+.9*z1*z1);}
 if(hebt>0.&&nah<.999){vec3 q=stare(b.xyz,t-2.89);float band=laut(t-.12-length(q)*.16);p=mix(p,q,hebt);p.y+=.9*z1*hebt*(1.-hebt)*4.*.5;hell=mix(hell,(.13+.26*band+.07*sin(q.x*2.4-t*3.4+q.y))*(.35+1.8*z1*z1*z1),hebt);}
 /* weniger Punkte leuchten dafür heller, in derselben Farbe */
 float mehrer=1.+1.5*(R.w-1.);
 if(nah>0.){vec3 q=c.xyz;float u=t*.22+z1*6.28;q+=staub*vec3(.16*sin(u+q.y),.12*cos(u*1.3+q.x),.2*sin(u*.7))+(1.-staub)*.006*vec3(sin(u*5.),cos(u*4.),0.);vec3 st=stoss(q.xy);q.xy+=st.xy*mix(.06,.52,staub);q.z+=st.z*mix(.06,.8,staub);
  p=mix(p,q,nah);p.xy=dr(p.xy,-.7*nah*(1.-nah)*(1.-.4*z2));float fun=.5+.5*sin(t*(1.6+2.8*z2)+z1*40.);
  hell=mix(hell,staub>.5?(.05+.62*pow(z1,5.))*(.35+1.3*smoothstep(-.5,1.1,sin(q.x*1.05+q.z*.8+1.)+.8*sin(q.y*1.9-q.x*.7+q.z)))*(1.+5.*st.z)*(1.-.97*smoothstep(.55,.0,length(max(abs(q.xy-vec2(0.,-.93))-vec2(1.25,.10),0.)))):mix(.34+.4*z1,step(.93,z2)*(.12+1.1*pow(fun,4.)*z1)*(1.+2.*st.z),T.z),nah);}
 /* Kamera */
 vec3 v=p-K.xyz;v.xz=dr(v.xz,B.x);v.yz=dr(v.yz,B.y);v.xy=dr(v.xy,B.z);float d=-v.z;if(d<.22)return;float m=C.z*6./d;vec2 o=C.xy+v.xy*vec2(1.,-1.)*m;
 float kl=m*.0125*(.62+1.05*z1*z1*z1)*R.w*(1.-.28*hebt*(1.-nah)),un=abs(1./d-1./K.w)*C.z*mix(.62,.34,hebt)*(1.-nah*(1.-staub)),g=sqrt(kl*kl+un*un),mi=1.35*R.z,gr=clamp(g,mi,46.*R.z);
 float i=hell*mehrer*min(1.,kl*kl/(gr*gr)*2.2/mix(1.,R.w,smoothstep(3.,12.,un/R.z)))*smoothstep(.22,1.1,d)*mix(exp(-max(d-7.,0.)*.13),1.,nah);
 vec3 w=mix(vec3(.09,.31,.84),vec3(.44,.80,1.),smoothstep(.03,.45,hell));w=mix(mix(w,vec3(.62,.87,1.),.8*nah*(1.-staub)),vec3(.93,.98,1.),smoothstep(.55,1.5,hell));if(z2>.988)w=vec3(1.,.74,.44);
 weit=smoothstep(3.,11.,un/R.z);
 /* Zerfall: jeder Punkt fliegt auf den Platz, den er im Kern hat; die überzähligen vergehen auf dem Weg dorthin */
 float ab=t-P.x-z1*.12-min(length(c.xy)*.055,.17);if(ab>0.){int n=int(P.z),j=gl_VertexID%n;vec4 z=texelFetch(Z,ivec2(j%128,j/128),0);float e=clamp(ab/.50,0.,1.);e=e*e*e*(e*(e*6.-15.)+10.);float bo=sin(3.14159*e);vec2 l=z.xy*R.z-o;o+=l*e+vec2(-l.y,l.x)*bo*(.30+.35*(z2-.5))+(vec2(z1,fract(z1*17.3+z2))-.5)*bo*C.z*1.5;
  float fa=floor(z.z),he=fract(z.z)/.98,mehr=gl_VertexID<n?1.:1.-smoothstep(.35,.95,e);w=mix(w,vec3(.70,.91,1.),smoothstep(0.,.08,ab));w=mix(w,fa>1.5?vec3(1.,.70,.36):fa>.5?vec3(.82,.95,1.):mix(vec3(.16,.44,1.),vec3(.34,.77,1.),a.z),e*e);gr=mix(max(gr,C.z*.016),z.w*R.z,e);i=mix(mix(i,gl_VertexID<n?.9:.13,smoothstep(0.,.12,ab)*(1.-e)),he,e*e)*P.y*mehr;weit*=1.-e;}
 gl_Position=vec4(o/R.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);gl_PointSize=gr;f=vec4(w,i);}`,
 SCHWARMF=`#version 300 es
precision highp float;in vec4 f;flat in float weit;out vec4 o;void main(){vec2 p=gl_PointCoord*2.-1.;float r=dot(p,p);if(r>1.)discard;float a=min(mix(exp(-r*4.2)*(1.-r*r),(1.-smoothstep(.55,1.,r))*(.62+.38*r),weit)*f.a,1.);o=vec4(f.rgb*a,a);}`,
 /* der Name als Feld: Abstand zum Rand und Wölbung. Einmal gezeichnet, zweimal geglättet: So wird das Glas weich wie gegossen. */
 FORMF=KOPF+`uniform vec4 M;out vec4 o;const float s=.215;
/* L und E als Vielecke, um die Rundung der Ecken verkleinert */
const vec2 V[18]=vec2[18](${LEOECKEN});
/* Abstand zum nächsten Rand, innen negativ */
float eck(vec2 p,int von,int n){float v=1.,m=1e3;for(int i=0;i<n;i++){vec2 a=V[von+i],e=V[von+(i+1)%n]-a,w=p-a,q=w-e*clamp(dot(w,e)/dot(e,e),0.,1.);m=min(m,dot(q,q));bvec3 c=bvec3(w.y>=0.,w.y<e.y,e.x*w.y>e.y*w.x);if(all(c)||all(not(c)))v=-v;}return v*sqrt(m)-.045;}
float rund(vec2 p,float r){return length(p)-r;}
float ring(vec2 p){return abs(length(p)-(.535-s*.5))-s*.5;}
float name(vec2 p){float y=-.5+.118,k=min(rund(p-vec2(${LEOFORM.p1},y),.118),min(rund(p-vec2(${LEOFORM.p2},y),.118),rund(p-vec2(${LEOFORM.p3},y),.118)));return min(min(eck(p,0,6),eck(p,6,12)),min(ring(p-vec2(${LEOFORM.O},0.)),k));}
void main(){vec2 p=(gl_FragCoord.xy/R.xy-.5)*M.xy;float d=name(p),w=clamp(-d/.10,0.,1.);o=vec4(d,sqrt(w*(2.-w)),0.,1.);}`,
 WEICHF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/R.xy;vec2 a=vec2(0.);for(int i=-7;i<8;i++){float g=exp(-float(i*i)/18.);a+=vec2(texture(S,u+R.zw*float(i)).g*g,g);}o=vec4(texture(S,u).r,a.x/a.y,0.,1.);}`,
 GLASV=`#version 300 es
in vec2 p;uniform vec4 R,C,M;out vec2 q;void main(){q=p*M.xy*.5;gl_Position=vec4((C.xy+q*C.z*vec2(1.,-1.))/R.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);}`,
 GLASF=KOPF+`in vec2 q;uniform vec4 M;uniform sampler2D S,F;out vec4 o;
float rau(vec2 p){vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
#define Q(a) fract(sin(dot(i+a,vec2(127.1,311.7)))*43758.5453)
return mix(mix(Q(vec2(0,0)),Q(vec2(1,0)),u.x),mix(Q(vec2(0,1)),Q(vec2(1,1)),u.x),u.y);}
void main(){vec2 u=q/M.xy+.5,e=M.zw;vec4 m=texture(F,u);float d=-m.r,px=1./C.z;if(d<-.34)discard;
 float da=T.z,hof=T.z,weiss=0.;if(T.w>0.){float x=.13+.74*(q.x+1.93)/3.86,r=x+(rau(q*46.)-.5)*.16+(rau(q*92.)-.5)*.10,z=T.w*1.22-.12;da*=smoothstep(z,z+.05,r);hof*=smoothstep(z-.06,z+.22,x);weiss=1.-smoothstep(z+.03,z+.20,r);}
 vec3 st=stoss(q);vec2 n=vec2(texture(F,u+vec2(e.x,0.)).g-texture(F,u-vec2(e.x,0.)).g,texture(F,u+vec2(0.,e.y)).g-texture(F,u-vec2(0.,e.y)).g)/(2.*e*M.xy)*.075;
 float drin=smoothstep(-px,px,d);vec3 k=vec3(0.);
 if(drin>0.){vec2 b=-n*1.15+st.xy*.55;float f=clamp(length(n),0.,1.),kante=exp(-d*C.z*.55/R.z),licht=dot(n,normalize(vec2(-.45,.89)));
  /* was hinter dem Glas liegt, durch die Wölbung gebrochen */
  vec2 s=gl_FragCoord.xy/R.xy+b*C.z/R.xy*.42;k=vec3(texture(S,s).r,texture(S,s+b*.010).g,texture(S,s+b*.020).b)*1.15;
  float h=q.y+.5;k+=mix(vec3(.050,.150,.290),vec3(.50,.71,.85),h*h*.80+.12)*(.92-.30*f);
  k+=vec3(.90,.97,1.)*(smoothstep(.10,.95,licht)*.62+smoothstep(.25,1.,-licht)*.26);
  k+=vec3(.55,.80,1.)*f*f*.16+vec3(.94,.98,1.)*kante*(.24+.55*max(licht,0.)+.22*max(-licht,0.));
  k+=vec3(.70,.90,1.)*st.z*(.62+.7*f);k=mix(k,vec3(.93,.98,1.)*1.25,weiss*.85);k*=drin*da;}
 float au=max(-d,0.);vec3 h=vec3(.24,.52,.86)*(exp(-au*13.)*.12+exp(-au*5.)*.065*(1.+3.*st.z))*(1.-drin)*hof*smoothstep(.34,.20,au);
 k=1.-exp(-k*1.25);o=vec4(k+h,max(drin*da*.88,max(h.b,0.)));}`,
 /* weicher Schimmer: verkleinern und wieder aufziehen */
 KLEINF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 f;void main(){vec2 u=gl_FragCoord.xy/R.xy,o=.5/R.xy;vec4 k=texture(S,u)*4.;for(int i=0;i<4;i++)k+=texture(S,u+o*(4.*vec2(i&1,i>>1)-2.));f=k/8.;}`,
 GROSSF=`#version 300 es
precision highp float;uniform sampler2D S;uniform vec4 R;out vec4 f;void main(){vec2 u=gl_FragCoord.xy/R.xy,o=1.1*R.zw;vec4 k=texture(S,u)*4.;k+=(texture(S,u+vec2(o.x,0.))+texture(S,u-vec2(o.x,0.))+texture(S,u+vec2(0.,o.y))+texture(S,u-vec2(0.,o.y)))*2.;k+=texture(S,u+o)+texture(S,u-o)+texture(S,u+vec2(o.x,-o.y))+texture(S,u+vec2(-o.x,o.y));f=k/16.;}`,
 /* der Grund: Schwarz mit einem Hauch Blau, darauf der Schimmer aller Punkte */
 GRUNDF=KOPF+`uniform sampler2D S;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/R.xy,m=(gl_FragCoord.xy-vec2(C.x,R.y-C.y))/max(R.x,R.y);vec3 k=texture(S,u).rgb*.85+vec3(.004,.011,.024)*exp(-dot(m,m)*7.)*(1.-T.w);k=1.-exp(-k);k+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;o=vec4(max(k,0.),max(1.-R.w,max(k.r,max(k.g,k.b))));}`;
 const HABE=[],hab=(art,o)=>{HABE.push([art,o]);return o},loese=()=>{for(const[art,o]of HABE)g['delete'+art](o);g.getExtension('WEBGL_lose_context')?.loseContext()};
 /* erst alle Schattierer übersetzen lassen, dann fragen, ob es ging: So arbeitet die Karte an allen zugleich */
 const bau=(v,q)=>{const p=hab('Program',g.createProgram()),l=[[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,q]].map(([a,t])=>{const s=hab('Shader',g.createShader(a));g.shaderSource(s,t);g.compileShader(s);g.attachShader(p,s);return s});for(const[n,i]of[['p',0],['a',0],['b',1],['c',2]])g.bindAttribLocation(p,i,n);g.linkProgram(p);return{p,l,u:{}}},
  fertig=({p,l,u})=>{if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error('Auftakt: '+l.map(s=>g.getShaderInfoLog(s)).join(' ')+g.getProgramInfoLog(p));for(let i=g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i--;){const n=g.getActiveUniform(p,i).name;u[n]=g.getUniformLocation(p,n)}g.useProgram(p);['S','H','Z','F'].forEach((n,i)=>u[n]&&g.uniform1i(u[n],i))};
 const schwarm=bau(SCHWARMV,SCHWARMF),form=bau(VOLL,FORMF),weichung=bau(VOLL,WEICHF),glas=bau(GLASV,GLASF),klein=bau(VOLL,KLEINF),gross=bau(VOLL,GROSSF),grund=bau(VOLL,GRUNDF);
 try{[schwarm,form,weichung,glas,klein,gross,grund].forEach(fertig)}catch(e){if(!g.isContextLost())console.error(e);loese();return null}
 /* Die Punkte. Jeder hat seinen Platz auf der See, im Schwarm und im Namen; ein Teil schwebt als Staub um den Namen. Auch die ersten paar Tausend allein ergeben das ganze Bild. */
 const VIELE=96e3,KARG=14e3,NAME=[4.62,1.78],U2=Math.PI*2,kn=Math.min(KERN.n,KERN.RUHE);
 const raum=n=>{const f=leoPunkte(n),A=new Float32Array(n*4),B=new Float32Array(n*4),C=new Float32Array(n*4),zuf=Math.random,glocke=()=>(zuf()+zuf()+zuf()-1.5)*1.15;
  for(let i=0;i<n;i++){const k=i*4,j=(i*61681)%VIELE,r=19*((j+.5)/VIELE)**.60,w=j*2.399963+zuf()*.5;A[k]=Math.cos(w)*r+(zuf()-.5)*.12;A[k+1]=Math.sin(w)*r-r*.35+(zuf()-.5)*.12;A[k+2]=KERN.saat(i%kn);A[k+3]=zuf();
   B[k]=glocke();B[k+1]=zuf()*2-1;B[k+2]=glocke();B[k+3]=zuf();const staub=i%8>4;if(staub){C[k]=glocke()*4.4;C[k+1]=glocke()*(1.5+.5*zuf())+.1;C[k+2]=-1.2+glocke()*2.6}else{C[k]=f[i*2];C[k+1]=f[i*2+1];C[k+2]=(zuf()-.5)*.10}C[k+3]=staub?1:0}
  return[A,B,C]};
 const feld=(n,w,b)=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.enableVertexAttribArray(n);g.vertexAttribPointer(n,w,g.FLOAT,false,0,0)},fuell=(b,d)=>{g.bindBuffer(g.ARRAY_BUFFER,b);g.bufferData(g.ARRAY_BUFFER,d,g.STATIC_DRAW)},
  va=hab('VertexArray',g.createVertexArray()),vf=hab('VertexArray',g.createVertexArray()),P=[0,1,2,3].map(()=>hab('Buffer',g.createBuffer()));g.bindVertexArray(va);for(let i=0;i<3;i++)feld(i,4,P[i]);g.bindVertexArray(vf);feld(0,2,P[3]);fuell(P[3],new Float32Array([-1,-1,1,-1,-1,1,1,1]));
 let geladen=0;const lade=n=>{if(n<=geladen)return;geladen=n;raum(n).forEach((d,i)=>fuell(P[i],d))};
 const stoff=(w,h,fein,innen,art,typ,d=null)=>{const t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,innen,w,h,0,art,typ,d);for(const[k,v]of[[g.TEXTURE_MIN_FILTER,fein],[g.TEXTURE_MAG_FILTER,fein],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v);return t},
  tuch=(w,h)=>{const t=stoff(w,h,g.LINEAR,g.RGBA16F,g.RGBA,g.HALF_FLOAT),f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);return{t,f,w,h}},frei=s=>{g.deleteTexture(s.t);g.deleteFramebuffer(s.f)},
  auf=s=>{g.bindFramebuffer(g.FRAMEBUFFER,s?s.f:null);g.viewport(0,0,s?s.w:leinwand.width,s?s.h:leinwand.height)},nimm=(i,t)=>{g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,t)},
  mit=(p,v)=>{g.useProgram(p.p);for(const n in v)if(p.u[n])g.uniform4f(p.u[n],...v[n])},flaeche=()=>{g.bindVertexArray(vf);g.drawArrays(g.TRIANGLE_STRIP,0,4)};
 /* die Hüllkurve, einmal für den Schattierer und einmal hier */
 const huelle=Float32Array.from(AUFTAKTHUELLE,z=>parseInt(z,36)/35),kurve=hab('Texture',stoff(256,1,g.LINEAR,g.R8,g.RED,g.UNSIGNED_BYTE)),kurveNeu=()=>{nimm(1,kurve);g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.texImage2D(g.TEXTURE_2D,0,g.R8,256,1,0,g.RED,g.UNSIGNED_BYTE,Uint8Array.from(huelle,v=>v*255))},laut=t=>{let s=0;for(let i=0;i<6;i++)s+=huelle[Math.round(klemm((t-i*.05)/9)*255)]||0;return s/6};
 const z=new Float32Array(128*Math.ceil(kn/128)*4),ziel=hab('Texture',stoff(128,z.length/512,g.NEAREST,g.RGBA32F,g.RGBA,g.FLOAT,z));
 const teil=(t,a,b)=>klemm((t-a)/(b-a)),weich=x=>x*x*(3-2*x),zieh=(x,a)=>{x=Math.max(x,0)*a;return 1-(1+x)*Math.exp(-x)},S=AUFTAKTSCHLAG;
 const M=AUF.mass={bilder:0,zeiten:[],D:0};let W=0,H=0,D=0,zahl=0,stufe=0,karg=false,zuvor=0,summe=0,laengst=0,menge=-1,fort=false,name=null,STUFEN=[];
 const messe=neu=>{const w=innerWidth,h=innerHeight;if(w===W&&h===H&&!neu)return;W=w;H=h;D=karg?2**(1-stufe):Math.min(devicePixelRatio||1,2);while(W*H*D*D>5.2e6)D*=.95;M.D=D;leinwand.width=Math.round(W*D);leinwand.height=Math.round(H*D);
  STUFEN.forEach(frei);STUFEN=[];let l=Math.sqrt((karg?2.6e4:2.4e5)/(W*H)),x=Math.round(W*l),y=Math.round(H*l);for(let i=0;i<(karg?3:6)&&Math.min(x,y)>4;i++,x=Math.ceil(x/2),y=Math.ceil(y/2))STUFEN.push(tuch(x,y));
  /* der Name, so groß, wie er erscheint */
  if(name)frei(name);const b=Math.min(2048,Math.round(ort().h*D*NAME[0]*1.06)),q=Math.round(b*NAME[1]/NAME[0]),wn=b/NAME[0]*.0045,n=[tuch(b,q),tuch(b,q)];g.disable(g.BLEND);auf(n[0]);mit(form,{R:[b,q,0,0],M:[...NAME,0,0]});flaeche();for(const[v,r]of[[0,[wn/b,0]],[1,[0,wn/q]]]){auf(n[1-v]);nimm(0,n[v].t);mit(weichung,{R:[b,q,...r]});flaeche()}frei(n[1]);name=n[0]};
 const setz=s=>{stufe=M.stufe=s;karg=s>0;zahl=karg?KARG*2**(1-s):VIELE;lade(zahl);messe(true)};
 leinwand.addEventListener('webglcontextlost',e=>{e.preventDefault();fort=true});
 /* Wohin die Kamera mit jedem Akt zieht: x, y, z, Schwenk, Neigung, Rollen */
 const FAHRT=[[0,2.6,5.2,0,.4636,0],[0,1.5,5.7,0,.235,0],[-.7,.10,6.1,-.12,.02,-.05],[0,0,6,0,0,0]],kamera=t=>FAHRT[0].map((v,i)=>v+(FAHRT[1][i]-v)*zieh(t-S[0],2.4)+(FAHRT[2][i]-FAHRT[1][i])*zieh(t-S[1],2.2)+(FAHRT[3][i]-FAHRT[2][i])*zieh(t-S[2],8.5));
 /* Die Bremse misst im Lauf mit, jeweils über acht Bilder oder eine halbe Sekunde, ein einzelner Aussetzer zählt nicht: über 60 ms je Bild eine Stufe kleiner, auf der kleinsten über 150 ms ist Schluss.
    Dazwischen genügen weniger Punkte. Der Takt bleibt, denn jedes Bild rechnet allein aus der Zeit. Während die Seite übernimmt, ändert sich nichts mehr. */
 const neuMessen=()=>{summe=laengst=0;menge=-1},bremse=(d,t)=>{if(document.hidden||d>4e3||t>AUFTAKTZERFALL-.2)return neuMessen();if(++menge<1)return;summe+=d;laengst=Math.max(laengst,d);if(menge<8&&(summe-laengst<400||menge<3))return;const m=(summe-laengst)/(menge-1);neuMessen();
  if(m>60){if(stufe<3)setz(stufe+1);else if(m>150)stufe=4;if(ohneChip)auftaktStufe=stufe}else if(m>21&&zahl>6e3)zahl=Math.max(6e3,Math.round(zahl*.66))};
 const mal=(t,warte)=>{if(fort)return;messe();const jetzt=performance.now();if(zuvor){const d=jetzt-zuvor;M.bilder++;M.zeiten.push(d);bremse(d,warte?0:t);if(stufe>3){M.stufe=4;return false}}zuvor=jetzt;
  const o=ort(),k=kamera(warte?0:t),gleit=weich(teil(t,S[1]+.3,S[2]+.4))*(1-zieh(t-S[2],8.5)),atem=Math.sin((warte?t:t+2)*1.55),Z=teil(t,AUFTAKTZERFALL,AUFTAKTZERFALL+.42),offen=weich(teil(t,AUFTAKTZERFALL-.02,8.62)),zeit=warte?0:t;
  if(!warte){k[0]+=1.9*gleit;k[2]-=.18*teil(t,S[0],S[1])+1.9*gleit+.16*weich(teil(t,S[2],8.4));k[3]+=.36*gleit;k[5]+=.10*gleit}
  const glasDa=warte?0:weich(teil(t,5.74,6.2)),fokus=k[2]*(1-.2*gleit),v={R:[leinwand.width,leinwand.height,D,(VIELE/zahl)**.36],C:[o.x*D,o.y*D,o.h*D,0],T:[zeit,laut(t),glasDa,Z],K:[k[0],k[1],k[2],Math.max(1,fokus)],B:[k[3],k[4],k[5],atem],P:[AUFTAKTZERFALL,1-weich(teil(t,8.74,8.93)),kn,0],M:[...NAME,1.6/name.w,1.6/name.h]};
  if(zeit>AUFTAKTZERFALL){KERN.orte(z,kn);nimm(2,ziel);g.texSubImage2D(g.TEXTURE_2D,0,0,0,128,z.length/512,g.RGBA,g.FLOAT,z)}else nimm(2,ziel);nimm(1,kurve);
  const punkte=v=>{mit(schwarm,v);g.bindVertexArray(va);g.drawArrays(g.POINTS,0,zeit<S[0]?3:zahl)};
  /* erst klein: daraus wird der Schimmer, und das Glas bricht ihn */
  if(!karg||glasDa>0){const s=STUFEN[0],f=s.w/leinwand.width;g.disable(g.BLEND);auf(s);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);punkte({...v,R:[s.w,s.h,D*f,v.R[3]],C:v.C.map(x=>x*f)});
   g.disable(g.BLEND);for(let i=1;i<STUFEN.length;i++){auf(STUFEN[i]);nimm(0,STUFEN[i-1].t);mit(klein,{R:[STUFEN[i].w,STUFEN[i].h,0,0]});flaeche()}
   g.enable(g.BLEND);g.blendColor(.72,.80,.90,1);g.blendFunc(g.CONSTANT_COLOR,g.CONSTANT_COLOR);for(let i=STUFEN.length-2;i>=0;i--){const b=STUFEN[i+1];auf(STUFEN[i]);nimm(0,b.t);mit(gross,{R:[STUFEN[i].w,STUFEN[i].h,1/b.w,1/b.h]});flaeche()}}
  /* dann das scharfe Bild */
  auf(null);nimm(0,STUFEN[0].t);if(karg){g.clearColor(0,0,0,1-offen);g.clear(g.COLOR_BUFFER_BIT)}else{g.disable(g.BLEND);mit(grund,{...v,R:[leinwand.width,leinwand.height,D,offen]});flaeche()}
  g.enable(g.BLEND);if(glasDa>0&&Z<1){g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);nimm(0,STUFEN[1].t);nimm(3,name.t);const m=6/k[2];mit(glas,{...v,C:[(o.x-k[0]*o.h*m)*D,(o.y+k[1]*o.h*m)*D,o.h*m*D,0]});flaeche()}
  g.blendFuncSeparate(g.ONE,g.ONE_MINUS_SRC_COLOR,g.ONE,g.ONE_MINUS_SRC_ALPHA);punkte(v)};
 kurveNeu();
 /* Vorher messen, was der Rechner schafft. Ein Schattierer ist erst fertig, wenn er einmal gemalt hat: Das erste Bild zählt nicht. */
 const probe=t=>{const a=performance.now();mal(t);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,new Uint8Array(4));const d=performance.now()-a;M.probe.push(d);return d},
  info=g.getExtension('WEBGL_debug_renderer_info'),ohneChip=/swiftshader|llvmpipe|softpipe|basic render|software/i.test(info?g.getParameter(info.UNMASKED_RENDERER_WEBGL):'');M.probe=[];M.ohneChip=ohneChip;
 if(!ohneChip||auftaktStufe<4){setz(ohneChip?auftaktStufe:1);probe(6.5);let d=probe(6.5);if(!ohneChip&&d<16){setz(0);probe(8.3);d=probe(6.5);if(d>90)setz(1);else if(d>30)zahl=VIELE*.45}else{while(d>60&&stufe<3){setz(stufe+1);d=probe(6.5)}if(d>150)stufe=4}if(ohneChip)auftaktStufe=stufe}else stufe=4;
 const weg=()=>{if(HABE.length){STUFEN.forEach(frei);if(name)frei(name);loese();HABE.length=0}fort=true;leinwand.remove()};if(fort||stufe>3){weg();AUF.mass=null;return null}
 zuvor=0;mal(0);zuvor=M.bilder=0;neuMessen();M.zeiten=[];
 return{mal,weg,/* die Lautstärke der Aufnahme, die wirklich läuft */klang(b){const n=Math.round(b.sampleRate*9/256),d=b.getChannelData(0),w=Array.from({length:256},(_,i)=>{let s=0;for(let k=i*n;k<(i+1)*n;k+=2)s+=(d[k]||0)**2;return Math.sqrt(s)}),m=[...w].sort((a,b)=>a-b)[248]||1;huelle.set(w.map(v=>klemm(v/m)));if(!fort)kurveNeu()}}}
