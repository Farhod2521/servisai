"""Admin: Integratsiyalar — Telegram adminlari, bot tokeni, Telegram guruhlari, API kalitlar va boshqa sozlamalar.

Paneldagi qiymat .env ustidan yoziladi; «.env ga qaytarish» paneldagi qiymatni o'chiradi.
Maxfiy qiymatlar hech qachon to'liq qaytarilmaydi — faqat niqoblangan ko'rinish.
"""

import asyncio
import re
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from .. import app_settings, integrations
from ..config import settings
from ..deps import AdminUser, SessionDep
from ..models import Product, User
from ..supplier import client as canboso
from ..supplier import fragment, moonum

router = APIRouter(prefix="/admin/integrations", tags=["admin"])

Purpose = Literal["posts", "orders"]

# Kalit → qaysi bo'lim (app_settings "enabled:<bo'lim>"): o'chirilsa mahsulotlari sayt va botda ko'rinmaydi
SECTIONS = {"canboso_api_key": "canboso", "moonum_api_key": "moonum", "fragment_api_key": "fragment", "fragment_cookies": "fragment"}

KEYS = {
    "canboso_api_key": ("Canboso", "AI obunalar va akkauntlar", "CANBOSO_API_KEY"),
    "moonum_api_key": ("Moonum", "Telegram raqamlar", "MOONUM_API_KEY"),
    "fragment_api_key": ("Fragment — API kalit", "Stars va Premium (tonapi)", "FRAGMENT_API_KEY"),
    "fragment_cookies": ("Fragment — cookies", "fragment.com sessiyasi (JSON)", "FRAGMENT_COOKIES"),
}
OTHER = {
    "google_client_id": ("Google orqali kirish", "Google OAuth Client ID", "GOOGLE_CLIENT_ID"),
    "payment_card_number": ("To'lov kartasi", "Hisob to'ldirish uchun karta raqami", "PAYMENT_CARD_NUMBER"),
    "payment_card_holder": ("Karta egasi", "Karta egasining ismi", "PAYMENT_CARD_HOLDER"),
}


# ───────────── Sxemalar ─────────────


class AdminRow(BaseModel):
    telegram_id: int
    name: str | None
    username: str | None
    role: Literal["owner", "admin"]
    source: Literal["env", "panel"]
    added_at: str | None
    registered: bool
    active: bool
    support: bool


class BotRow(BaseModel):
    name: str | None
    username: str | None
    token_masked: str
    source: Literal["env", "panel", "none"]
    updated_at: str | None
    ok: bool
    error: str | None
    broken: bool


class GroupRow(BaseModel):
    chat: str
    title: str | None
    username: str | None
    type: str | None
    members: int | None
    purposes: list[Purpose]
    added_at: str | None
    ok: bool
    status: str | None
    error: str | None


class KeyRow(BaseModel):
    key: str
    label: str
    hint: str
    env_name: str
    masked: str
    secret: bool
    configured: bool
    source: Literal["env", "panel", "none"]
    updated_at: str | None
    broken: bool
    section: str | None = None
    section_enabled: bool | None = None
    products: int | None = None


class Integrations(BaseModel):
    admins: list[AdminRow]
    bot: BotRow
    groups: list[GroupRow]
    keys: list[KeyRow]
    other: list[KeyRow]
    usd_rate: str
    fragment_seed: bool
    restart_note: str | None
    support_username: str
    support_is_default: bool


class AddAdmin(BaseModel):
    value: str = Field(min_length=2, max_length=64)


class BotToken(BaseModel):
    token: str = Field(min_length=20, max_length=100)


class AddGroup(BaseModel):
    chat: str = Field(min_length=2, max_length=100)
    purposes: list[Purpose] = Field(default_factory=lambda: ["posts"])


class GroupUpdate(BaseModel):
    purposes: list[Purpose]


class KeyValue(BaseModel):
    value: str = Field(min_length=1, max_length=20000)


class KeyCheck(BaseModel):
    ok: bool
    text: str


class SectionToggle(BaseModel):
    enabled: bool


class UsdRate(BaseModel):
    value: str = Field(max_length=12, pattern=r"^\s*(\d+([.,]\d+)?)?\s*$")


# ───────────── Yordamchilar ─────────────


def _source(field: str) -> Literal["env", "panel", "none"]:
    if field in integrations.overrides() and not integrations.overrides()[field]["broken"]:
        return "panel"
    return "env" if integrations.ENV.get(field) else "none"


