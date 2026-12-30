/* Rechenkern für „Hey Leo“. Ablauf je 80 ms: Ton -> 8 Mel-Zeilen -> Merkmalsnetz (Google, Apache-2.0) -> 480 Zahlen -> eigener Kopf -> Wert.
   Das Netz rechnet fortlaufend: jede Faltung merkt sich nur die letzten zwei Zeilen, nichts wird doppelt gerechnet. */
#include "ruf.h"

typedef float v4 __attribute__((vector_size(16), aligned(4)));
#define BAENDER 32
#define FFT 512
#define LAGEN 20
#define MITTE 14        /* nach dieser Faltung werden 2 Zeilen zu 2 Bändern zu 96 Zahlen mitgenommen */
#define ZAHL (96 + 384)
#define KOPF 96         /* Breite des eigenen Kopfs */
#define VOR 12          /* Takte, die bei Stille aufgehoben werden (1 s) */
#define STILLE 25       /* so viele stille Takte, dann ruht die Rechnung */
#define SPERRE 12       /* Takte Ruhe nach einem Ruf */
#define ABWARTEN 4      /* so viele Takte darf ein unsicherer Ruf noch sicher werden */

/* Faltungen der Reihe nach: Eingang, Ausgang, Art (0 = 3x3, 1 = über die Bänder, 2 = über die Zeit), Bänder, danach zusammenfassen (Zeit, Bänder) */
static const struct { int16_t ein, aus, art, f, pz, pf; } L[LAGEN] = {
  {1, 24, 0, 32, 1, 1}, {24, 24, 1, 32, 1, 1}, {24, 24, 2, 32, 2, 2},
  {24, 48, 1, 16, 1, 1}, {48, 48, 2, 16, 1, 1}, {48, 48, 1, 16, 1, 1}, {48, 48, 2, 16, 1, 2},
  {48, 72, 1, 8, 1, 1}, {72, 72, 2, 8, 1, 1}, {72, 72, 1, 8, 1, 1}, {72, 72, 2, 8, 2, 2},
  {72, 96, 1, 4, 1, 1}, {96, 96, 2, 4, 1, 1}, {96, 96, 1, 4, 1, 1}, {96, 96, 2, 4, 1, 2},
  {96, 96, 1, 2, 1, 1}, {96, 96, 2, 2, 1, 1}, {96, 96, 1, 2, 1, 1}, {96, 96, 2, 2, 2, 2},
  {96, 96, 2, 1, 1, 1}};

#define GEWICHTE 328128
#define KOPFZAHL (2 * ZAHL + (ZAHL + 1) * KOPF + 3 * (3 * KOPF + 1) * KOPF + 2 * KOPF + 1)

typedef struct {
  float w[GEWICHTE + LAGEN * 32];             /* Merkmalsnetz, umgeordnet: je 8 Ausgänge beieinander */
  float k[KOPFZAHL];                          /* Kopf: mu, 1/sd, e, eb, w0, b0, w1, b1, w2, b2, o, ob */
  float *lw[LAGEN], *lb[LAGEN];
  float alt[LAGEN][2 * 32 * 24 + 8];          /* letzte zwei Zeilen vor jeder Faltung über die Zeit */
  float x[(8 + 2) * 34 * 24 + 16], y[8 * 32 * 24 + 16];
  float mel[8 * BAENDER], ton[FFT + RUF_TAKT], fenster[400], cosi[FFT / 2 + 1], sinu[FFT / 2 + 1];
  int16_t von[BAENDER], bis[BAENDER]; float dreieck[BAENDER][64];
  float h0[3 * KOPF], h1[5 * KOPF], h2[9 * KOPF], h3[2 * KOPF];
  float merkmal[ZAHL], schwelle, vielleicht, unsicher, pegel, roh, wert, best, boden, vor[VOR][RUF_TAKT];
  int32_t voll, bereit, still, gemerkt, erster, sperre, warten;
} Ruf;

int32_t ruf_platz(void) { return (int32_t)sizeof(Ruf); }

