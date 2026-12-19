"""Anmeldung, Zwei-Faktor, Passwort und Sitzungen (Kap. 18).

Öffentlich (ohne vollständige Sitzung): POST /auth/login, POST /auth/totp, GET /auth/session,
POST /auth/logout, GET /auth/legal, GET /auth/registration, POST /auth/register,
POST /auth/verify-email, POST /auth/password/forgot, POST /auth/password/reset.
Alle übrigen Routen verlangen `current_user`.

Jeder darf sich registrieren (Rolle "user", Schalter REGISTRATION_OPEN, nur mit E-Mail-Versand).
Der Eigentümer wird weiterhin ausschließlich per CLI angelegt. Antworten verraten nie, ob eine
E-Mail-Adresse bereits registriert ist.

Private Seite (PRIVATE_MODE, Standard): keine Registrierung; die Passwort-Anmeldung gilt nur für
Inhaber/Admin. Gäste kommen ausschließlich mit einem Börsenpass hinein: POST /auth/code löst den
Einmal-Code ein und merkt das Gerät (lange, gleitende Sitzung im HttpOnly-Cookie).
"""
from __future__ import annotations

import hmac
from datetime import timedelta

from fastapi import APIRouter, Depends, Request, Response
from mi import settings_store
from mi.config import get_settings
from mi.models import RecoveryCode, User, UserSession, utcnow
from mi.models_platform import UserSecurity
from mi.platform import access_codes, accounts, legal, totp
from mi.platform import defaults as _defaults  # noqa: F401  (registriert "legal")
from mi.platform.audit import audit
from mi.platform.mail import MailError
from mi.platform.policy import (
    MAX_FAILED_BEFORE_LOCK,
    PENDING_MFA_MINUTES,
    ROLE_USER,
    app_info,
    is_privileged_role,
    lock_duration,
    private_mode,
    require_2fa,
)
from mi.platform.security import (
    CSRF_COOKIE,
    CSRF_HEADER,
    SESSION_COOKIE,
    create_session,
    hash_password,
    needs_rehash,
    password_problems,
    resolve_session,
    revoke_session,
    session_limits,
    token_hash,
    verify_password,
)
from mi.util import iso
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..deps import client_ip, current_session, current_user, get_db, rate_limit
from ..errors import ApiError

router = APIRouter(prefix="/auth", tags=["Anmeldung"])

# Vergleichshash für unbekannte Benutzer (gleiche Laufzeit wie echte Prüfung)
_DUMMY_HASH = hash_password("dummy-passwort-fuer-zeitgleiche-pruefung-XYZ-123")


# --------------------------------------------------------------------------- Hilfen
def _security(db: Session, user: User) -> UserSecurity:
    sec = db.get(UserSecurity, user.id)
    if sec is None:
        sec = UserSecurity(user_id=user.id, lock_count=0)
        db.add(sec)
        db.flush()
    return sec


def _set_cookies(response: Response, token: str, csrf: str, max_age: int) -> None:
    secure = get_settings().cookie_secure
    response.set_cookie(SESSION_COOKIE, token, max_age=max_age, httponly=True, secure=secure,
                        samesite="strict", path="/")
    response.set_cookie(CSRF_COOKIE, csrf, max_age=max_age, httponly=False, secure=secure,
                        samesite="strict", path="/")


def _clear_cookies(response: Response) -> None:
    secure = get_settings().cookie_secure
    for name, http_only in ((SESSION_COOKIE, True), (CSRF_COOKIE, False)):
        response.delete_cookie(name, path="/", secure=secure, httponly=http_only, samesite="strict")


def _cookie_max_age(user: User | None = None) -> int:
    if user is None:
        return int(timedelta(days=get_settings().SESSION_DAYS).total_seconds())
    return int(session_limits(user.role)[0].total_seconds())


def _session_payload(user: User | None, sess: UserSession | None, guest=None) -> dict:
    """`guest` = Börsenpass (AccessCode) des Gastkontos, falls es eines ist."""
    if user is None or sess is None:
        return {"authenticated": False, "mfa_required": False, "user": None, "csrf_token": None,
                "app": app_info(False)}
    setup = require_2fa() and is_privileged_role(user.role) and not user.totp_enabled
    return {
        "authenticated": bool(sess.mfa_passed),
        "mfa_required": not sess.mfa_passed,
        "user": {"id": user.id, "username": user.username, "role": user.role,
                 "totp_enabled": bool(user.totp_enabled),
                 "email_verified": bool(user.email_verified_at) or is_privileged_role(user.role) or guest is not None,
                 "guest": guest is not None,
                 "display_name": (guest.label if guest is not None and guest.label else None) or user.username}
        if sess.mfa_passed else None,
        "csrf_token": sess.csrf_token,
        "app": app_info(setup and bool(sess.mfa_passed)),
    }


