#if __has_include("../../../../quelle/rufwort/ruf.c")
#pragma clang fp reassociate(on) contract(fast)
#include "../../../../quelle/rufwort/ruf.c"
int32_t ion_ruf_da(void) { return 1; }
#else
#include "IonRuf.h"
int32_t ion_ruf_da(void) { return 0; }
int32_t ruf_platz(void) { return 16; }
int32_t ruf_laden(void *p, const uint8_t *g, int32_t n) { return 0; }
void ruf_leeren(void *p) {}
int32_t ruf_ton(void *p, const float *t, int32_t n) { return 0; }
void ruf_zweite_stufe(void *p, int32_t an) {}
#endif