/* eigene Mathematik, damit nichts hinzugebunden werden muss */
static double m_sin(double x) { double q = x * x, s = x, t = x; for (int i = 1; i < 14; i++) { t *= -q / ((2 * i) * (2 * i + 1)); s += t; } return s; }
static double m_exp(double x) { int n = 0; while (x > .5) { x /= 2; n++; } while (x < -.5) { x /= 2; n++; } double s = 1, t = 1; for (int i = 1; i < 16; i++) { t *= x / i; s += t; } while (n--) s *= s; return s; }
static double m_log(double x) { union { double d; uint64_t u; } v; v.d = x; int e = (int)((v.u >> 52) & 2047) - 1023; v.u = (v.u & 0xFFFFFFFFFFFFFull) | (1023ull << 52); double m = v.d; if (m > 1.41421356237) { m /= 2; e++; } double z = (m - 1) / (m + 1), q = z * z, s = 0, t = z; for (int i = 1; i < 24; i += 2) { s += t / i; t *= q; } return 2 * s + e * 0.693147180559945309; }
static float halb(uint16_t h) { union { float f; uint32_t u; } v; uint32_t s = (uint32_t)(h & 0x8000) << 16, e = (h >> 10) & 31, m = h & 1023; if (!e) { v.f = (float)m * 5.9604644775390625e-8f; v.u |= s; return v.f; } v.u = s | (e == 31 ? 0x7F800000u : (e + 112) << 23) | (m << 13); return v.f; }
#define PI 3.14159265358979323846

static uint32_t summe(const uint8_t *p, int32_t n) { uint32_t h = 2166136261u; for (int32_t i = 0; i < n; i++) h = (h ^ p[i]) * 16777619u; return h; }

int32_t ruf_laden(void *platz, const uint8_t *g, int32_t laenge) {
  Ruf *r = platz; const int32_t soll = 24 + 2 * (GEWICHTE + KOPFZAHL); uint32_t kopf[6];
  r->bereit = 0; if (laenge != soll) return 0;
  for (int i = 0; i < 24; i++) ((uint8_t *)kopf)[i] = g[i];
  if (kopf[0] != 0x524E4F49u || kopf[1] != 3 || kopf[2] != (uint32_t)laenge || kopf[3] != summe(g + 24, laenge - 24)) return 0;
  union { uint32_t u; float f; } s = {kopf[4]}, v = {kopf[5]}; r->schwelle = s.f; r->vielleicht = v.f; r->unsicher = 2;
  const uint8_t *p = g + 24; float *w = r->w;
  for (int l = 0; l < LAGEN; l++) {           /* Datei: [aus][ein][zeit][band] und Versatz; hier: Blöcke zu 8 Ausgängen */
    int k = L[l].art ? 3 : 9, ein = L[l].ein, aus = L[l].aus; r->lw[l] = w;
    for (int b = 0; b < aus; b += 8) for (int j = 0; j < k; j++) for (int e = 0; e < ein; e++) for (int o = 0; o < 8; o++) { int32_t i = ((b + o) * ein + e) * k + j; *w++ = halb((uint16_t)(p[2 * i] | p[2 * i + 1] << 8)); }
    p += 2 * k * ein * aus; r->lb[l] = w;
    if (l < LAGEN - 1) { for (int o = 0; o < aus; o++, p += 2) *w++ = halb((uint16_t)(p[0] | p[1] << 8)); } else for (int o = 0; o < aus; o++) *w++ = 0;
  }
  for (int i = 0; i < KOPFZAHL; i++, p += 2) r->k[i] = halb((uint16_t)(p[0] | p[1] << 8));
  for (int i = ZAHL; i < 2 * ZAHL; i++) r->k[i] = 1 / r->k[i];
  for (int i = 0; i < 400; i++) r->fenster[i] = (float)(.5 - .5 * m_sin(PI / 2 - 2 * PI * (i > 200 ? 400 - i : i) / 400));
  for (int i = 0; i <= FFT / 2; i++) { double a = 2 * PI * i / FFT; r->cosi[i] = (float)(i <= FFT / 4 ? m_sin(PI / 2 - a) : -m_sin(a - PI / 2)); r->sinu[i] = (float)m_sin(i <= FFT / 4 ? a : PI - a); }
  double e[BAENDER + 2], l27 = m_log(6.4) / 27, a = 60 * 3. / 200, z = 15 + m_log(3.8) / l27;
  for (int i = 0; i < BAENDER + 2; i++) { double m = a + (z - a) * i / (BAENDER + 1); e[i] = m < 15 ? m * 200 / 3 : 1000 * m_exp(l27 * (m - 15)); }
  for (int b = 0; b < BAENDER; b++) {
    int v = (int)(e[b] / 31.25) + 1, n = 0; r->von[b] = (int16_t)v;
    for (int i = v; i * 31.25 < e[b + 2] && n < 64; i++, n++) { double f = i * 31.25, u = (f - e[b]) / (e[b + 1] - e[b]), d = (e[b + 2] - f) / (e[b + 2] - e[b + 1]); r->dreieck[b][n] = (float)((u < d ? u : d) * 2 / (e[b + 2] - e[b])); }
    r->bis[b] = (int16_t)(v + n);
  }
  r->bereit = 1; ruf_leeren(r); return 1;
}

