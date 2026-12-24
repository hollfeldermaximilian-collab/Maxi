"""Datenbank: eigenes Schema "strivon" in der vorhandenen PostgreSQL (wird von den verschlüsselten Sicherungen
der Finanzseite mit erfasst). Der Dienst meldet sich als eigene Rolle "strivon" an, die nur dieses Schema besitzt
(angelegt von strivon-db-init, siehe infra/strivon/strivon-db-init.sh)."""
from __future__ import annotations

import contextlib
import threading

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import settings

SCHEMA = "strivon"

MIGRATIONS: list[str] = [
    # 1 – Grundstock
    """
    CREATE TABLE IF NOT EXISTS users (
      id text PRIMARY KEY,
      email text UNIQUE,
      email_verified boolean NOT NULL DEFAULT false,
      name text,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_login_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS identities (
      provider text NOT NULL,
      subject text NOT NULL,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email text,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (provider, subject)
    );
    CREATE INDEX IF NOT EXISTS identities_user ON identities(user_id);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash bytea PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_seen_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL,
      agent text
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS login_flows (
      state_hash bytea PRIMARY KEY,
      provider text NOT NULL,
      verifier text NOT NULL,
      nonce text NOT NULL,
      host text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS email_codes (
      email text PRIMARY KEY,
      code_hash bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      attempts int NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS rate_events (
      bucket text NOT NULL,
      at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS rate_events_bucket ON rate_events(bucket, at);
    CREATE SEQUENCE IF NOT EXISTS doc_seq;
    CREATE TABLE IF NOT EXISTS docs (
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      coll text NOT NULL,
      doc_id text NOT NULL,
      seq bigint NOT NULL,
      updated_at text NOT NULL,
      deleted boolean NOT NULL DEFAULT false,
      body bytea,
      size int NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, coll, doc_id)
    );
    CREATE INDEX IF NOT EXISTS docs_user_seq ON docs(user_id, seq);
    CREATE TABLE IF NOT EXISTS shared (
      coll text NOT NULL,
      owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body bytea NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (coll, owner_id)
    );
    CREATE TABLE IF NOT EXISTS ki_usage (
      user_id text NOT NULL,
      day date NOT NULL,
      requests int NOT NULL DEFAULT 0,
      input_tokens bigint NOT NULL DEFAULT 0,
      output_tokens bigint NOT NULL DEFAULT 0,
      searches int NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );
    CREATE TABLE IF NOT EXISTS ki_month (
      month text PRIMARY KEY,
      requests int NOT NULL DEFAULT 0,
      cost_usd numeric(14, 6) NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS push_subs (
      endpoint text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      p256dh text NOT NULL,
      auth text NOT NULL,
      uhrzeit text NOT NULL,
      zeitzone text NOT NULL,
      aktiv boolean NOT NULL DEFAULT true,
      last_sent date,
      fails int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);
    CREATE TABLE IF NOT EXISTS health_tokens (
      user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      token_hash bytea NOT NULL UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_used_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS settings (
      key text PRIMARY KEY,
      value bytea NOT NULL
    );
    """,
    # 2 – Zwischenspeicher für Produktabfragen (öffentliche Daten von Open Food Facts, ohne Bezug zu Personen)
    """
    CREATE TABLE IF NOT EXISTS produkt_cache (
      gtin text PRIMARY KEY,
      body jsonb NOT NULL,
      fetched_at timestamptz NOT NULL DEFAULT now()
    );
    """,
    # 3 – Konto mit E-Mail + Passwort (nur scrypt-Hash) und Codes zum Zurücksetzen (nur Prüfsumme)
    """
    ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
    CREATE TABLE IF NOT EXISTS password_codes (
      email text PRIMARY KEY,
      code_hash bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      attempts int NOT NULL DEFAULT 0
    );
    """,
    # 4 – Verbundene Apps (Strava, Polar, WHOOP, Oura, Fitbit, Withings): Tokens nur verschlüsselt
    """
    CREATE TABLE IF NOT EXISTS connections (
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider text NOT NULL,
      tokens bytea NOT NULL,
      scope text,
      external_id text,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_sync_at timestamptz,
      last_try_at timestamptz,
      last_error text,
      last_result bytea,
      PRIMARY KEY (user_id, provider)
    );
    CREATE TABLE IF NOT EXISTS connect_flows (
      state_hash bytea PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider text NOT NULL,
      verifier text NOT NULL,
      host text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    """,
    # 5 – STRIVON Premium: Gutscheincodes (nur SHA-256 des normalisierten Codes) und Berechtigungen je Quelle
    """
    CREATE TABLE IF NOT EXISTS codes (
      hash text PRIMARY KEY,
      prefix text,
      kind text NOT NULL CHECK (kind IN ('monat', 'lifetime')),
      max_uses int NOT NULL DEFAULT 1 CHECK (max_uses >= 1),
      uses int NOT NULL DEFAULT 0,
      expires_at timestamptz,
      disabled boolean NOT NULL DEFAULT false,
      note text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS code_uses (
      hash text NOT NULL REFERENCES codes(hash) ON DELETE CASCADE,
      user_id text REFERENCES users(id) ON DELETE SET NULL,
      used_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS code_uses_user ON code_uses(user_id);
    CREATE TABLE IF NOT EXISTS entitlements (
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source text NOT NULL CHECK (source IN ('code', 'stripe', 'betreiber')),
      plan text NOT NULL CHECK (plan IN ('monat', 'jahr', 'lifetime', 'code-monat', 'code-lifetime')),
      until timestamptz,
      status text,
      kuendigt boolean NOT NULL DEFAULT false,
      stripe_customer text,
      stripe_subscription text,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, source)
    );
    CREATE INDEX IF NOT EXISTS entitlements_subscription ON entitlements(stripe_subscription);
    """,
    # 6 – Push: Coach-Nachricht je Gerät abschaltbar, ohne Erinnerungen (Nahrungsergänzung) zu verlieren
    """
    ALTER TABLE push_subs ADD COLUMN IF NOT EXISTS coach boolean NOT NULL DEFAULT true;
    """,
    # 7 – iOS-App: APNs-Geräte in push_subs (endpoint = 'apns:<token>'), Web-Anmeldung für die App per Einmal-Code,
    #     Käufe über Apple (StoreKit 2) als eigene Quelle von Premium
    """
    ALTER TABLE push_subs ADD COLUMN IF NOT EXISTS art text NOT NULL DEFAULT 'web';
    ALTER TABLE push_subs ADD COLUMN IF NOT EXISTS sandbox boolean NOT NULL DEFAULT false;
    ALTER TABLE push_subs ALTER COLUMN p256dh DROP NOT NULL;
    ALTER TABLE push_subs ALTER COLUMN auth DROP NOT NULL;
    ALTER TABLE login_flows ADD COLUMN IF NOT EXISTS nativ boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS native_codes (
      code_hash bytea PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE entitlements DROP CONSTRAINT IF EXISTS entitlements_source_check;
    ALTER TABLE entitlements ADD CONSTRAINT entitlements_source_check
      CHECK (source IN ('code', 'stripe', 'betreiber', 'apple'));
    CREATE TABLE IF NOT EXISTS apple_tokens (
      token uuid PRIMARY KEY,
      user_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS apple_transactions (
      original_transaction_id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id text NOT NULL,
      plan text NOT NULL CHECK (plan IN ('monat', 'jahr', 'lifetime')),
      umgebung text NOT NULL,
      transaction_id text,
      purchased_at timestamptz,
      expires_at timestamptz,
      revoked_at timestamptz,
      auto_renew boolean,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS apple_transactions_user ON apple_transactions(user_id);
    """,
    # 8 – Kostenlos: Freunde-Chats (einzeln und Gruppen), Einmal-Fotos, Profilbilder, Meldungen aus Chats.
    #     Texte, Namen und Bilder nur verschlüsselt. (Testkonten per Code brauchen nichts Neues: identities 'code'.)
    """
    CREATE TABLE IF NOT EXISTS chats (
      id text PRIMARY KEY,
      art text NOT NULL CHECK (art IN ('einzel', 'gruppe')),
      name bytea,
      paar text UNIQUE,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS chat_mitglieder (
      chat_id text NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gelesen_bis bigint NOT NULL DEFAULT 0,
      PRIMARY KEY (chat_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS chat_mitglieder_user ON chat_mitglieder(user_id);
    CREATE TABLE IF NOT EXISTS chat_nachrichten (
      id bigserial PRIMARY KEY,
      chat_id text NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      von text REFERENCES users(id) ON DELETE CASCADE,
      art text NOT NULL CHECK (art IN ('text', 'foto', 'info')),
      body bytea,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS chat_nachrichten_chat ON chat_nachrichten(chat_id, id);
    CREATE TABLE IF NOT EXISTS chat_fotos (
      nachricht_id bigint PRIMARY KEY REFERENCES chat_nachrichten(id) ON DELETE CASCADE,
      mime text NOT NULL,
      dauer int NOT NULL,
      sha256 text NOT NULL,
      bild bytea,
      laeuft_ab timestamptz NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_fotos_laeuft_ab ON chat_fotos(laeuft_ab) WHERE bild IS NOT NULL;
    CREATE TABLE IF NOT EXISTS chat_foto_empfaenger (
      nachricht_id bigint NOT NULL REFERENCES chat_fotos(nachricht_id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      angesehen_at timestamptz,
      screenshot_at timestamptz,
      PRIMARY KEY (nachricht_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS chat_foto_empfaenger_user ON chat_foto_empfaenger(user_id);
    CREATE TABLE IF NOT EXISTS chat_meldungen (
      id bigserial PRIMARY KEY,
      melder text REFERENCES users(id) ON DELETE SET NULL,
      gemeldet text REFERENCES users(id) ON DELETE CASCADE,
      nachricht_id bigint NOT NULL,
      chat_id text,
      art text NOT NULL,
      body bytea NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      erledigt_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS profilbilder (
      user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      mime text NOT NULL,
      bild bytea NOT NULL,
      version int NOT NULL DEFAULT 1,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    """,
    # 9 – Ein Start-Code stand als Beispiel in der öffentlichen Doku: sperren (Codes sind jetzt Anmeldedaten von Testkonten)
    """
    UPDATE codes SET disabled = true, note = coalesce(note, '') || ' – gesperrt: war öffentlich als Beispiel genannt'
      WHERE hash = 'd318de8dc263b1a65688785566e7a85fc89bc38f287ab8652049df1b9ee1cf8c' AND NOT disabled;
    """,
    # 10 – Gesperrte Konten (Null Toleranz, Richtlinie 1.2): nur Prüfsummen (HMAC) von E-Mail-Adressen und
    #      Anmelde-Identitäten; eine Sperre (Kennung) fasst alle Merkmale eines gesperrten Kontos zusammen
    """
    CREATE TABLE IF NOT EXISTS sperren (
      merkmal bytea PRIMARY KEY,
      sperre text NOT NULL,
      art text NOT NULL CHECK (art IN ('email', 'identitaet')),
      grund text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS sperren_sperre ON sperren(sperre);
    """,
    # 11 – Admin-Panel: letzte Aktivität je Konto (höchstens alle 10 Minuten geschrieben) und je Tag nur die ANZAHL
    #      aktiver Konten (keine Liste, wer wann aktiv war). Startwert: letzte bekannte Sitzung bzw. Anmeldung.
    """
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
    UPDATE users u SET last_active_at = greatest(u.last_login_at,
      (SELECT max(s.last_seen_at) FROM sessions s WHERE s.user_id = u.id)) WHERE u.last_active_at IS NULL;
    CREATE INDEX IF NOT EXISTS users_last_active ON users(last_active_at);
    CREATE INDEX IF NOT EXISTS users_created ON users(created_at);
    CREATE TABLE IF NOT EXISTS aktiv_tage (
      tag date PRIMARY KEY,
      anzahl int NOT NULL DEFAULT 0
    );
    INSERT INTO aktiv_tage(tag, anzahl)
      SELECT (now() AT TIME ZONE 'Europe/Berlin')::date, count(*) FROM users
      WHERE (last_active_at AT TIME ZONE 'Europe/Berlin')::date = (now() AT TIME ZONE 'Europe/Berlin')::date
      ON CONFLICT (tag) DO NOTHING;
    """,
    # 12 – Namens-Codes JONAS, NIKLAS, BENNI, HOLLI wieder freigeben (ab jetzt gilt jeder nur einmal, siehe codes.py):
    #      reine Testkonten dazu löschen (wie accounts.delete_user), Konten mit E-Mail/anderer Anmeldung nur lösen
    """
    DELETE FROM ki_usage WHERE user_id IN (SELECT i.user_id FROM identities i JOIN users u ON u.id = i.user_id
      WHERE i.provider = 'code' AND i.subject = ANY(ARRAY['ec97ed388c99cbfff5429105b3383be9eb8f53e24194483d10497591107670ce', 'e91cc60f7dc7c00060f377cb0ff02240c82684e048e03d4b64852a584a1bce5f', 'f96067d55f900d3cddbede5191fec912f8a136629e0f3a4127ce113d50badf82', '352c57f69386d4cd00a4e046d86a065683cff03c04f61e67eb3bc70a5ce9ea83'])
        AND u.email IS NULL AND NOT EXISTS (SELECT 1 FROM identities j WHERE j.user_id = i.user_id AND j.provider <> 'code'));
    DELETE FROM users WHERE id IN (SELECT i.user_id FROM identities i JOIN users u ON u.id = i.user_id
      WHERE i.provider = 'code' AND i.subject = ANY(ARRAY['ec97ed388c99cbfff5429105b3383be9eb8f53e24194483d10497591107670ce', 'e91cc60f7dc7c00060f377cb0ff02240c82684e048e03d4b64852a584a1bce5f', 'f96067d55f900d3cddbede5191fec912f8a136629e0f3a4127ce113d50badf82', '352c57f69386d4cd00a4e046d86a065683cff03c04f61e67eb3bc70a5ce9ea83'])
        AND u.email IS NULL AND NOT EXISTS (SELECT 1 FROM identities j WHERE j.user_id = i.user_id AND j.provider <> 'code'));
    DELETE FROM identities WHERE provider = 'code' AND subject = ANY(ARRAY['ec97ed388c99cbfff5429105b3383be9eb8f53e24194483d10497591107670ce', 'e91cc60f7dc7c00060f377cb0ff02240c82684e048e03d4b64852a584a1bce5f', 'f96067d55f900d3cddbede5191fec912f8a136629e0f3a4127ce113d50badf82', '352c57f69386d4cd00a4e046d86a065683cff03c04f61e67eb3bc70a5ce9ea83']);
    UPDATE codes SET disabled = false WHERE hash = ANY(ARRAY['ec97ed388c99cbfff5429105b3383be9eb8f53e24194483d10497591107670ce', 'e91cc60f7dc7c00060f377cb0ff02240c82684e048e03d4b64852a584a1bce5f', 'f96067d55f900d3cddbede5191fec912f8a136629e0f3a4127ce113d50badf82', '352c57f69386d4cd00a4e046d86a065683cff03c04f61e67eb3bc70a5ce9ea83']);
    """,
    # 13 – Freunde-Suche: Konten sind per Name und Benutzername auffindbar, bis die Person es im Konto ausschaltet
    #      (Standard an). Benutzernamen (eindeutig, klein) vergibt benutzername.py beim Start bzw. beim Anlegen.
    """
    ALTER TABLE users ADD COLUMN IF NOT EXISTS auffindbar boolean NOT NULL DEFAULT true;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS benutzername text;
    CREATE UNIQUE INDEX IF NOT EXISTS users_benutzername ON users(benutzername);
    """,
    # 14 – Gruppenchats: Gruppenbild (Emoji + Farbe, verschlüsselt), Admins, Stummschalten, Beitritt (neue Mitglieder
    #      sehen erst Nachrichten ab ihrem Beitritt), Antworten auf Nachrichten, Reaktionen (feste Emoji-Auswahl).
    #      Bestehende Gruppen hatten keine Rollen: dort werden alle Mitglieder Admin.
    """
    ALTER TABLE chats ADD COLUMN IF NOT EXISTS bild bytea;
    ALTER TABLE chats ADD COLUMN IF NOT EXISTS erstellt_von text REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE chat_mitglieder ADD COLUMN IF NOT EXISTS admin boolean NOT NULL DEFAULT false;
    ALTER TABLE chat_mitglieder ADD COLUMN IF NOT EXISTS stumm boolean NOT NULL DEFAULT false;
    ALTER TABLE chat_mitglieder ADD COLUMN IF NOT EXISTS seit bigint NOT NULL DEFAULT 0;
    ALTER TABLE chat_mitglieder ADD COLUMN IF NOT EXISTS beigetreten_at timestamptz NOT NULL DEFAULT now();
    UPDATE chat_mitglieder SET admin = true WHERE chat_id IN (SELECT id FROM chats WHERE art = 'gruppe');
    ALTER TABLE chat_nachrichten ADD COLUMN IF NOT EXISTS antwort_auf bigint REFERENCES chat_nachrichten(id) ON DELETE SET NULL;
    CREATE TABLE IF NOT EXISTS chat_reaktionen (
      nachricht_id bigint NOT NULL REFERENCES chat_nachrichten(id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji smallint NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (nachricht_id, user_id)
    );
    """,
    # 15 – Chat-Medien (chat_medien.py): Sprachnachrichten (Audio verschlüsselt, nach 30 Tagen gelöscht), Fotos „im Chat
    #      behalten“ (verschlüsselt, bis die Absenderin/der Absender sie löscht), Sticker, GIFs, geteilte Trainingspläne.
    """
    DO $$ DECLARE r record; BEGIN
      FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = 'chat_nachrichten'::regclass AND contype = 'c'
               AND pg_get_constraintdef(oid) LIKE '%art%' LOOP
        EXECUTE format('ALTER TABLE chat_nachrichten DROP CONSTRAINT %I', r.conname);
      END LOOP;
    END $$;
    ALTER TABLE chat_nachrichten ADD CONSTRAINT chat_nachrichten_art_check
      CHECK (art IN ('text', 'foto', 'info', 'sprache', 'sticker', 'gif', 'plan', 'bild'));
    CREATE TABLE IF NOT EXISTS chat_sprache (
      nachricht_id bigint PRIMARY KEY REFERENCES chat_nachrichten(id) ON DELETE CASCADE,
      mime text NOT NULL,
      dauer_ms int NOT NULL,
      sha256 text NOT NULL,
      audio bytea,
      laeuft_ab timestamptz NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_sprache_laeuft_ab ON chat_sprache(laeuft_ab) WHERE audio IS NOT NULL;
    CREATE TABLE IF NOT EXISTS chat_bilder (
      nachricht_id bigint PRIMARY KEY REFERENCES chat_nachrichten(id) ON DELETE CASCADE,
      mime text NOT NULL,
      sha256 text NOT NULL,
      bild bytea,
      w int NOT NULL DEFAULT 0,
      h int NOT NULL DEFAULT 0
    );
    """,
    # 16 – Motivation (motivation.py): Trainingstage für Serien unter Freunden (nur Datum, höchstens 120 Tage),
    #      „Serien teilen“ aus, Anfeuern während des Trainings (nach 7 Tagen gelöscht).
    """
    CREATE TABLE IF NOT EXISTS motivation_tage (
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tag date NOT NULL,
      PRIMARY KEY (user_id, tag)
    );
    CREATE TABLE IF NOT EXISTS motivation_aus (
      user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      seit timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS motivation_anfeuern (
      id bigserial PRIMARY KEY,
      von text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      an text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      at timestamptz NOT NULL DEFAULT now(),
      gesehen boolean NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS motivation_anfeuern_an ON motivation_anfeuern(an) WHERE NOT gesehen;
    """,
    # 17 – Plan-Codes (plan_codes.py): Trainingspläne per Code teilen. Nur die Prüfsumme des Codes (HMAC), Plan und
    #      Code verschlüsselt, Zähler „wie oft übernommen“ – keine Liste, wer.
    """
    CREATE TABLE IF NOT EXISTS plan_codes (
      kennung bytea PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan bytea NOT NULL,
      erstellt timestamptz NOT NULL DEFAULT now(),
      geaendert timestamptz,
      abrufe integer NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS plan_codes_user ON plan_codes(user_id);
    """,
]
# Ab dieser Migration werden aktive Konten je Tag gezählt (Admin-Panel: ältere Tage ohne Wert)
AKTIV_TAGE_VERSION = 11

