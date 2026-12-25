"""Premium emojilarni sozlash (faqat admin): /sozlash, /emoji, /emoji_test, /emoji_tozala."""

import re

from aiogram import F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import Command
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy import select

from .. import bot_text
from ..database import SessionLocal
from ..models import Product
from .admin import AdminOnly
from .states import Admin
from .ui import LINE, b, esc, kb, nav, show

router = Router(name="emoji")
router.message.filter(AdminOnly())
router.callback_query.filter(AdminOnly())


async def _keys() -> list[str]:
    """Umumiy belgilar, keyin hozir sotuvda bor brendlar."""
    async with SessionLocal() as session:
        brands = set((await session.scalars(select(Product.brand).where(Product.is_active, Product.brand.is_not(None)).distinct())).all())
    return [*bot_text.GENERIC, *sorted(k for k, name in bot_text.BRANDS.items() if name in brands)]


def custom_emojis(message: Message) -> list[tuple[str, dict]]:
    """Xabardagi har bir premium emoji: (oldidagi so'z, {"id", "alt"})."""
    raw = (message.text or message.caption or "").encode("utf-16-le")
    out, prev = [], 0
    for ent in message.entities or message.caption_entities or []:
        if ent.type != "custom_emoji":
            continue
        before = raw[prev * 2 : ent.offset * 2].decode("utf-16-le", "ignore")
        prev = ent.offset + ent.length
        alt = raw[ent.offset * 2 : prev * 2].decode("utf-16-le", "ignore")
        words = re.findall(r"[A-Za-z0-9_]+", before)
        out.append((words[-1].lower() if words else "", {"id": ent.custom_emoji_id, "alt": alt}))
    return out


# ───────────── /sozlash — ketma-ket ─────────────


async def _ask(target: Message | CallbackQuery, state: FSMContext, keys: list[str], i: int) -> None:
    if i >= len(keys):
        await state.clear()
        saved = len(await bot_text.emoji_ids())
        return await show(target, f"✅ <b>Tayyor!</b> Saqlangan premium emojilar: {saved} ta.\nTekshirish: /emoji_test", kb([b("👑 Admin panel", "adm")]))
    await state.set_state(Admin.emoji)
    await state.update_data(keys=keys, i=i)
    key = keys[i]
    have = " (hozir bor, almashtirish mumkin)" if key in await bot_text.emoji_ids() else ""
    text = (
        f"{i + 1}/{len(keys)}. <b>{esc(bot_text.title_of(key))}</b> uchun premium emojini yuboring{have}.\n"
        f"Oddiy varianti: {bot_text.plain_of(key)}\n\n/skip — o'tkazib yuborish, /stop — tugatish"
    )
    await show(target, text, kb([b("➡️ O'tkazish", "em_skip"), b("✅ Tugatish", "em_stop", style="success")]))


@router.message(Command("sozlash"))
@router.callback_query(F.data == "em_setup")
async def setup(target: Message | CallbackQuery, state: FSMContext):
    await _ask(target, state, await _keys(), 0)


@router.message(Admin.emoji, Command("skip"))
@router.callback_query(Admin.emoji, F.data == "em_skip")
async def skip(target: Message | CallbackQuery, state: FSMContext):
    data = await state.get_data()
    await _ask(target, state, data["keys"], data["i"] + 1)


@router.message(Admin.emoji, Command("stop"))
@router.callback_query(Admin.emoji, F.data == "em_stop")
async def stop(target: Message | CallbackQuery, state: FSMContext):
    await _ask(target, state, [], 0)


@router.message(Admin.emoji, ~F.text.startswith("/"))
async def got_emoji(message: Message, state: FSMContext):
    found = custom_emojis(message)
    if not found:
        return await message.answer("❗️ Bu premium emoji emas. Premium emoji yuboring yoki /skip bosing.")
    data = await state.get_data()
    await bot_text.save_emoji({**await bot_text.emoji_ids(), data["keys"][data["i"]]: found[0][1]})
    await _ask(message, state, data["keys"], data["i"] + 1)


