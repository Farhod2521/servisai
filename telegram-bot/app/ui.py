"""Tugmalar va umumiy matnlar. style: "primary" (ko'k), "success" (yashil), "danger" (qizil)."""

import html

from aiogram.types import CopyTextButton, InlineKeyboardButton, InlineKeyboardMarkup

LINE = "━━━━━━━━━━━━━━━━━━"
BRAND = "ServisAI Market"


def b(text: str, cb: str | None = None, *, style: str | None = None, url: str | None = None, copy: str | None = None):
    kw: dict = {"text": text}
    if style:
        kw["style"] = style
    if url:
        kw["url"] = url
    elif copy:
        kw["copy_text"] = CopyTextButton(text=copy)
    else:
        kw["callback_data"] = cb
    return InlineKeyboardButton(**kw)


def kb(*rows) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(inline_keyboard=[list(r) for r in rows if r])


def grid(buttons: list, cols: int = 2) -> list[list]:
    return [buttons[i : i + cols] for i in range(0, len(buttons), cols)]


def nav(back: str | None = None) -> list:
    row = []
    if back:
        row.append(b("⬅️ Orqaga", back))
    row.append(b("🏠 Bosh menyu", "home"))
    return row


def pager(prefix: str, page: int, pages: int) -> list:
    if pages <= 1:
        return []
    return [
        b("◀️", f"{prefix}:{page - 1}" if page > 0 else "noop"),
        b(f"· {page + 1} / {pages} ·", "noop"),
        b("▶️", f"{prefix}:{page + 1}" if page < pages - 1 else "noop"),
    ]


def esc(text) -> str:
    return html.escape(str(text or ""))


def cancel_kb(back: str = "home") -> InlineKeyboardMarkup:
    return kb([b("✖️ Bekor qilish", back, style="danger")])


STATUS = {
    "processing": "⏳ Bajarilmoqda",
    "wait_code": "📨 Kod kutilmoqda",
    "completed": "✅ Bajarildi",
    "cancelled": "↩️ Bekor qilindi (pul qaytarildi)",
    "review": "🔍 Operator tekshirmoqda",
}