def _check_csrf(request: Request, sess: UserSession) -> None:
    sent = request.headers.get(CSRF_HEADER, "")
    if not sent or not hmac.compare_digest(sent, sess.csrf_token):
        raise ApiError(403, "csrf", "CSRF-Prüfung fehlgeschlagen")


def _pending_session(request: Request, db: Session) -> UserSession:
    sess = resolve_session(db, request.cookies.get(SESSION_COOKIE), touch=False)
    if sess is None:
        raise ApiError(401, "nicht_angemeldet", "Anmeldung abgelaufen – bitte erneut anmelden")
    return sess


def _rotate(db: Session, response: Response, old: UserSession, user: User, request: Request) -> UserSession:
    """Neue Sitzung nach Rechteänderung (Schutz gegen Session Fixation)."""
    revoke_session(db, old.id)
    token, sess = create_session(db, user, client_ip(request), request.headers.get("user-agent"), mfa_passed=True)
    _set_cookies(response, token, sess.csrf_token, _cookie_max_age(user))
    return sess


def _verify_totp(db: Session, user: User, code: str) -> bool:
    if not user.totp_enabled or not user.totp_secret:
        return False
    secret = settings_store.decrypt(user.totp_secret)
    if not secret:
        return False
    step = totp.match_step(secret, code)
    if step is None:
        return False
    sec = _security(db, user)
    if sec.totp_last_step is not None and step <= sec.totp_last_step:
        return False  # Code bereits verwendet (Replay)
    sec.totp_last_step = step
    return True


def _use_recovery_code(db: Session, user: User, code: str) -> bool:
    rows = list(db.scalars(select(RecoveryCode).where(RecoveryCode.user_id == user.id,
                                                      RecoveryCode.used_at.is_(None))))
    for rc in rows:
        if totp.verify_recovery(rc.code_hash, code):
            rc.used_at = utcnow()
            return True
    return False


def _remaining_codes(db: Session, user_id: int) -> int:
    return len(list(db.scalars(select(RecoveryCode.id).where(RecoveryCode.user_id == user_id,
                                                             RecoveryCode.used_at.is_(None)))))


def _new_recovery_codes(db: Session, user: User) -> list[str]:
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    codes = totp.new_recovery_codes()
    for c in codes:
        db.add(RecoveryCode(user_id=user.id, code_hash=totp.hash_recovery(c)))
    _security(db, user).recovery_generated_at = utcnow()
    return codes


def _register_failure(db: Session, user: User) -> None:
    user.failed_logins = (user.failed_logins or 0) + 1
    if user.failed_logins >= MAX_FAILED_BEFORE_LOCK:
        sec = _security(db, user)
        user.locked_until = utcnow() + lock_duration(sec.lock_count or 0)
        sec.lock_count = (sec.lock_count or 0) + 1
        user.failed_logins = 0


# --------------------------------------------------------------------------- Modelle
class PassCodeBody(BaseModel):
    code: str = Field(min_length=1, max_length=64, description="Börsenpass, z. B. MPI-7K3Q-9XWD-2HFA")


class LoginBody(BaseModel):
    username: str = Field(min_length=1, max_length=254, description="Benutzername oder E-Mail-Adresse")
    password: str = Field(min_length=1, max_length=1024)


class RegisterBody(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=1024)
    accept_terms: bool = Field(description="Zustimmung zu den Nutzungsbedingungen")
    accept_privacy: bool = Field(description="Kenntnisnahme der Datenschutzhinweise")
    website: str | None = Field(default=None, max_length=200, description="Nicht ausfüllen (Spamschutz)")


class TokenBody(BaseModel):
    token: str = Field(min_length=10, max_length=128)


class ForgotBody(BaseModel):
    login: str = Field(min_length=1, max_length=254, description="Benutzername oder E-Mail-Adresse")


class ResetBody(BaseModel):
    token: str = Field(min_length=10, max_length=128)
    new_password: str = Field(min_length=1, max_length=1024)


