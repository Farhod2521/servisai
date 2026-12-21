"""Integratsiyalar: .env dagi sozlamalarni admin paneldan boshqarish.

Qiymatlar app_settings jadvalida turadi va .env ustidan yoziladi (o'chirilsa — .env qiymati qaytadi).
Bot va backend alohida jarayon: har biri `run_refresher()` bilan har 10 soniyada bazadan o'qib, `settings` ga qo'llaydi.
Maxfiy qiymatlar (token, API kalitlar) SECRET_KEY dan olingan kalit bilan shifrlanadi.

Kalitlar:
  env:<maydon>   — {"v": qiymat (maxfiy bo'lsa "enc:…"), "at": ISO vaqt}
  integ:admins   — paneldan qo'shilgan adminlar [{"id": 123, "at": ISO}]
  integ:admins_removed — paneldan o'chirilgan .env adminlari [123, …]
  integ:support  — «Yordam» havolasi qaysi adminga olib boradi: {"id": 123, "username": "Servisaiuz"}
  integ:groups   — Telegram guruhlar/kanallar [{"chat", "title", "username", "type", "members", "purposes", "at", "ok", "status", "error"}]
                   purposes: "posts" — mahsulot e'lonlari, "orders" — buyurtma / to'lov xabarlari
"""

import asyncio
import base64
import hashlib
import json
import logging
import os
import signal
from datetime import datetime, timezone
from functools import cached_property

import httpx
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import select

from .config import Settings, settings
from .database import SessionLocal
from .models import AppSetting

log = logging.getLogger("servisai.integrations")

# Paneldan o'zgartirsa bo'ladigan .env maydonlari: maydon → maxfiymi
FIELDS: dict[str, bool] = {
    "telegram_bot_token": True,
    "telegram_bot_username": False,
    "canboso_api_key": True,
    "moonum_api_key": True,
    "fragment_api_key": True,
    "fragment_cookies": True,
    "google_client_id": False,
    "payment_card_number": False,
    "payment_card_holder": False,
}
# Bularning qiymati o'zgarsa backend qayta ishga tushadi (fon jarayonlari ishga tushishda tanlanadi)
RESTART_BACKEND = ("canboso_api_key", "moonum_api_key", "fragment_api_key", "fragment_cookies")
REFRESH_EVERY = 10

# .env dagi asl qiymatlar (panel qiymati o'chirilsa shularga qaytiladi)
ENV = {f: getattr(settings, f) for f in [*FIELDS, "admin_telegram_ids", "telegram_admin_chat_id", "telegram_post_chats"]}

_fernet = Fernet(base64.urlsafe_b64encode(hashlib.sha256(f"servisai-integrations:{settings.secret_key}".encode()).digest()))
_state: dict = {"overrides": {}, "admins": [], "groups": [], "removed": [], "support": {}}
DEFAULT_SUPPORT = "Servisaiuz"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def encrypt(value: str) -> str:
    return "enc:" + _fernet.encrypt(value.encode()).decode()


def decrypt(value: str) -> str | None:
    if not value.startswith("enc:"):
        return value
    try:
        return _fernet.decrypt(value[4:].encode()).decode()
    except InvalidToken:
        return None  # SECRET_KEY o'zgargan — qayta kiritish kerak


