"""Tugmalar, ikonkalar va umumiy yordamchilar. style: "primary" (ko'k), "success" (yashil), "danger" (qizil)."""

import html

from aiogram.types import CallbackQuery, CopyTextButton, InlineKeyboardButton, InlineKeyboardMarkup, Message
from aiogram.types import User as TgUser
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..accounts import upsert_telegram_user
from ..config import settings
from ..models import OrderStatus, User
from ..notify import format_price
from ..referrals import notify_referral

LINE = "━━━━━━━━━━━━━━━━━━"
BRAND = "ServisAI"
SUPPORT_URL = "https://t.me/Servisaiuz"

STATUS = {
    OrderStatus.pending: "⏳ To'lov kutilmoqda",
    OrderStatus.paid: "⏳ Bajarilmoqda",
    OrderStatus.processing: "⚙️ Faollashtirilmoqda",
    OrderStatus.completed: "✅ Bajarildi",
    OrderStatus.cancelled: "↩️ Bekor qilindi",
}

# Brend ikonkalari (sayt brendlari bilan bir xil nomlar)
ICONS = {
    "ChatGPT": "🤖", "Codex": "👨‍💻", "Claude": "🧠", "Gemini": "✨", "Grok": "⚡", "Perplexity": "🔎", "DeepSeek": "🐋",
    "Qwen": "🌀", "Cursor": "🖱", "n8n": "🔗", "Copilot": "🛩", "GitHub Copilot": "🛩", "Lovable": "💜", "Replit": "🧑‍💻",
    "Kling": "🎥", "Higgsfield": "🎬", "Runway": "🎞", "Seedance": "🌱", "Google VEO": "📽", "OpenArt": "🖼",
    "Freepik": "🖼", "Midjourney": "🖼", "Leonardo AI": "🖼", "ElevenLabs": "🎙", "Suno": "🎵", "MiniMax": "🎧",
    "CapCut": "✂️", "Canva": "🎨", "Adobe": "🅰️", "Figma": "🎯", "Gamma": "📑", "Notion": "📝",
    "Microsoft 365": "📊", "Windows": "🪟", "Zoom": "📹", "Duolingo": "🦉", "Kaspersky": "🛡", "Netflix": "🎬",
    "Autodesk": "📐", "Spotify": "🎧", "YouTube": "▶️", "VPN": "🛡", "JetBrains": "🧩", "Picsart": "🪄",
    "Telegram Stars": "⭐️", "Telegram Premium": "💎",
}


def icon(brand: str | None) -> str:
    return ICONS.get(brand or "", "✨")


def b(text: str, cb: str | None = None, *, style: str | None = None, url: str | None = None, copy: str | None = None):
    kw: dict = {"text": text}
    if style:
        kw["style"] = style
    if url:
        kw["url"] = url
    elif copy:
        kw["copy_text"] = CopyTextButton(text=copy)
    else:
        kw["callback_data"] = cb if cb and len(cb.encode()) <= 64 else "noop"
    return InlineKeyboardButton(**kw)


def kb(*rows) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[list(r) for r in rows if r])


def grid(buttons: list, cols: int = 2) -> list[list]:
    return [buttons[i : i + cols] for i in range(0, len(buttons), cols)]


def nav(back: str | None = None) -> list:
    row = [b("⬅️ Orqaga", back)] if back else []
    return row + [b("🏠 Bosh menyu", "home")]


def pager(prefix: str, page: int, pages: int) -> list:
    if pages <= 1:
        return []
    return [
        b("◀️", f"{prefix}:{page - 1}" if page > 0 else "noop"),
        b(f"· {page + 1} / {pages} ·", "noop"),
        b("▶️", f"{prefix}:{page + 1}" if page < pages - 1 else "noop"),
    ]


def cancel_kb(back: str = "home") -> InlineKeyboardMarkup:
    return kb([b("✖️ Bekor qilish", back, style="danger")])


def esc(text) -> str:
    return html.escape(str(text or ""))


def som(n: int | float) -> str:
    return f"{format_price(int(n))} so'm"


def short(text: str, limit: int = 34) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def site_url(path: str = "/") -> str | None:
    url = settings.frontend_url.rstrip("/") + path
    return None if url.startswith(("http://localhost", "http://127.")) else url


def is_admin(tg_id: int) -> bool:
    return tg_id in settings.admin_telegram_id_list or str(tg_id) in settings.admin_chat_ids


async def get_user(session: AsyncSession, tg: TgUser, ref_code: str | None = None) -> User:
    """Bot foydalanuvchisi (sayt bilan bitta hisob). Yo'q bo'lsa yaratiladi."""
    user = await session.scalar(select(User).where(User.telegram_id == tg.id))
    if user is None:
        user = await upsert_telegram_user(
            session, telegram_id=tg.id, first_name=tg.first_name, last_name=tg.last_name, username=tg.username, ref_code=ref_code
        )
        await session.commit()
        await notify_referral(user)
    elif tg.username != user.telegram_username:
        user.telegram_username = tg.username
        await session.commit()
    return user


async def show(target: Message | CallbackQuery, text: str, markup: InlineKeyboardMarkup | None = None) -> None:
    """Tugma bosilganda xabarni joyida yangilaydi, aks holda yangi xabar yuboradi."""
    if isinstance(target, CallbackQuery):
        try:
            await target.answer()
        except Exception:  # noqa: BLE001 — eski so'rov
            pass
        try:
            if target.message.photo or target.message.document:
                raise ValueError
            await target.message.edit_text(text, reply_markup=markup, disable_web_page_preview=True)
            return
        except Exception as ex:  # noqa: BLE001 — rasm yoki juda eski xabar: yangisini yuboramiz
            if "not modified" in str(ex):
                return
            await target.message.answer(text, reply_markup=markup, disable_web_page_preview=True)
            return
    await target.answer(text, reply_markup=markup, disable_web_page_preview=True)
