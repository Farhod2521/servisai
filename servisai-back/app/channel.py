"""Telegram guruh/kanalga mahsulot e'lonlari: chiroyli matn + «Sotib olish» tugmasi (botga deep link: /start p_<id>).

Yuborish navbat orqali, xabarlar orasida pauza bilan (Telegram guruhga ~20 xabar/daqiqa cheklovi bor).

app_settings kalitlari:
  channel:chats — "@servisaichat" yoki "-100…, @kanal" (bo'sh — .env dagi TELEGRAM_POST_CHATS)
  channel:auto  — "1": yangi qo'shilgan mahsulotlar avtomatik yuboriladi (Moonum raqamlari bundan mustasno)
  channel:since — avto-yuborish belgisi (ISO vaqt): shundan keyin yaratilgan mahsulotlar yuboriladi
"""

import asyncio
import html
import logging
import re
from datetime import datetime, timezone

import httpx
from sqlalchemy import select

from . import app_settings
from .config import settings
from .database import SessionLocal
from .models import Product
from .notify import duration_label, format_price

log = logging.getLogger("servisai.channel")

PAUSE = 3.5  # soniya, xabarlar orasida
WATCH_EVERY = 60
AUTO_SKIP_SOURCES = {"moonum"}  # yuzlab raqam — guruhni to'ldirib yubormasin
LINE = "━━━━━━━━━━━━━━"
ICONS = {
    "ChatGPT": "🤖", "Codex": "👨‍💻", "Claude": "🧠", "Gemini": "✨", "Grok": "⚡", "Perplexity": "🔎", "DeepSeek": "🐋",
    "Cursor": "🖱", "Copilot": "🛩", "GitHub Copilot": "🛩", "Lovable": "💜", "Replit": "🧑‍💻", "Kling": "🎥",
    "Higgsfield": "🎬", "Runway": "🎞", "Google VEO": "📽", "Freepik": "🖼", "Midjourney": "🖼", "ElevenLabs": "🎙",
    "Suno": "🎵", "CapCut": "✂️", "Canva": "🎨", "Adobe": "🅰️", "Figma": "🎯", "Gamma": "📑", "Notion": "📝",
    "Microsoft 365": "📊", "Netflix": "🎬", "Spotify": "🎧", "YouTube": "▶️", "VPN": "🛡",
    "Telegram Stars": "⭐️", "Telegram Premium": "💎",
}

_queue: asyncio.Queue[tuple[str, bool]] = asyncio.Queue()
stats = {"sent": 0, "failed": 0, "last_error": ""}


def esc(s: str) -> str:
    return html.escape(s or "", quote=False)


async def chats() -> list[str]:
    raw = await app_settings.get("channel:chats", "") or settings.telegram_post_chats
    return [c.strip() for c in re.split(r"[,\s]+", raw) if c.strip()]


async def auto_on() -> bool:
    return await app_settings.get("channel:auto", "0") == "1"


def buy_url(p: Product) -> str | None:
    bot = settings.telegram_bot_username
    return f"https://t.me/{bot}?start=p_{p.id}" if bot else None


def site_url(p: Product) -> str | None:
    base = settings.frontend_url.rstrip("/")
    return None if base.startswith(("http://localhost", "http://127.")) else f"{base}/mahsulotlar/{p.id}"


def post_text(p: Product, *, new: bool = False) -> str:
    icon = "📱" if p.source == "moonum" else ICONS.get(p.brand or "", "✨")
    head = ("🆕 <b>Yangi mahsulot!</b>\n\n" if new else "") + f"{icon} <b>{esc(p.name)}</b>\n{LINE}\n"
    lines = [f for f in (p.features or []) if f.strip()][:5]
    if lines:
        body = "\n".join(f"✅ {esc(f[:110])}" for f in lines)
    else:
        d = re.sub(r"\s+", " ", p.description or "").strip()
        body = esc(d if len(d) <= 280 else d[:280].rsplit(" ", 1)[0] + "…")
    info = []
    if p.durations and p.duration_unit != "item":
        info.append(f"⏳ Muddat: <b>{duration_label(p.durations[0], p.duration_unit)}</b>")
    info.append(f"🚚 Yetkazish: {'⚡ darhol, avtomatik' if p.instant_delivery else esc(p.delivery_time)}")
    if p.stock is not None and 0 < p.stock <= 5:
        info.append(f"🔥 Faqat <b>{p.stock}</b> ta qoldi")
    price = f"<b>{format_price(p.price)} so'm</b>"
    if p.old_price and p.old_price > p.price:
        price = f"<s>{format_price(p.old_price)}</s> → {price} (−{round(100 - p.price * 100 / p.old_price)}%)"
    return f"{head}{body}\n\n" + "\n".join(info) + f"\n\n💰 Narx: {price}\n\n👇 Tugmani bosing — bot orqali darhol xarid qiling"