/* Spektrum eines Fensters: 256 komplexe Punkte statt 512 reeller */
static void spektrum(const Ruf *r, const float *t, float *p) {
  float re[256], im[256];
  for (int i = 0; i < 256; i++) { re[i] = im[i] = 0; }
  for (int i = 0; i < 400; i++) { int j = i + 56, q = j >> 1, b = 0; for (int k = 0; k < 8; k++) b |= ((q >> k) & 1) << (7 - k); if (j & 1) im[b] = t[j] * r->fenster[i]; else re[b] = t[j] * r->fenster[i]; }
  for (int n = 2; n <= 256; n <<= 1) { int h = n >> 1, s = FFT / n; for (int k = 0; k < h; k++) { float c = r->cosi[k * s], d = -r->sinu[k * s]; for (int a = k; a < 256; a += n) { int b = a + h; float x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } } }
  for (int k = 0; k < 128; k++) {             /* mehr als 4 kHz braucht niemand */
    int m = (256 - k) & 255; float a = .5f * (re[k] + re[m]), b = .5f * (im[k] - im[m]), c = .5f * (im[k] + im[m]), d = -.5f * (re[k] - re[m]), u = r->cosi[k], v = -r->sinu[k], x = a + c * u - d * v, y = b + c * v + d * u; p[k] = x * x + y * y;
  }
}

/* eine Zeile: für jedes Band je 8 Ausgänge aus 3 (oder 9) Nachbarn mal ein Eingängen */
static void falten(const float *w, const float *b, const float *const *zeile, int nz, int ein, int aus, int f, float *y, int letzte) {
  const v4 a2 = {.2f, .2f, .2f, .2f}, un = {-.4f, -.4f, -.4f, -.4f};
  for (int q = 0; q < aus; q += 8, w += 8 * nz * ein) for (int i = 0; i < f; i++) {
    v4 s = *(const v4 *)(b + q), t = *(const v4 *)(b + q + 4); const v4 *g = (const v4 *)w;
    for (int z = 0; z < nz; z++) { const float *x = zeile[z] + i * ein; for (int e = 0; e < ein; e++, g += 2) { v4 c = {x[e], x[e], x[e], x[e]}; s += c * g[0]; t += c * g[1]; } }
    if (!letzte) { v4 u = s * a2, v = t * a2; s = (v4)(((s > 0) & (__typeof__(s > 0))s) | (~(s > 0) & (__typeof__(s > 0))u)); t = (v4)(((t > 0) & (__typeof__(t > 0))t) | (~(t > 0) & (__typeof__(t > 0))v)); s = (v4)(((s > un) & (__typeof__(s > un))s) | (~(s > un) & (__typeof__(s > un))un)); t = (v4)(((t > un) & (__typeof__(t > un))t) | (~(t > un) & (__typeof__(t > un))un)); }
    *(v4 *)(y + i * aus + q) = s; *(v4 *)(y + i * aus + q + 4) = t;
  }
}

