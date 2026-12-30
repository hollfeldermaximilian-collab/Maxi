# Gemeinsames der Skripte in diesem Ordner. Sie laufen in der Git-Bash auf Windows und unter Linux.
set -euo pipefail
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 PYTHONDONTWRITEBYTECODE=1 PYTHONUTF8=1
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
py=python3; "$py" -I -c '' 2>/dev/null || py=python
halt() { echo "FEHLT: $1" >&2; exit 1; }
summe() { sha256sum -- "$1" | cut -d' ' -f1; }
# Zeile, die in den Anmerkungen des Laufs auf GitHub steht. Woanders schweigt sie.
ansage() { if [[ ${GITHUB_ACTIONS:-} == true ]]; then local t=${2//'%'/%25}; echo "::notice title=$1::${t//$'\n'/%0A}"; fi; }
