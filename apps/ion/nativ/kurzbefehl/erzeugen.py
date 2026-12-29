#!/usr/bin/env python3
"""Erzeugt den Kurzbefehl „Ion“ für das iPhone: anrufen, FaceTime, Nachricht senden. python3 -I erzeugen.py Ziel.shortcut

Einer App allein erlaubt iOS das nicht. Der Kurzbefehl bekommt von Ion einen Auftrag als JSON, {"art", "nummer", "text"}, und tut genau diesen einen:
  probe      antwortet „bereit“; daran erkennt Ion, dass der Kurzbefehl da ist
  anrufen    ruft die Nummer an
  facetime   FaceTime mit Bild an Nummer oder Adresse
  nachricht  schickt den Text über Nachrichten und antwortet „gesendet“
Alles andere endet ohne Wirkung. iPhones nehmen nur unterschriebene Dateien an, das erledigt „shortcuts sign“ auf dem Mac (skripte/bauen.sh kurzbefehl)."""
import pathlib, plistlib, sys, uuid

RAUM = uuid.UUID('7d1f3a52-5a0e-4c57-9d39-2f4c0a1b6e10')          # feste Kennungen: gleiche Quelle, gleiche Datei
kennung = lambda name: str(uuid.uuid5(RAUM, name)).upper()
tun = lambda art, **werte: {'WFWorkflowActionIdentifier': art, 'WFWorkflowActionParameters': werte}
aus = lambda name: {'Type': 'ActionOutput', 'OutputName': name, 'OutputUUID': kennung(name)}
wert = lambda name: {'Value': aus(name), 'WFSerializationType': 'WFTextTokenAttachment'}
satz = lambda text: {'Value': {'string': text, 'attachmentsByRange': {}}, 'WFSerializationType': 'WFTextTokenString'}
eingesetzt = lambda name: {'Value': {'string': '\ufffc', 'attachmentsByRange': {'{0, 1}': aus(name)}}, 'WFSerializationType': 'WFTextTokenString'}
feld = lambda name, schluessel: tun('is.workflow.actions.getvalueforkey', UUID=kennung(name), CustomOutputName=name, WFInput=wert('Auftrag'), WFDictionaryKey=schluessel, WFGetDictionaryValueType='Value')


def wenn(art, *schritte):
    g = kennung('wenn ' + art)
    return [tun('is.workflow.actions.conditional', GroupingIdentifier=g, WFControlFlowMode=0, WFCondition=4, WFConditionalActionString=art, WFInput={'Type': 'Variable', 'Variable': wert('Art')}),
            *schritte, tun('is.workflow.actions.conditional', GroupingIdentifier=g, WFControlFlowMode=2, UUID=kennung('ende ' + art))]


antworte = lambda text: tun('is.workflow.actions.output', WFOutput=satz(text))
ABLAUF = [
    tun('is.workflow.actions.detect.dictionary', UUID=kennung('Auftrag'), CustomOutputName='Auftrag', WFInput={'Value': {'Type': 'ExtensionInput'}, 'WFSerializationType': 'WFTextTokenAttachment'}),
    feld('Art', 'art'),
    *wenn('probe', antworte('bereit')),
    feld('Nummer', 'nummer'),
    *wenn('anrufen', tun('is.workflow.actions.detect.phonenumber', UUID=kennung('Telefonnummer'), CustomOutputName='Telefonnummer', WFInput=wert('Nummer')), tun('com.apple.mobilephone.call', WFCallContact=wert('Telefonnummer'))),
    *wenn('facetime', tun('com.apple.facetime.facetime', WFFaceTimeType='Video', WFFaceTimeContact=wert('Nummer'))),
    *wenn('nachricht', feld('Text', 'text'), tun('is.workflow.actions.sendmessage', WFSendMessageActionRecipients=wert('Nummer'), WFSendMessageContent=eingesetzt('Text'), ShowWhenRun=False), antworte('gesendet')),
]
KURZBEFEHL = {
    'WFWorkflowName': 'Ion', 'WFWorkflowClientVersion': '2607.0.5', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowIcon': {'WFWorkflowIconStartColor': 463140863, 'WFWorkflowIconGlyphNumber': 59511}, 'WFWorkflowTypes': [], 'WFWorkflowOutputContentItemClasses': ['WFStringContentItem'],
    'WFWorkflowInputContentItemClasses': ['WFStringContentItem'], 'WFWorkflowHasShortcutInputVariables': True, 'WFWorkflowHasOutputFallback': False, 'WFWorkflowImportQuestions': [], 'WFQuickActionSurfaces': [],
    'WFWorkflowActions': ABLAUF,
}

if __name__ == '__main__':
    if len(sys.argv) != 2: raise SystemExit(__doc__)
    z = pathlib.Path(sys.argv[1]); z.parent.mkdir(parents=True, exist_ok=True); z.write_bytes(plistlib.dumps(KURZBEFEHL, fmt=plistlib.FMT_BINARY)); print(f'{len(ABLAUF)} Schritte, {z.name}')