static void merkmal(Ruf *r) {                  /* 8 neue Mel-Zeilen hinein, ein Merkmal heraus */
  int n = 8; float *x = r->x, *y = r->y; const float *zl[9];
  for (int t = 0; t < 8; t++) for (int f = 0; f < 32; f++) y[t * 32 + f] = r->mel[t * 32 + f];
  for (int l = 0; l < LAGEN; l++) {
    int ein = L[l].ein, aus = L[l].aus, f = L[l].f, art = L[l].art, rand = art != 2, br = (f + 2 * rand) * ein, zeit = art != 1;
    /* x: zwei alte Zeilen, dann die neuen, bei Bedarf mit einem leeren Band links und rechts */
    if (zeit) for (int i = 0; i < 2 * br; i++) x[i] = r->alt[l][i];
    float *neu = x + (zeit ? 2 * br : 0);
    for (int t = 0; t < n; t++) { float *z = neu + t * br; if (rand) for (int e = 0; e < ein; e++) z[e] = z[(f + 1) * ein + e] = 0; for (int i = 0; i < f * ein; i++) z[i + rand * ein] = y[t * f * ein + i]; }
    if (zeit) for (int i = 0; i < 2 * br; i++) r->alt[l][i] = x[n * br + i];
    for (int t = 0; t < n; t++) {
      const float *z = x + t * br; int nz = 3;
      if (art == 0) { nz = 9; for (int a = 0; a < 3; a++) for (int b = 0; b < 3; b++) zl[3 * a + b] = z + a * br + b * ein; }
      else if (art == 1) for (int b = 0; b < 3; b++) zl[b] = z + b * ein;
      else for (int a = 0; a < 3; a++) zl[a] = z + a * br;
      falten(r->lw[l], r->lb[l], zl, nz, ein, aus, f, y + t * f * aus, l == LAGEN - 1);
    }
    int pz = L[l].pz, pf = L[l].pf;
    if (pz * pf > 1) { int m = n / pz, g = f / pf; for (int t = 0; t < m; t++) for (int i = 0; i < g; i++) for (int c = 0; c < aus; c++) { float h = -1e30f; for (int a = 0; a < pz; a++) for (int b = 0; b < pf; b++) { float v = y[((t * pz + a) * f + i * pf + b) * aus + c]; if (v > h) h = v; } y[(t * g + i) * aus + c] = h; } n = m; }
    if (l == MITTE) for (int i = 0; i < ZAHL - 96; i++) r->merkmal[96 + i] = y[i];
  }
  for (int i = 0; i < 96; i++) r->merkmal[i] = y[i];
}

static void schicht(const float *w, const float *b, const float *const *x, int nx, int ein, float *y) {      /* Gewichte [ein][KOPF] */
  for (int o = 0; o < KOPF; o++) y[o] = b[o];
  for (int z = 0; z < nx; z++) for (int e = 0; e < ein; e++, w += KOPF) { float c = x[z][e]; if (c != 0) for (int o = 0; o < KOPF; o++) y[o] += c * w[o]; }
  for (int o = 0; o < KOPF; o++) if (y[o] < 0) y[o] = 0;
}
static float *nach(float *h, int n) { for (int i = 0; i < (n - 1) * KOPF; i++) h[i] = h[i + KOPF]; return h + (n - 1) * KOPF; }

static void kopf(Ruf *r) {
  const float *k = r->k; float x[ZAHL]; const float *z[3] = {x, 0, 0};
  for (int i = 0; i < ZAHL; i++) x[i] = (r->merkmal[i] - k[i]) * k[ZAHL + i];
  k += 2 * ZAHL; schicht(k, k + ZAHL * KOPF, z, 1, ZAHL, nach(r->h0, 3)); k += (ZAHL + 1) * KOPF;
  float *h[4] = {r->h0, r->h1, r->h2, r->h3}; const int d[3] = {1, 2, 4}, n[4] = {3, 5, 9, 2};
  for (int i = 0; i < 3; i++) { const float *q[3] = {h[i], h[i] + d[i] * KOPF, h[i] + 2 * d[i] * KOPF}; float *y = nach(h[i + 1], n[i + 1]); schicht(k, k + 3 * KOPF * KOPF, q, 3, KOPF, y); for (int o = 0; o < KOPF; o++) y[o] += q[2][o]; k += (3 * KOPF + 1) * KOPF; }
  float s = k[2 * KOPF]; for (int i = 0; i < 2 * KOPF; i++) s += r->h3[i] * k[i]; r->roh = s;
}

static void takt(Ruf *r) { merkmal(r); kopf(r); }

void ruf_leeren(void *platz) {
  Ruf *r = platz; if (!r->bereit) return;
  for (int l = 0; l < LAGEN; l++) for (int i = 0; i < 2 * 32 * 24 + 8; i++) r->alt[l][i] = 0;
  for (int i = 0; i < 9 * KOPF; i++) { r->h2[i] = 0; if (i < 5 * KOPF) r->h1[i] = 0; if (i < 3 * KOPF) r->h0[i] = 0; if (i < 2 * KOPF) r->h3[i] = 0; }
  for (int i = 0; i < FFT + RUF_TAKT; i++) r->ton[i] = 0;
  for (int i = 0; i < 8 * BAENDER; i++) r->mel[i] = 2;      /* Stille */
  for (int i = 0; i < 26; i++) takt(r);                      /* eingeschwungen, als wäre es schon lange still */
  r->voll = FFT - 160; r->pegel = 0; r->wert = 0; r->boden = 1e-3f; r->still = STILLE; r->gemerkt = r->erster = r->sperre = r->warten = 0;
}

