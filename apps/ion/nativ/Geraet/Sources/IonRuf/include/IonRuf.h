/* „Hey Ion“ sparsam erkennen. Die Rechnung selbst liegt in quelle/rufwort/ruf.c und gilt für Browser und Apps gemeinsam.
   Fehlt sie, meldet ion_ruf_da() 0, und das Rufwort findet die Spracherkennung des Geräts. */
#ifndef ION_RUF_BRUECKE_H
#define ION_RUF_BRUECKE_H
#include <stdint.h>
int32_t ion_ruf_da(void);
/* Ab diesem Wert ist ein Ruf sicher; darunter wird er am erkannten Text gegengeprüft. */
float ion_ruf_sicher(void);
int32_t ruf_platz(void);
int32_t ruf_laden(void *_Nonnull platz, const uint8_t *_Nonnull gewichte, int32_t laenge);
void ruf_leeren(void *_Nonnull platz);
int32_t ruf_ton(void *_Nonnull platz, const float *_Nonnull ton, int32_t anzahl);
float ruf_wert(const void *_Nonnull platz);
#endif