def _key_row(field: str, meta: tuple[str, str, str]) -> KeyRow:
    value = getattr(settings, field) or ""
    secret = integrations.FIELDS[field]
    ov = integrations.overrides().get(field) or {}
    return KeyRow(
        key=field, label=meta[0], hint=meta[1], env_name=meta[2],
        masked=integrations.mask(value) if secret else value,
        secret=secret, configured=bool(value), source=_source(field),
        updated_at=ov.get("at"), broken=bool(ov.get("broken")),
    )


async def _with_sections(session, rows: list[KeyRow]) -> list[KeyRow]:
    counts = dict((await session.execute(
        select(Product.source, func.count()).where(Product.is_active).group_by(Product.source)
    )).all())
    for r in rows:
        if sec := SECTIONS.get(r.key):
            r.section, r.section_enabled, r.products = sec, await app_settings.enabled(sec), counts.get(sec, 0)
    return rows


async def _bot_row() -> BotRow:
    token = settings.telegram_bot_token
    ov = integrations.overrides().get("telegram_bot_token") or {}
    me = await integrations.tg("getMe") if token else {"ok": False, "description": "Token kiritilmagan"}
    r = me.get("result") or {}
    return BotRow(
        name=r.get("first_name"), username=r.get("username") or settings.telegram_bot_username or None,
        token_masked=integrations.mask(token), source=_source("telegram_bot_token"), updated_at=ov.get("at"),
        ok=bool(me.get("ok")), error=None if me.get("ok") else me.get("description"), broken=bool(ov.get("broken")),
    )


async def _admins(session) -> list[AdminRow]:
    removed = set(integrations.removed_admins())
    env_ids = [int(i) for i in integrations._split(integrations.ENV["admin_telegram_ids"]) if i.lstrip("-").isdigit() and int(i) not in removed]
    support_id = integrations.support().get("id")
    panel = {int(a["id"]): a for a in integrations.panel_admins()}
    ids = list(dict.fromkeys(env_ids + list(panel)))
    users = {u.telegram_id: u for u in (await session.scalars(select(User).where(User.telegram_id.in_(ids)))).all()} if ids else {}
    rows = []
    for i in ids:
        u = users.get(i)
        rows.append(AdminRow(
            telegram_id=i, name=u.full_name if u else None, username=u.telegram_username if u else None,
            role="owner" if i in env_ids else "admin", source="env" if i in env_ids else "panel",
            added_at=(panel.get(i) or {}).get("at") or (u.created_at.isoformat() if u else None),
            registered=u is not None, active=bool(u and u.is_active) or u is None, support=support_id == i,
        ))
    return rows


async def _state(session) -> Integrations:
    restart = None
    if integrations.overrides().get("telegram_bot_token", {}).get("broken") or any(
        (integrations.overrides().get(k) or {}).get("broken") for k in integrations.FIELDS
    ):
        restart = "Ba'zi qiymatlarni o'qib bo'lmadi (SECRET_KEY o'zgargan) — ularni qayta kiriting."
    return Integrations(
        admins=await _admins(session),
        bot=await _bot_row(),
        groups=[GroupRow(**{**g, "added_at": g.get("at")}) for g in integrations.groups()],
        keys=await _with_sections(session, [_key_row(k, m) for k, m in KEYS.items()]),
        other=[_key_row(k, m) for k, m in OTHER.items()],
        usd_rate=await app_settings.get("usd_rate", ""),
        fragment_seed=bool(settings.fragment_seed),
        restart_note=restart,
        support_username=integrations.support_username(),
        support_is_default=not integrations.support().get("username"),
    )


# ───────────── Umumiy ─────────────


@router.get("", response_model=Integrations)
async def get_integrations(_: AdminUser, session: SessionDep):
    await integrations.refresh()
    await integrations.seed_groups()
    return await _state(session)


@router.post("/refresh", response_model=Integrations)
async def refresh_all(_: AdminUser, session: SessionDep):
    """Guruhlar ma'lumotini (nomi, a'zolar soni, bot holati) Telegram'dan qayta oladi."""
    items = integrations.groups()
    fresh = await asyncio.gather(*(integrations.chat_info(g["chat"]) for g in items))
    merged = []
    for g, info in zip(items, fresh):
        merged.append({**g, **info} if not info["error"] or info["title"] else {**g, "ok": False, "error": info["error"]})
    await integrations.save_groups(merged)
    return await _state(session)


# ───────────── Adminlar ─────────────