def post_keyboard(p: Product) -> dict:
    rows = []
    if url := buy_url(p):
        rows.append([{"text": f"🛒 Sotib olish — {format_price(p.price)} so'm", "url": url, "style": "success"}])
    if url := site_url(p):
        rows.append([{"text": "🌐 Saytda ko'rish", "url": url}])
    return {"inline_keyboard": rows}


async def _api(method: str, **payload) -> dict:
    url = f"https://api.telegram.org/bot{settings.telegram_bot_token}/{method}"
    async with httpx.AsyncClient(timeout=15) as client:
        return (await client.post(url, json=payload)).json()


async def send(p: Product, chat: str, *, new: bool = False) -> str | None:
    """Xabar yuboradi; xato bo'lsa matnini qaytaradi."""
    payload = {
        "chat_id": chat, "text": post_text(p, new=new), "parse_mode": "HTML",
        "reply_markup": post_keyboard(p), "link_preview_options": {"is_disabled": True},
    }
    for _ in range(3):
        data = await _api("sendMessage", **payload)
        if data.get("ok"):
            return None
        retry = (data.get("parameters") or {}).get("retry_after")
        if retry:
            await asyncio.sleep(int(retry) + 1)
            continue
        if "style" in str(data.get("description", "")).lower():  # eski Bot API — tugma rangisiz
            for row in payload["reply_markup"]["inline_keyboard"]:
                for btn in row:
                    btn.pop("style", None)
            continue
        return str(data.get("description") or "Noma'lum xato")
    return "Telegram cheklovi (juda ko'p xabar)"


def enqueue(ids: list[str], *, new: bool = False) -> int:
    for pid in ids:
        _queue.put_nowait((pid, new))
    return len(ids)


def pending() -> int:
    return _queue.qsize()


async def run_worker() -> None:
    while True:
        pid, new = await _queue.get()
        try:
            async with SessionLocal() as session:
                p = await session.get(Product, pid)
            if p is None or not p.is_active or p.stock == 0:
                continue
            for chat in await chats():
                err = await send(p, chat, new=new)
                if err:
                    stats["failed"] += 1
                    stats["last_error"] = f"{chat}: {err}"
                    log.warning("Guruhga yuborilmadi (%s, %s): %s", chat, pid, err)
                else:
                    stats["sent"] += 1
                await asyncio.sleep(PAUSE)
        except Exception as e:  # noqa: BLE001
            stats["failed"] += 1
            stats["last_error"] = str(e)
            log.exception("Guruhga yuborishda xato")


async def mark_now() -> None:
    await app_settings.put("channel:since", datetime.now(timezone.utc).isoformat())


async def run_watcher() -> None:
    """Avto rejim: yangi yaratilgan (faol) mahsulotlarni navbatga qo'yadi."""
    while True:
        await asyncio.sleep(WATCH_EVERY)
        try:
            if not await auto_on() or not await chats():
                continue
            raw = await app_settings.get("channel:since", "")
            if not raw:
                await mark_now()
                continue
            since = datetime.fromisoformat(raw)
            async with SessionLocal() as session:
                rows = (await session.scalars(
                    select(Product)
                    .where(Product.created_at > since, Product.is_active, Product.source.not_in(AUTO_SKIP_SOURCES))
                    .order_by(Product.created_at)
                    .limit(30)
                )).all()
            if rows:
                enqueue([p.id for p in rows], new=True)
                await app_settings.put("channel:since", max(p.created_at for p in rows).isoformat())
        except Exception:  # noqa: BLE001
            log.exception("Avto e'lon kuzatuvchisida xato")


async def check(chat: str) -> dict:
    """Bot shu chatda yoza oladimi — admin panel uchun."""
    if not settings.telegram_bot_token:
        return {"chat": chat, "ok": False, "title": None, "type": None, "status": None, "error": "TELEGRAM_BOT_TOKEN yo'q"}
    try:
        info = await _api("getChat", chat_id=chat)
        if not info.get("ok"):
            return {"chat": chat, "ok": False, "title": None, "type": None, "status": None, "error": info.get("description")}
        r = info["result"]
        me = await _api("getMe")
        member = await _api("getChatMember", chat_id=chat, user_id=me["result"]["id"])
        status = (member.get("result") or {}).get("status")
        can = status in ("administrator", "creator") or (status == "member" and r.get("type") != "channel")
        if status == "restricted":
            can = bool((member.get("result") or {}).get("can_send_messages"))
        return {"chat": chat, "ok": can, "title": r.get("title"), "type": r.get("type"), "status": status, "error": None}
    except Exception as e:  # noqa: BLE001
        return {"chat": chat, "ok": False, "title": None, "type": None, "status": None, "error": str(e)}