_pool: ConnectionPool | None = None
_lock = threading.Lock()


def _conninfo() -> str:
    url = settings().database_url
    sep = "&" if "?" in url else "?"
    return f"{url}{sep}options=-csearch_path%3D{SCHEMA}&application_name=strivon-api"


def pool() -> ConnectionPool:
    global _pool
    with _lock:
        if _pool is None:
            _pool = ConnectionPool(_conninfo(), min_size=1, max_size=8, kwargs={"row_factory": dict_row}, open=True,
                                   timeout=10)
        return _pool


def close() -> None:
    global _pool
    with _lock:
        if _pool is not None:
            _pool.close()
            _pool = None


@contextlib.contextmanager
def conn():
    """Verbindung mit Transaktion (Commit beim Verlassen, Rollback bei Fehler)."""
    with pool().connection() as c:
        yield c


def migrate(c: Connection | None = None) -> int:
    def run(cx: Connection) -> int:
        # Im Betrieb legt strivon-db-init das Schema an (die Rolle darf keine Schemas anlegen); für Tests hier.
        if not cx.execute("SELECT 1 FROM pg_namespace WHERE nspname = %s", (SCHEMA,)).fetchone():
            cx.execute(f"CREATE SCHEMA {SCHEMA}")
        cx.execute(f"SET search_path TO {SCHEMA}")
        cx.execute("CREATE TABLE IF NOT EXISTS schema_version (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())")
        cx.execute("SELECT pg_advisory_xact_lock(hashtext('strivon-migrate'))")
        cur = cx.execute("SELECT coalesce(max(version), 0) AS v FROM schema_version").fetchone()
        have = cur["v"] if isinstance(cur, dict) else cur[0]
        for i, sql in enumerate(MIGRATIONS, start=1):
            if i <= have:
                continue
            cx.execute(sql)
            cx.execute("INSERT INTO schema_version(version) VALUES (%s)", (i,))
        return len(MIGRATIONS)

    if c is not None:
        return run(c)
    with conn() as cx:
        return run(cx)