def mask(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 10:
        return "•" * 6
    return f"{value[:6]}{'•' * 10}{value[-4:]}"


def _split(v: str) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


# ───────────── Bazadan o'qish va settings ga qo'llash ─────────────


async def _rows() -> dict[str, str]:
    async with SessionLocal() as session:
        rows = await session.execute(
            select(AppSetting.key, AppSetting.value).where(
                AppSetting.key.like("env:%")
                | AppSetting.key.in_(("integ:admins", "integ:groups", "integ:admins_removed", "integ:support"))
            )
        )
        return dict(rows.all())


def _load_json(raw: str | None) -> list:
    try:
        data = json.loads(raw or "[]")
        return data if isinstance(data, list) else []
    except ValueError:
        return []


def _apply(rows: dict[str, str]) -> None:
    overrides = {}
    for field, secret in FIELDS.items():
        raw = rows.get(f"env:{field}")
        value = ENV[field]
        if raw:
            try:
                item = json.loads(raw)
                plain = decrypt(item["v"]) if secret else item["v"]
                if plain is not None:
                    value = plain
                    overrides[field] = {"at": item.get("at"), "broken": False}
                else:
                    overrides[field] = {"at": item.get("at"), "broken": True}
            except (ValueError, KeyError, TypeError):
                pass
        if field == "telegram_bot_username":
            value = (value or "").strip().lstrip("@")
        setattr(settings, field, value)

    admins = _load_json(rows.get("integ:admins"))
    groups = _load_json(rows.get("integ:groups"))
    removed = {str(i) for i in _load_json(rows.get("integ:admins_removed"))}
    ids = [i for i in _split(ENV["admin_telegram_ids"]) if i not in removed] + [str(a["id"]) for a in admins if a.get("id")]
    settings.admin_telegram_ids = ",".join(dict.fromkeys(ids))
    order_chats = [g["chat"] for g in groups if "orders" in (g.get("purposes") or [])]
    settings.telegram_admin_chat_id = ",".join(dict.fromkeys(_split(ENV["telegram_admin_chat_id"]) + order_chats))
    # Kesh qilingan hosilalarni tozalash
    for name, attr in vars(Settings).items():
        if isinstance(attr, cached_property):
            settings.__dict__.pop(name, None)
    try:
        support = json.loads(rows.get("integ:support") or "{}")
    except ValueError:
        support = {}
    _state.update(overrides=overrides, admins=admins, groups=groups, removed=[int(i) for i in removed if i.lstrip("-").isdigit()],
                  support=support if isinstance(support, dict) else {})


async def refresh() -> None:
    _apply(await _rows())


def overrides() -> dict:
    return _state["overrides"]


def panel_admins() -> list[dict]:
    return _state["admins"]


def removed_admins() -> list[int]:
    return _state["removed"]


def support() -> dict:
    return _state["support"]


def support_username() -> str:
    """Sayt pastidagi va botdagi «Yordam» havolasi uchun username (@ siz)."""
    return (_state["support"] or {}).get("username") or DEFAULT_SUPPORT


def support_url() -> str:
    return f"https://t.me/{support_username()}"


def groups() -> list[dict]:
    return _state["groups"]


def post_chats() -> list[str]:
    return [g["chat"] for g in _state["groups"] if "posts" in (g.get("purposes") or [])]


async def run_refresher(watch: tuple[str, ...] = (), reason: str = "") -> None:
    """Har REFRESH_EVERY soniyada bazadan qayta o'qiydi. watch dagi maydonlar jarayon ishga tushgandagidan
    farq qilsa — jarayon qayta ishga tushadi (Docker uni yangi qiymatlar bilan qayta ko'taradi)."""
    started = {f: getattr(settings, f) for f in watch}
    while True:
        await asyncio.sleep(REFRESH_EVERY)
        try:
            await refresh()
            changed = [f for f in watch if getattr(settings, f) != started[f]]
            if changed:
                restart_self(f"{reason}: {', '.join(changed)} o'zgardi")
                return
        except Exception:  # noqa: BLE001
            log.exception("Integratsiya sozlamalarini yangilashda xato")


def restart_self(reason: str) -> None:
    """Docker (restart: unless-stopped) konteynerni qayta ishga tushiradi."""
    log.warning("Qayta ishga tushirilmoqda: %s", reason)
    os.kill(os.getpid(), signal.SIGTERM)


# ───────────── Yozish ─────────────


async def _put(key: str, value: str | None) -> None:
    from . import app_settings

    if value is None:
        async with SessionLocal() as session:
            row = await session.get(AppSetting, key)
            if row is not None:
                await session.delete(row)
                await session.commit()
        app_settings._cache.pop(key, None)
    else:
        await app_settings.put(key, value)


async def set_field(field: str, value: str | None) -> None:
    """value=None — paneldagi qiymat o'chiriladi (.env qiymati qaytadi)."""
    if field not in FIELDS:
        raise KeyError(field)
    if value is None:
        await _put(f"env:{field}", None)
    else:
        stored = encrypt(value) if FIELDS[field] else value
        await _put(f"env:{field}", json.dumps({"v": stored, "at": now_iso()}))
    await refresh()


async def save_admins(admins: list[dict]) -> None:
    await _put("integ:admins", json.dumps(admins))
    await refresh()


async def save_removed(ids: list[int]) -> None:
    await _put("integ:admins_removed", json.dumps(sorted(set(ids))))
    await refresh()


async def save_support(value: dict | None) -> None:
    await _put("integ:support", json.dumps(value) if value else None)
    await refresh()


async def save_groups(items: list[dict]) -> None:
    await _put("integ:groups", json.dumps(items, ensure_ascii=False))
    await refresh()


async def seed_groups() -> None:
    """Birinchi marta: eski «channel:chats» / TELEGRAM_POST_CHATS dagi guruhlar ro'yxatga o'tkaziladi."""
    from . import app_settings

    if (await _rows()).get("integ:groups") is not None:
        return
    raw = await app_settings.get("channel:chats", "") or ENV["telegram_post_chats"]
    chats = _split(raw.replace(" ", ","))
    items = []
    for chat in chats:
        info = await chat_info(chat)
        items.append({**info, "purposes": ["posts"], "at": now_iso()})
    await save_groups(items)


# ───────────── Telegram API ─────────────


async def tg(method: str, token: str | None = None, **payload) -> dict:
    token = token or settings.telegram_bot_token
    if not token:
        return {"ok": False, "description": "Bot tokeni yo'q"}
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            return (await client.post(f"https://api.telegram.org/bot{token}/{method}", json=payload)).json()
    except (httpx.HTTPError, ValueError) as e:
        return {"ok": False, "description": f"Telegram bilan aloqa yo'q ({type(e).__name__})"}


async def chat_info(chat: str) -> dict:
    """Guruh/kanal ma'lumoti va botning u yerdagi holati."""
    base = {"chat": chat, "title": None, "username": None, "type": None, "members": None, "ok": False, "status": None, "error": None}
    info = await tg("getChat", chat_id=chat)
    if not info.get("ok"):
        return {**base, "error": info.get("description") or "Topilmadi"}
    r = info["result"]
    me = await tg("getMe")
    member, count = await asyncio.gather(
        tg("getChatMember", chat_id=r["id"], user_id=(me.get("result") or {}).get("id", 0)),
        tg("getChatMemberCount", chat_id=r["id"]),
    )
    m = member.get("result") or {}
    status = m.get("status")
    ok = status in ("administrator", "creator") or (status == "member" and r.get("type") != "channel")
    if status == "restricted":
        ok = bool(m.get("can_send_messages"))
    return {
        **base,
        "chat": str(r["id"]),
        "title": r.get("title"),
        "username": r.get("username"),
        "type": r.get("type"),
        "members": count.get("result"),
        "ok": ok,
        "status": status,
        "error": None if ok else ("Bot a'zo emas" if status in (None, "left", "kicked") else "Botda yozish huquqi yo'q"),
    }