@router.post("/admins", response_model=Integrations)
async def add_admin(data: AddAdmin, me: AdminUser, session: SessionDep):
    value = data.value.strip()
    if re.fullmatch(r"\d{4,15}", value):
        tid = int(value)
    else:
        username = value.lstrip("@").lower()
        user = await session.scalar(select(User).where(User.telegram_username.ilike(username)))
        if user is None or not user.telegram_id:
            raise HTTPException(
                status.HTTP_404_NOT_FOUND,
                f"@{username} topilmadi — u avval botga /start bosishi kerak. Yoki Telegram ID raqamini kiriting.",
            )
        tid = user.telegram_id
    if tid in settings.admin_telegram_id_list:
        raise HTTPException(status.HTTP_409_CONFLICT, "Bu foydalanuvchi allaqachon admin")
    if tid in integrations.removed_admins():  # oldin o'chirilgan .env admini — qayta tiklanadi
        await integrations.save_removed([i for i in integrations.removed_admins() if i != tid])
        return await _state(session)
    await integrations.save_admins([*integrations.panel_admins(), {"id": tid, "at": integrations.now_iso(), "by": me.id}])
    return await _state(session)


@router.delete("/admins/{telegram_id}", response_model=Integrations)
async def remove_admin(telegram_id: int, me: AdminUser, session: SessionDep):
    if telegram_id not in settings.admin_telegram_id_list:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bunday admin yo'q")
    if me.telegram_id == telegram_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "O'zingizni adminlikdan olib tashlay olmaysiz")
    if len(settings.admin_telegram_id_list) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Kamida bitta admin qolishi kerak")
    panel = integrations.panel_admins()
    if any(int(a["id"]) == telegram_id for a in panel):
        await integrations.save_admins([a for a in panel if int(a["id"]) != telegram_id])
    else:  # .env dagi admin — o'chirilganlar ro'yxatiga
        await integrations.save_removed([*integrations.removed_admins(), telegram_id])
    if integrations.support().get("id") == telegram_id:
        await integrations.save_support(None)  # yordam standart (@Servisaiuz) ga qaytadi
    return await _state(session)


@router.put("/admins/{telegram_id}/support", response_model=Integrations)
async def set_support(telegram_id: int, _: AdminUser, session: SessionDep):
    """Sayt pastidagi va botdagi «Yordam / Admin» havolasi shu adminga olib boradi."""
    if telegram_id not in settings.admin_telegram_id_list:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bunday admin yo'q")
    user = await session.scalar(select(User).where(User.telegram_id == telegram_id))
    if user is None or not user.telegram_username:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Bu adminning Telegram username'i yo'q (yoki u botga kirmagan) — havola ishlamaydi. "
            "Telegram sozlamalarida username qo'yib, botga /start bossin.",
        )
    await integrations.save_support({"id": telegram_id, "username": user.telegram_username})
    return await _state(session)


@router.delete("/support", response_model=Integrations)
async def reset_support(_: AdminUser, session: SessionDep):
    await integrations.save_support(None)
    return await _state(session)


# ───────────── Bot ─────────────