class TotpBody(BaseModel):
    code: str | None = Field(default=None, max_length=16)
    recovery_code: str | None = Field(default=None, max_length=32)


class PasswordBody(BaseModel):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=1, max_length=1024)


class CodeBody(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class DisableTotpBody(BaseModel):
    password: str = Field(min_length=1, max_length=1024)
    code: str = Field(min_length=6, max_length=32)


# --------------------------------------------------------------------------- öffentliche Routen
@router.post("/login", dependencies=[Depends(rate_limit("login", 10, 60))])
def login(body: LoginBody, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = client_ip(request)
    now = utcnow()
    user = _find_login(db, body.username)
    if user is None:
        verify_password(_DUMMY_HASH, body.password)
        audit(db, "login.fail", ip=ip, reason="unbekannt")
        db.commit()
        raise ApiError(401, "anmeldung_fehlgeschlagen", "Benutzername/E-Mail oder Passwort falsch")
    if user.locked_until and user.locked_until > now:
        verify_password(_DUMMY_HASH, body.password)
        audit(db, "login.locked", user_id=user.id, ip=ip)
        db.commit()
        raise ApiError(423, "gesperrt", "Zu viele Fehlversuche – Konto vorübergehend gesperrt",
                       {"locked_until": iso(user.locked_until)})
    if not verify_password(user.password_hash, body.password):
        _register_failure(db, user)
        audit(db, "login.fail", user_id=user.id, ip=ip, reason="passwort")
        db.commit()
        if user.locked_until and user.locked_until > now:
            raise ApiError(423, "gesperrt", "Zu viele Fehlversuche – Konto vorübergehend gesperrt",
                           {"locked_until": iso(user.locked_until)})
        raise ApiError(401, "anmeldung_fehlgeschlagen", "Benutzername/E-Mail oder Passwort falsch")
    if private_mode() and not is_privileged_role(user.role):
        # Private Seite: Passwort-Anmeldung nur für den Inhaber – gleiche Antwort wie bei falschem Passwort
        audit(db, "login.privat_abgelehnt", user_id=user.id, ip=ip)
        db.commit()
        raise ApiError(401, "anmeldung_fehlgeschlagen", "Benutzername/E-Mail oder Passwort falsch")
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    user.failed_logins = 0
    user.locked_until = None
    _security(db, user).lock_count = 0
    mfa_pending = bool(user.totp_enabled)
    token, sess = create_session(db, user, ip, request.headers.get("user-agent"), mfa_passed=not mfa_pending)
    if mfa_pending:
        sess.idle_expires_at = now + timedelta(minutes=PENDING_MFA_MINUTES)
        sess.expires_at = now + timedelta(minutes=PENDING_MFA_MINUTES)
        audit(db, "login.password_ok", user_id=user.id, ip=ip)
        max_age = PENDING_MFA_MINUTES * 60
    else:
        user.last_login_at = now
        audit(db, "login.ok", user_id=user.id, ip=ip, mfa=False)
        max_age = _cookie_max_age(user)
    _set_cookies(response, token, sess.csrf_token, max_age)
    db.commit()
    return _session_payload(user, sess)


@router.post("/totp", dependencies=[Depends(rate_limit("totp", 10, 60))])
def totp_verify(body: TotpBody, request: Request, response: Response, db: Session = Depends(get_db)):
    sess = _pending_session(request, db)
    _check_csrf(request, sess)
    user = db.get(User, sess.user_id)
    if user is None:
        raise ApiError(401, "nicht_angemeldet", "Anmeldung erforderlich")
    if sess.mfa_passed:
        return _session_payload(user, sess)
    ip = client_ip(request)
    ok, method = False, None
    if body.code:
        ok, method = _verify_totp(db, user, body.code), "totp"
    elif body.recovery_code:
        ok, method = _use_recovery_code(db, user, body.recovery_code), "wiederherstellungscode"
    if not ok:
        _register_failure(db, user)
        audit(db, "login.mfa_fail", user_id=user.id, ip=ip, method=method)
        if user.locked_until and user.locked_until > utcnow():
            revoke_session(db, sess.id)
            db.commit()
            _clear_cookies(response)
            raise ApiError(423, "gesperrt", "Zu viele Fehlversuche – Konto vorübergehend gesperrt",
                           {"locked_until": iso(user.locked_until)})
        db.commit()
        raise ApiError(401, "code_ungueltig", "Code ungültig oder bereits verwendet")
    user.failed_logins = 0
    user.last_login_at = utcnow()
    new_sess = _rotate(db, response, sess, user, request)
    audit(db, "login.ok", user_id=user.id, ip=ip, mfa=True, method=method)
    db.commit()
    out = _session_payload(user, new_sess)
    if method == "wiederherstellungscode":
        out["recovery_codes_remaining"] = _remaining_codes(db, user.id)
    return out


@router.post("/code", dependencies=[Depends(rate_limit("code", 5, 60)), Depends(rate_limit("code_h", 30, 3600))])
def redeem_code(body: PassCodeBody, request: Request, response: Response, db: Session = Depends(get_db)):
    """Börsenpass einlösen (nur privater Modus): verbraucht den Code und merkt dieses Gerät."""
    ip = client_ip(request)
    if not private_mode():
        raise ApiError(404, "nicht_gefunden", "Nicht gefunden")
    found = access_codes.redeem(db, body.code)
    if found is None:
        audit(db, "code.fail", ip=ip)
        db.commit()
        raise ApiError(401, "code_ungueltig", "Dieser Börsenpass ist ungültig oder wurde schon benutzt.")
    row, user = found
    token, sess = create_session(db, user, ip, request.headers.get("user-agent"), mfa_passed=True)
    audit(db, "code.ok", user_id=user.id, ip=ip, target=f"code:{row.id}")
    _set_cookies(response, token, sess.csrf_token, _cookie_max_age(user))
    db.commit()
    return _session_payload(user, sess, guest=row)


@router.get("/session")
def session_info(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get(SESSION_COOKIE)
    sess = resolve_session(db, token)
    if sess is None:
        return _session_payload(None, None)
    user = db.get(User, sess.user_id)
    if user is None or (sess.mfa_passed and not access_codes.session_allowed(db, user)):
        # Privat: altes Konto ohne Börsenpass oder gesperrter Code – wie abgemeldet behandeln
        _clear_cookies(response)
        db.commit()
        return _session_payload(None, None)
    guest = access_codes.guest_code(db, user) if private_mode() else None
    if guest is not None and token:
        # Gerät gemerkt: Cookie bei jeder Nutzung erneuern (gleitend wie die Sitzung)
        _set_cookies(response, token, sess.csrf_token, _cookie_max_age(user))
    db.commit()
    return _session_payload(user, sess, guest=guest)


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    sess = resolve_session(db, request.cookies.get(SESSION_COOKIE), touch=False)
    if sess is not None:
        _check_csrf(request, sess)
        revoke_session(db, sess.id)
        audit(db, "logout", user_id=sess.user_id, ip=client_ip(request))
        db.commit()
    _clear_cookies(response)
    return {"ok": True}


@router.get("/legal")
def legal_info():
    """Angaben für das Impressum (vom Betreiber eingetragen bzw. IMPRESSUM_*, öffentlich lesbar).

    `complete` = Pflichtangaben vorhanden; es werden nie Angaben ergänzt oder erfunden."""
    data = legal.operator()
    miss = legal.missing()
    return {**data, "complete": not miss, "missing": [legal.LABELS[k] for k in miss]}


# --------------------------------------------------------------------------- Registrierung
def _find_login(db: Session, login_name: str) -> User | None:
    value = login_name.strip()
    if "@" in value:
        email = accounts.normalize_email(value)
        return db.scalar(select(User).where(User.email == email)) if email else None
    return db.scalar(select(User).where(User.username == value))


_GENERIC_REGISTER = ("Fast geschafft: Falls die Angaben gültig sind, haben wir eine E-Mail mit einem "
                     "Bestätigungslink an die angegebene Adresse gesendet (24 Stunden gültig).")


@router.get("/registration")
def registration_info():
    """Ist die Registrierung offen? Versionen der zuzustimmenden Texte."""
    st = accounts.registration_status()
    from mi.platform.security import MIN_PASSWORD_LENGTH

    return {**st, "terms_version": accounts.TERMS_VERSION, "privacy_version": accounts.PRIVACY_VERSION,
            "password_min_length": MIN_PASSWORD_LENGTH}


@router.post("/register", status_code=202,
             dependencies=[Depends(rate_limit("register", 5, 3600)), Depends(rate_limit("register_burst", 2, 60))])
def register(body: RegisterBody, request: Request, db: Session = Depends(get_db)):
    """Neues Konto (Rolle "user"). Antwort ist bei neuer und bereits registrierter E-Mail gleich."""
    ip = client_ip(request)
    st = accounts.registration_status()
    if not st["open"]:
        raise ApiError(403, "registrierung_geschlossen", st["reason"] or "Registrierung geschlossen")
    if body.website:  # Honeypot: Bots füllen versteckte Felder – gleiche Antwort, nichts angelegt
        audit(db, "register.honeypot", ip=ip)
        db.commit()
        return {"ok": True, "message": _GENERIC_REGISTER}
    if not body.accept_terms or not body.accept_privacy:
        raise ApiError(422, "zustimmung_fehlt",
                       "Bitte den Nutzungsbedingungen zustimmen und die Datenschutzhinweise bestätigen")
    username = body.username.strip()
    email = accounts.normalize_email(body.email) or ""
    problems: dict[str, list[str]] = {}
    if accounts.username_problems(username):
        problems["username"] = accounts.username_problems(username)
    if not accounts.email_valid(email):
        problems["email"] = ["Bitte eine gültige E-Mail-Adresse angeben"]
    pw = password_problems(body.password, username)
    if email and email.split("@")[0] and len(email.split("@")[0]) >= 4 and email.split("@")[0] in body.password.lower():
        pw.append("Darf die E-Mail-Adresse nicht enthalten")
    if pw:
        problems["password"] = pw
    if problems:
        raise ApiError(422, "validierung", "Bitte die Eingaben prüfen", problems)
    if db.scalar(select(User.id).where(func.lower(User.username) == username.lower())) is not None:
        raise ApiError(409, "benutzername_vergeben", "Dieser Benutzername ist bereits vergeben")
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        # Keine Kontenaufzählung: gleiche Antwort; Inhaber der Adresse wird informiert
        hash_password(body.password)  # gleiche Laufzeit wie bei neuem Konto
        audit(db, "register.email_exists", user_id=existing.id, ip=ip)
        db.commit()
        try:
            from mi.platform.mail import send_mail

            send_mail(email, "malinpaulainvestieren: Registrierungsversuch mit Ihrer E-Mail-Adresse",
                      "Guten Tag,\n\nmit Ihrer E-Mail-Adresse wurde versucht, ein weiteres malinpaulainvestieren-Konto "
                      "anzulegen. Sie haben bereits ein Konto. Falls Sie Ihr Passwort vergessen haben, nutzen Sie "
                      f"„Passwort vergessen“ auf {accounts.base_url()}/passwort-vergessen.\n\n"
                      "Waren Sie das nicht, können Sie diese E-Mail ignorieren.\n")
        except MailError:
            pass
        return {"ok": True, "message": _GENERIC_REGISTER}
    now = utcnow()
    user = User(username=username, email=email, password_hash=hash_password(body.password), role=ROLE_USER,
                totp_enabled=False, prefs={}, failed_logins=0, password_changed_at=now,
                terms_version=accounts.TERMS_VERSION, privacy_version=accounts.PRIVACY_VERSION, consented_at=now)
    db.add(user)
    db.flush()
    audit(db, "register", user_id=user.id, ip=ip, terms_version=accounts.TERMS_VERSION,
          privacy_version=accounts.PRIVACY_VERSION)
    try:
        channel = accounts.send_verification(db, user)
    except MailError:
        db.rollback()
        raise ApiError(503, "mail_fehler", "Die Bestätigungs-E-Mail konnte nicht gesendet werden – "
                                          "bitte später erneut versuchen") from None
    audit(db, "verify.sent", user_id=user.id, ip=ip, channel=channel)
    db.commit()
    return {"ok": True, "message": _GENERIC_REGISTER}


@router.post("/verify-email", dependencies=[Depends(rate_limit("verify", 20, 300))])
def verify_email(body: TokenBody, request: Request, db: Session = Depends(get_db)):
    tok = accounts.consume_token(db, body.token, "verify")
    if tok is None:
        db.rollback()
        raise ApiError(400, "link_ungueltig", "Der Link ist ungültig, abgelaufen oder wurde bereits verwendet")
    user = db.get(User, tok.user_id)
    new = accounts.normalize_email((tok.meta or {}).get("email"))
    if user is None or not new:
        db.commit()
        raise ApiError(400, "link_ungueltig", "Der Link ist ungültig")
    changed = new != user.email
    if changed:  # Adressänderung: erst jetzt übernehmen – sofern die Adresse noch frei ist
        if db.scalar(select(User.id).where(User.email == new, User.id != user.id)) is not None:
            db.commit()
            raise ApiError(400, "link_ungueltig", "Diese E-Mail-Adresse kann nicht mehr übernommen werden")
        user.email = new
    user.email_verified_at = utcnow()
    audit(db, "verify.ok", user_id=user.id, ip=client_ip(request), email_changed=changed)
    db.commit()
    return {"ok": True, "message": "E-Mail-Adresse bestätigt. Sie können jetzt Daten speichern."}


@router.post("/resend-verification", dependencies=[Depends(rate_limit("verify_resend", 3, 600))])
def resend_verification(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.get(User, user.id)
    if user.email_verified_at is not None:
        return {"ok": True, "message": "Die E-Mail-Adresse ist bereits bestätigt."}
    if not user.email:
        raise ApiError(409, "keine_email", "Bitte zuerst eine E-Mail-Adresse im Profil hinterlegen")
    try:
        channel = accounts.send_verification(db, user)
    except MailError:
        db.rollback()
        raise ApiError(503, "mail_fehler", "E-Mail konnte nicht gesendet werden – bitte später erneut versuchen") from None
    audit(db, "verify.sent", user_id=user.id, ip=client_ip(request), channel=channel)
    db.commit()
    return {"ok": True, "message": "Bestätigungslink gesendet (24 Stunden gültig)."}


_GENERIC_FORGOT = ("Falls ein Konto mit diesen Angaben existiert, haben wir einen Link zum Zurücksetzen an die "
                   "hinterlegte E-Mail-Adresse gesendet (1 Stunde gültig).")


@router.post("/password/forgot", status_code=202,
             dependencies=[Depends(rate_limit("forgot", 5, 900))])
def password_forgot(body: ForgotBody, request: Request, db: Session = Depends(get_db)):
    """Link zum Zurücksetzen anfordern – Antwort immer gleich (keine Kontenaufzählung)."""
    ip = client_ip(request)
    user = _find_login(db, body.login)
    if user is not None and user.email:
        try:
            channel = accounts.send_reset(db, user)
            audit(db, "password.reset_requested", user_id=user.id, ip=ip, channel=channel)
        except MailError:
            db.rollback()
            audit(db, "password.reset_mail_failed", user_id=user.id, ip=ip)
    else:
        audit(db, "password.reset_requested", ip=ip, reason="unbekannt")
    db.commit()
    return {"ok": True, "message": _GENERIC_FORGOT}


@router.post("/password/reset", dependencies=[Depends(rate_limit("reset", 10, 900))])
def password_reset(body: ResetBody, request: Request, response: Response, db: Session = Depends(get_db)):
    tok = accounts.consume_token(db, body.token, "reset")
    if tok is None:
        db.rollback()
        raise ApiError(400, "link_ungueltig", "Der Link ist ungültig, abgelaufen oder wurde bereits verwendet")
    user = db.get(User, tok.user_id)
    if user is None:
        db.rollback()
        raise ApiError(400, "link_ungueltig", "Der Link ist ungültig")
    problems = password_problems(body.new_password, user.username)
    if problems:
        db.rollback()  # Token bleibt gültig, damit ein besseres Passwort gewählt werden kann
        raise ApiError(422, "passwort_schwach", "Passwort erfüllt die Richtlinie nicht", problems)
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = utcnow()
    user.failed_logins = 0
    user.locked_until = None
    if user.email and user.email_verified_at is None:
        user.email_verified_at = utcnow()  # Zugriff auf das Postfach ist nachgewiesen
    revoked = accounts.revoke_all_sessions(db, user.id)
    audit(db, "password.reset", user_id=user.id, ip=client_ip(request), sessions_revoked=revoked)
    db.commit()
    _clear_cookies(response)
    return {"ok": True, "sessions_revoked": revoked,
            "message": "Passwort geändert. Alle Geräte wurden abgemeldet – bitte neu anmelden."}


# --------------------------------------------------------------------------- angemeldete Routen
@router.post("/password", dependencies=[Depends(rate_limit("password", 10, 60))])
def change_password(body: PasswordBody, request: Request, user: User = Depends(current_user),
                    sess: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    user = db.get(User, user.id)
    if not verify_password(user.password_hash, body.current_password):
        audit(db, "password.change_fail", user_id=user.id, ip=client_ip(request))
        db.commit()
        raise ApiError(400, "passwort_falsch", "Aktuelles Passwort ist falsch")
    problems = password_problems(body.new_password, user.username)
    if body.new_password == body.current_password:
        problems.append("Neues Passwort muss sich vom alten unterscheiden")
    if problems:
        raise ApiError(422, "passwort_schwach", "Passwort erfüllt die Richtlinie nicht", problems)
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = utcnow()
    revoked = 0
    for other in db.scalars(select(UserSession).where(UserSession.user_id == user.id,
                                                      UserSession.revoked_at.is_(None),
                                                      UserSession.id != sess.id)):
        other.revoked_at = utcnow()
        revoked += 1
    audit(db, "password.change", user_id=user.id, ip=client_ip(request), sessions_revoked=revoked)
    db.commit()
    return {"ok": True, "sessions_revoked": revoked}


@router.get("/password/policy", dependencies=[Depends(current_user)])
def password_policy():
    from mi.platform.security import MIN_PASSWORD_LENGTH

    return {"min_length": MIN_PASSWORD_LENGTH,
            "rules": [f"Mindestens {MIN_PASSWORD_LENGTH} Zeichen",
                      "Mindestens drei Zeichenarten (klein, groß, Ziffer, Sonderzeichen)",
                      "Darf den Benutzernamen nicht enthalten"]}


@router.get("/totp/status")
def totp_status(user: User = Depends(current_user), db: Session = Depends(get_db)):
    sec = db.get(UserSecurity, user.id)
    return {"enabled": bool(user.totp_enabled), "required": require_2fa() and is_privileged_role(user.role),
            "recovery_codes_remaining": _remaining_codes(db, user.id) if user.totp_enabled else 0,
            "recovery_generated_at": iso(sec.recovery_generated_at) if sec else None,
            "pending_setup": bool(sec and sec.totp_pending_secret)}


@router.post("/totp/setup")
def totp_setup(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.get(User, user.id)
    if user.totp_enabled:
        raise ApiError(409, "bereits_aktiv", "Zwei-Faktor-Anmeldung ist bereits aktiv")
    secret = totp.new_secret()
    sec = _security(db, user)
    sec.totp_pending_secret = settings_store.encrypt(secret)
    sec.totp_pending_created_at = utcnow()
    audit(db, "totp.setup_started", user_id=user.id, ip=client_ip(request))
    db.commit()
    uri = totp.provisioning_uri(secret, user.username)
    # Das Geheimnis wird nur dieses eine Mal an den Eigentümer übermittelt (für die Authenticator-App).
    return {"otpauth_uri": uri, "qr_data_uri": totp.qr_data_uri(uri), "secret": secret, "issuer": totp.ISSUER}


@router.post("/totp/enable", dependencies=[Depends(rate_limit("totp", 10, 60))])
def totp_enable(body: CodeBody, request: Request, user: User = Depends(current_user),
                sess: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    user = db.get(User, user.id)
    if user.totp_enabled:
        raise ApiError(409, "bereits_aktiv", "Zwei-Faktor-Anmeldung ist bereits aktiv")
    sec = _security(db, user)
    secret = settings_store.decrypt(sec.totp_pending_secret) if sec.totp_pending_secret else None
    if not secret:
        raise ApiError(409, "keine_einrichtung", "Bitte zuerst die Einrichtung starten")
    if sec.totp_pending_created_at and utcnow() - sec.totp_pending_created_at > timedelta(minutes=30):
        sec.totp_pending_secret = None
        db.commit()
        raise ApiError(409, "einrichtung_abgelaufen", "Einrichtung abgelaufen – bitte neu starten")
    step = totp.match_step(secret, body.code)
    if step is None:
        audit(db, "totp.enable_fail", user_id=user.id, ip=client_ip(request))
        db.commit()
        raise ApiError(400, "code_ungueltig", "Code ungültig – Uhrzeit des Geräts prüfen")
    user.totp_secret = settings_store.encrypt(secret)
    user.totp_enabled = True
    sec.totp_pending_secret = None
    sec.totp_pending_created_at = None
    sec.totp_last_step = step
    codes = _new_recovery_codes(db, user)
    revoked = 0
    for other in db.scalars(select(UserSession).where(UserSession.user_id == user.id,
                                                      UserSession.revoked_at.is_(None),
                                                      UserSession.id != sess.id)):
        other.revoked_at = utcnow()
        revoked += 1
    audit(db, "totp.enabled", user_id=user.id, ip=client_ip(request), sessions_revoked=revoked)
    db.commit()
    return {"enabled": True, "recovery_codes": codes,
            "hint": "Wiederherstellungscodes jetzt sicher speichern – sie werden nicht erneut angezeigt."}


@router.post("/totp/disable", dependencies=[Depends(rate_limit("totp", 10, 60))])
def totp_disable(body: DisableTotpBody, request: Request, user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    user = db.get(User, user.id)
    if not user.totp_enabled:
        raise ApiError(409, "nicht_aktiv", "Zwei-Faktor-Anmeldung ist nicht aktiv")
    if not verify_password(user.password_hash, body.password):
        audit(db, "totp.disable_fail", user_id=user.id, ip=client_ip(request), reason="passwort")
        db.commit()
        raise ApiError(400, "passwort_falsch", "Passwort ist falsch")
    if not (_verify_totp(db, user, body.code) or _use_recovery_code(db, user, body.code)):
        audit(db, "totp.disable_fail", user_id=user.id, ip=client_ip(request), reason="code")
        db.commit()
        raise ApiError(400, "code_ungueltig", "Code ungültig")
    user.totp_enabled = False
    user.totp_secret = None
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    audit(db, "totp.disabled", user_id=user.id, ip=client_ip(request))
    db.commit()
    return {"enabled": False, "required": require_2fa() and is_privileged_role(user.role)}


@router.post("/recovery-codes", dependencies=[Depends(rate_limit("totp", 10, 60))])
def regenerate_recovery_codes(body: DisableTotpBody, request: Request, user: User = Depends(current_user),
                              db: Session = Depends(get_db)):
    """Neue Wiederherstellungscodes (Passwort + aktueller TOTP-Code erforderlich)."""
    user = db.get(User, user.id)
    if not user.totp_enabled:
        raise ApiError(409, "nicht_aktiv", "Zwei-Faktor-Anmeldung ist nicht aktiv")
    if not verify_password(user.password_hash, body.password) or not _verify_totp(db, user, body.code):
        audit(db, "recovery.regenerate_fail", user_id=user.id, ip=client_ip(request))
        db.commit()
        raise ApiError(400, "pruefung_fehlgeschlagen", "Passwort oder Code falsch")
    codes = _new_recovery_codes(db, user)
    audit(db, "recovery.regenerated", user_id=user.id, ip=client_ip(request))
    db.commit()
    return {"recovery_codes": codes}


@router.get("/sessions")
def list_sessions(user: User = Depends(current_user), sess: UserSession = Depends(current_session),
                  db: Session = Depends(get_db)):
    now = utcnow()
    rows = db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None),
                                                UserSession.expires_at > now, UserSession.idle_expires_at > now)
                      .order_by(UserSession.last_seen_at.desc()))
    return {"items": [{
        "id": s.id, "current": s.id == sess.id, "created_at": iso(s.created_at), "last_seen_at": iso(s.last_seen_at),
        "expires_at": iso(s.expires_at), "idle_expires_at": iso(s.idle_expires_at), "ip": s.ip,
        "user_agent": s.user_agent, "mfa_passed": s.mfa_passed,
    } for s in rows], "next_cursor": None, "total": None}


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str, request: Request, response: Response, user: User = Depends(current_user),
                   sess: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    target = db.get(UserSession, session_id)
    if target is None or target.user_id != user.id:
        raise ApiError(404, "nicht_gefunden", "Sitzung nicht gefunden")
    revoke_session(db, target.id)
    audit(db, "session.revoke", user_id=user.id, ip=client_ip(request), current=target.id == sess.id)
    db.commit()
    if target.id == sess.id:
        _clear_cookies(response)
    return {"ok": True}


@router.post("/sessions/revoke-others")
def revoke_others(request: Request, user: User = Depends(current_user), sess: UserSession = Depends(current_session),
                  db: Session = Depends(get_db)):
    n = 0
    for other in db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None),
                                                      UserSession.id != sess.id)):
        other.revoked_at = utcnow()
        n += 1
    audit(db, "session.revoke_others", user_id=user.id, ip=client_ip(request), count=n)
    db.commit()
    return {"ok": True, "revoked": n}


__all__ = ["router", "token_hash"]
