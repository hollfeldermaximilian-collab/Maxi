# Gemeinsame Hilfen für Backup-/Restore-Skripte (wird per `source` eingebunden).
# Liefert PG_URL (libpq-Form) bzw. SQLITE_PATH aus DATABASE_URL oder PG*-Variablen.
mi_resolve_db() {
  local url="${DATABASE_URL:-}"
  SQLITE_PATH=""
  PG_URL=""
  if [ -n "$url" ]; then
    case "$url" in
      sqlite:///*) SQLITE_PATH="${url#sqlite:///}"; return 0 ;;
      postgresql+psycopg://*) PG_URL="postgresql://${url#postgresql+psycopg://}" ;;
      postgresql+psycopg2://*) PG_URL="postgresql://${url#postgresql+psycopg2://}" ;;
      postgres://*|postgresql://*) PG_URL="$url" ;;
      *) echo "Nicht unterstützte DATABASE_URL" >&2; return 2 ;;
    esac
    return 0
  fi
  if [ -n "${PGHOST:-}" ]; then
    PG_URL=""  # libpq nutzt PGHOST/PGUSER/PGPASSWORD/PGDATABASE direkt
    return 0
  fi
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
  SQLITE_PATH="${DATA_DIR:-$here/data}/mi.db"
}

mi_json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr -d '\n'; }

# Fügt ein JSON-Objekt (Fragment) in eine JSON-Datei ein (atomar). Nutzt jq, sonst python3.
mi_json_merge() {
  local file="$1" frag="$2" tmp
  tmp="$file.tmp.$$"
  [ -f "$file" ] || echo '{}' > "$file"
  if command -v jq >/dev/null 2>&1; then
    jq -c --argjson add "$frag" '. + $add' "$file" > "$tmp" || { rm -f "$tmp"; return 1; }
  else
    "${PYTHON:-python3}" -c 'import json,sys; d=json.load(open(sys.argv[1])); d.update(json.loads(sys.argv[2])); print(json.dumps(d))' "$file" "$frag" > "$tmp" \
      || { rm -f "$tmp"; return 1; }
  fi
  mv "$tmp" "$file"
}