/* 1280 Werte in der Skala von 16 Bit stehen hinten in r->ton */
static void rechne(Ruf *r) {
  float p[128];
  for (int t = 0; t < 8; t++) { spektrum(r, r->ton + t * 160, p); for (int b = 0; b < BAENDER; b++) { float s = 0; for (int i = r->von[b]; i < r->bis[b]; i++) s += p[i] * r->dreieck[b][i - r->von[b]]; r->mel[t * BAENDER + b] = (float)(m_log(s > 1 ? s : 1) * .43429448190325182765) + 2; } }
  for (int i = 0; i < FFT - 160; i++) r->ton[i] = r->ton[i + RUF_TAKT];
  takt(r); r->wert = (float)(1 / (1 + m_exp(-r->roh)));
}

static int32_t weiter(Ruf *r) {
  float *neu = r->ton + FFT - 160, q = 0, s; int32_t ja = 0; for (int i = 0; i < RUF_TAKT; i++) q += neu[i] * neu[i];
  q = q / RUF_TAKT / (32768.f * 32768.f); s = r->pegel = q > 1e-12f ? (float)m_exp(m_log(q) / 2) : 0;
  r->boden += (s < r->boden ? .2f : .004f) * ((s > 2e-5f ? s : 2e-5f) - r->boden);
  r->still = s > 3e-4f && s > r->boden * 1.25f ? 0 : r->still + 1;
  if (r->still > STILLE) {                    /* lange still: nur merken */
    float *z = r->vor[(r->erster + r->gemerkt) % VOR]; for (int i = 0; i < RUF_TAKT; i++) z[i] = neu[i];
    if (r->gemerkt < VOR) r->gemerkt++; else r->erster = (r->erster + 1) % VOR;
    if (r->sperre) r->sperre--;
    r->wert = 0; return 0;
  }
  if (r->gemerkt) {                           /* wieder Ton: erst das Gemerkte, dann das Neue */
    float halt[RUF_TAKT]; for (int i = 0; i < RUF_TAKT; i++) halt[i] = neu[i];
    for (; r->gemerkt; r->gemerkt--, r->erster = (r->erster + 1) % VOR) { for (int i = 0; i < RUF_TAKT; i++) neu[i] = r->vor[r->erster][i]; rechne(r); }
    for (int i = 0; i < RUF_TAKT; i++) neu[i] = halt[i];
  }
  rechne(r);
  if (r->sperre) r->sperre--;
  else if (r->wert > r->schwelle) { ja = 1; r->sperre = SPERRE; r->warten = 0; }
  else if (r->warten) { if (r->wert > r->best) r->best = r->wert; if (!--r->warten) { ja = 2; r->wert = r->best; r->sperre = SPERRE; } }
  else if (r->wert > r->unsicher) { r->warten = ABWARTEN; r->best = r->wert; }
  return ja;
}

int32_t ruf_ton(void *platz, const float *ton, int32_t n) {
  Ruf *r = platz; int32_t ja = 0; if (!r->bereit) return 0; float wert = 0;
  while (n > 0) {
    int32_t k = FFT - 160 + RUF_TAKT - r->voll; if (k > n) k = n;
    for (int32_t i = 0; i < k; i++) r->ton[r->voll + i] = ton[i] * 32768.f;
    r->voll += k; ton += k; n -= k; if (r->voll < FFT - 160 + RUF_TAKT) break;
    r->voll = FFT - 160; int32_t j = weiter(r); if (j) { ja = j; wert = r->wert; }
  }
  if (ja) r->wert = wert;
  return ja;
}
float ruf_wert(const void *platz) { return ((const Ruf *)platz)->wert; }
float ruf_schwelle(const void *platz) { return ((const Ruf *)platz)->schwelle; }
void ruf_schwelle_setzen(void *platz, float s) { ((Ruf *)platz)->schwelle = s; }
void ruf_zweite_stufe(void *platz, int32_t an) { Ruf *r = platz; r->unsicher = an ? r->vielleicht : 2; }
float ruf_pegel(const void *platz) { return ((const Ruf *)platz)->pegel; }
/* nur für die Prüfung gegen die Vorlage */
const float *ruf_innen(const void *platz, int32_t was) { const Ruf *r = platz; return was == 0 ? r->mel : was == 1 ? r->merkmal : &r->roh; }
