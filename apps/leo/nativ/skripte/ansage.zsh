# Zeile, die in den Anmerkungen des Laufs auf GitHub steht: ansage Titel Text. Woanders schweigt sie.
ansage() { if [[ ${GITHUB_ACTIONS:-} == true ]]; then print -r -- "::notice title=$1::${${2//\%/%25}//$'\n'/%0A}"; fi }