@router.put("/bot", response_model=Integrations)
async def set_bot(data: BotToken, _: AdminUser, session: SessionDep):
    token = data.token.strip()
    if not re.fullmatch(r"\d{5,15}:[A-Za-z0-9_-]{30,60}", token):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Token formati noto'g'ri (masalan 123456:ABC…) — @BotFather dan oling")
    me = await integrations.tg("getMe", token=token)
    if not me.get("ok"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Telegram tokenni qabul qilmadi: {me.get('description')}")
    await integrations.set_field("telegram_bot_username", me["result"]["username"])
    await integrations.set_field("telegram_bot_token", token)
    return await _state(session)


@router.delete("/bot", response_model=Integrations)
async def reset_bot(_: AdminUser, session: SessionDep):
    if not integrations.ENV["telegram_bot_token"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, ".env da bot tokeni yo'q — avval yangisini kiriting")
    await integrations.set_field("telegram_bot_username", None)
    await integrations.set_field("telegram_bot_token", None)
    return await _state(session)


# ───────────── Guruhlar ─────────────


def _norm_chat(raw: str) -> str:
    raw = raw.strip()
    m = re.fullmatch(r"(?:https?://)?t(?:elegram)?\.me/([A-Za-z0-9_]{4,})/?", raw)
    if m:
        return "@" + m[1]
    if re.fullmatch(r"-?\d{5,20}", raw):
        return raw
    return "@" + raw.lstrip("@")


@router.post("/groups", response_model=Integrations)
async def add_group(data: AddGroup, _: AdminUser, session: SessionDep):
    info = await integrations.chat_info(_norm_chat(data.chat))
    if info["title"] is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Guruh topilmadi: {info['error']}. Botni avval guruhga qo'shing.")
    if any(g["chat"] == info["chat"] for g in integrations.groups()):
        raise HTTPException(status.HTTP_409_CONFLICT, "Bu guruh allaqachon qo'shilgan")
    item = {**info, "purposes": list(dict.fromkeys(data.purposes)), "at": integrations.now_iso()}
    await integrations.save_groups([*integrations.groups(), item])
    return await _state(session)


@router.patch("/groups/{chat}", response_model=Integrations)
async def update_group(chat: str, data: GroupUpdate, _: AdminUser, session: SessionDep):
    items = integrations.groups()
    if not any(g["chat"] == chat for g in items):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Guruh topilmadi")
    purposes = list(dict.fromkeys(data.purposes))
    await integrations.save_groups([{**g, "purposes": purposes} if g["chat"] == chat else g for g in items])
    return await _state(session)


@router.delete("/groups/{chat}", response_model=Integrations)
async def remove_group(chat: str, _: AdminUser, session: SessionDep):
    await integrations.save_groups([g for g in integrations.groups() if g["chat"] != chat])
    return await _state(session)


# ───────────── API kalitlar va boshqalar ─────────────


def _field(key: str) -> str:
    if key not in KEYS and key not in OTHER:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bunday sozlama yo'q")
    return key


@router.put("/keys/{key}", response_model=Integrations)
async def set_key(key: str, data: KeyValue, _: AdminUser, session: SessionDep):
    value = data.value.strip()
    if key == "fragment_cookies":
        import json

        try:
            json.loads(value)
        except ValueError:
            if "=" not in value:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cookies JSON yoki «nomi=qiymat; …» ko'rinishida bo'lishi kerak")
    await integrations.set_field(_field(key), value)
    return await _state(session)


@router.delete("/keys/{key}", response_model=Integrations)
async def reset_key(key: str, _: AdminUser, session: SessionDep):
    await integrations.set_field(_field(key), None)
    return await _state(session)


@router.post("/keys/{key}/check", response_model=KeyCheck)
async def check_key(key: str, _: AdminUser):
    _field(key)
    if key == "canboso_api_key":
        if not canboso.enabled():
            return KeyCheck(ok=False, text="Kalit kiritilmagan")
        bal = await canboso.fetch_balance()
        return KeyCheck(ok=bal is not None, text=f"Ulandi · balans ${bal:.2f}" if bal is not None else "Canboso javob bermadi — kalit noto'g'ri bo'lishi mumkin")
    if key == "moonum_api_key":
        if not moonum.enabled():
            return KeyCheck(ok=False, text="Kalit kiritilmagan")
        bal = await moonum.fetch_balance()
        return KeyCheck(ok=bal is not None, text=f"Ulandi · balans ${bal:.2f}" if bal is not None else "Moonum javob bermadi — kalit noto'g'ri bo'lishi mumkin")
    if key.startswith("fragment_"):
        if not fragment.enabled():
            return KeyCheck(ok=False, text="Fragment to'liq sozlanmagan (API kalit, cookies va .env dagi FRAGMENT_SEED kerak)")
        w = await fragment.wallet()
        return KeyCheck(ok=w is not None, text=f"Hamyon: {w[0]:.2f} TON" if w else "Hamyonga ulanib bo'lmadi")
    value = getattr(settings, key)
    return KeyCheck(ok=bool(value), text="Kiritilgan" if value else "Kiritilmagan")


@router.put("/sections/{section}", response_model=Integrations)
async def toggle_section(section: Literal["canboso", "moonum", "fragment"], data: SectionToggle, _: AdminUser, session: SessionDep):
    """API (bo'lim)ni yoqish/o'chirish: o'chirilsa mahsulotlari saytda, botda va guruh e'lonlarida chiqmaydi, xarid bloklanadi."""
    await app_settings.put(f"enabled:{section}", "1" if data.enabled else "0")
    return await _state(session)


@router.put("/usd-rate", response_model=Integrations)
async def set_usd_rate(data: UsdRate, _: AdminUser, session: SessionDep):
    await app_settings.put("usd_rate", data.value.strip().replace(",", "."))
    return await _state(session)
