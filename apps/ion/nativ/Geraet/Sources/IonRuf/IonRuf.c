#if __has_include("../../../../quelle/rufwort/ruf.c")
#pragma clang fp reassociate(on) contract(fast)
#include "../../../../quelle/rufwort/ruf.c"
int32_t ion_ruf_da(void) { return 1; }
#ifdef RUF_SICHER
float ion_ruf_sicher(void) { return RUF_SICHER; }
#else
float ion_ruf_sicher(void) { return 0.98f; }
#endif
#else
#include "IonRuf.h"
int32_t ion_ruf_da(void) { return 0; }
float ion_ruf_sicher(void) { return 1; }
int32_t ruf_platz(void) { return 16; }
int32_t ruf_laden(void *p, const uint8_t *g, int32_t n) { return 0; }
void ruf_leeren(void *p) {}
int32_t ruf_ton(void *p, const float *t, int32_t n) { return 0; }
float ruf_wert(const void *p) { return 0; }
#endif