# ───────────── /emoji — ro'yxat yoki bittalab ─────────────


@router.message(Command("emoji"))
@router.callback_query(F.data == "em_list")
async def emoji_list(target: Message | CallbackQuery, state: FSMContext):
    await state.clear()
    keys, ids = await _keys(), await bot_text.emoji_ids()
    found = custom_emojis(target) if isinstance(target, Message) else []
    if found:
        known = {*bot_text.GENERIC, *bot_text.BRANDS}
        good = {word: item for word, item in found if word in known}
        bad = [word or "?" for word, _ in found if word not in known]
        if good:
            await bot_text.save_emoji({**ids, **good})
        text = f"✅ Saqlandi: {', '.join(good) or '—'}" + (f"\n❗️ Noma'lum kalit: {esc(', '.join(bad))}. Kalitlar ro'yxati: /emoji" if bad else "")
        return await target.answer(text)
    rows = []
    for k in keys:
        item = ids.get(k)
        mark = f'<tg-emoji emoji-id="{item["id"]}">{item.get("alt") or bot_text.plain_of(k)}</tg-emoji>' if item else bot_text.plain_of(k)
        rows.append(f"{mark} <code>{k}</code> — {esc(bot_text.title_of(k))}{'' if item else ' (oddiy)'}")
    text = (
        f"✨ <b>Premium emojilar</b>: {sum(k in ids for k in keys)}/{len(keys)}\n{LINE}\n"
        "Bittalab: <code>/emoji capcut</code> va yoniga premium emoji. Bir xabarda bir nechta ham bo'ladi.\n\n" + "\n".join(rows)
    )
    markup = kb([b("⚙️ Ketma-ket sozlash", "em_setup", style="primary"), b("🔎 Tekshirish", "em_test")], nav("adm"))
    try:
        await show(target, text, markup)
    except TelegramBadRequest:  # Telegram premium emojini qabul qilmadi
        await show(target, re.sub(r"</?tg-emoji[^>]*>", "", text), markup)


@router.message(Command("emoji_tozala"))
async def clear(message: Message):
    await bot_text.save_emoji({})
    await message.answer("🗑 Premium emojilar o'chirildi. Bot oddiy emojilar bilan ishlaydi.")


@router.message(Command("emoji_test"))
@router.callback_query(F.data == "em_test")
async def test(target: Message | CallbackQuery):
    message = target.message if isinstance(target, CallbackQuery) else target
    if isinstance(target, CallbackQuery):
        await target.answer()
    ids = await bot_text.emoji_ids()
    if not ids:
        return await message.answer("Hali premium emoji saqlanmagan. /sozlash bilan boshlang.")
    bot_text.premium_reset()
    text = "Test: " + " ".join(f'<tg-emoji emoji-id="{v["id"]}">{v.get("alt") or bot_text.plain_of(k)}</tg-emoji>' for k, v in list(ids.items())[:90])
    first = next(iter(ids.values()))
    markup = InlineKeyboardMarkup(inline_keyboard=[[InlineKeyboardButton(text="Ikonka testi", callback_data="noop", icon_custom_emoji_id=first["id"])]])
    try:
        sent = await message.answer(text, reply_markup=markup)
    except TelegramBadRequest as ex:
        return await message.answer(
            f"❌ Telegram premium emojini rad etdi: {esc(ex.message)}\n\nBot egasining (@BotFather'da botni ochgan akkaunt) "
            "Telegram Premium obunasi faolmi, tekshiring. Hozircha bot oddiy emojilar bilan ishlaydi."
        )
    if any(e.type == "custom_emoji" for e in sent.entities or []):
        await message.answer("✅ Premium emojilar ishlayapti")
    else:  # Telegram xatosiz oddiy emojiga aylantirib yuborgan
        await message.answer("⚠️ Xabar bordi, lekin Telegram emojilarni oddiyga aylantirdi. Bot egasida Telegram Premium faolmi, tekshiring.")
