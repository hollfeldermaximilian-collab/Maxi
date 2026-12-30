"""Text in Lautschrift über espeak-ng (nur für die Trainingsdaten, wird nicht ausgeliefert)"""
import ctypes, functools, os, espeakng_loader
_l = ctypes.CDLL(espeakng_loader.get_library_path())
_l.espeak_Initialize.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_char_p, ctypes.c_int]
_l.espeak_TextToPhonemes.argtypes = [ctypes.POINTER(ctypes.c_char_p), ctypes.c_int, ctypes.c_int]
_l.espeak_TextToPhonemes.restype = ctypes.c_char_p
_l.espeak_SetVoiceByName.argtypes = [ctypes.c_char_p]
_p = espeakng_loader.get_data_path()
assert _l.espeak_Initialize(1, 0, (os.path.dirname(_p) if os.path.basename(_p) == 'espeak-ng-data' else _p).encode(), 0) > 0


@functools.lru_cache(200000)
def ipa(text, sprache='de'):
    assert _l.espeak_SetVoiceByName(sprache.encode()) == 0
    aus, b = [], ctypes.c_char_p(text.encode())
    while b.value:
        aus.append((_l.espeak_TextToPhonemes(ctypes.byref(b), 1, 2) or b'').decode())
    # espeak spricht „hey“ wie „hai“; üblich ist „hej“. Beides kommt vor, deshalb entscheidet der Aufrufer.
    return ', '.join(aus)
