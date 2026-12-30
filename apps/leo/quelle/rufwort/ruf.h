/* „Hey Ion“ auf dem Gerät erkennen. Eine Rechnung für alles: im Browser als WebAssembly, in den Apps direkt eingebunden.
   Braucht keine Bibliothek, kein Netz und legt nichts ab. */
#ifndef ION_RUF_H
#define ION_RUF_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
#define RUF_RATE 16000   /* Hertz, ein Kanal */
#define RUF_TAKT 1280    /* so viele Abtastwerte je Rechenschritt (80 ms) */

/* Speicherbedarf in Byte; der Aufrufer stellt ihn auf 16 Byte ausgerichtet bereit. */
int32_t ruf_platz(void);
/* Gewichte aus ruf.bin übernehmen. 1 = in Ordnung, 0 = falsche oder beschädigte Datei. */
int32_t ruf_laden(void *platz, const uint8_t *gewichte, int32_t laenge);
/* Alles Gehörte vergessen (nach einem Ruf, beim Stummschalten). */
void ruf_leeren(void *platz);
/* Ton hineingeben, beliebig viele Werte, Skala -1…1. Liefert 1, wenn darin „Hey Ion“ fertig gesprochen wurde, sonst 0 (2 siehe unten).
   Ist es länger als zwei Sekunden still, wird nicht gerechnet, nur gemerkt; danach geht es lückenlos weiter. */
int32_t ruf_ton(void *platz, const float *ton, int32_t anzahl);
/* Wie sicher war es zuletzt, 0…1? Nach einem Ruf der Wert dieses Rufs. */
float ruf_wert(const void *platz);
/* Ab diesem Wert ist es ein Ruf. Steht in ruf.bin; setzen nur zum Probieren. */
float ruf_schwelle(const void *platz);
void ruf_schwelle_setzen(void *platz, float schwelle);
/* Zweite Stufe: Prüft die Spracherkennung nach, ob wirklich „Hey Ion“ gesagt wurde, darf dieser Kern auch undeutliche Rufe vorschlagen.
   Dann liefert ruf_ton 2, frühestens 0,3 s nach dem Wort, wenn der Wert nur die zweite, niedrigere Schwelle aus ruf.bin erreicht hat. Vorgabe: aus. */
void ruf_zweite_stufe(void *platz, int32_t an);
/* Lautstärke der letzten 80 ms, 0…1, für die Anzeige. */
float ruf_pegel(const void *platz);
#ifdef __cplusplus
}
#endif
#endif
