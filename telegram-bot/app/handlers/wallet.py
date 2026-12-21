"""Hisobni to'ldirish: summa → karta → chek → admin tasdiqlaydi."""

import re

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, Message

from .. import db, pricing
from ..states import Topup
from ..ui import LINE, b, cancel_kb, esc, grid, kb, nav
from .common import edit

router = Router(name="wallet")

AMOUNTS = [20_000, 50_000, 100_000, 200_000, 300_000, 500_000]


@router.callback_query(F.data.startswith("topup"))
async def topup(call: CallbackQuery, state: FSMContext):
    await state.clear()
    if not await db.get_setting("card_number"):
        support = await db.get_setting("support")
        rows = [[b("💬 Operator", url=f"https://t.me/{support.lstrip('@')}")]] if support else []
        return await edit(call, "💳 To'lov qabul qilish hali sozlanmagan.\nOperator bilan bog'laning.", kb(*rows, nav()))
    if ":" in call.data:
        need = int(call.data.split(":")[1])
        minimum = int(await db.get_float("topup_min"))
        return await show_card(call, state, max(pricing.round_uzs(need), minimum))
    bal = await db.balance(call.from_user.id)
    buttons = [b(f"💵 {pricing.fmt(a)}", f"ta:{a}") for a in AMOUNTS]
    await state.set_state(Topup.amount)
    await edit(
        call,
        f"💳 <b>Hisobni to'ldirish</b>\n{LINE}\n💰 Hozirgi balans: <b>{pricing.fmt(bal)}</b>\n\n"
        "👇 Summani tanlang yoki o'zingiz yozib yuboring:",
        kb(*grid(buttons, 2), nav()),
    )


@router.message(Topup.amount, F.text)
async def topup_amount(message: Message, state: FSMContext):
    digits = re.sub(r"\D", "", message.text)
    minimum = int(await db.get_float("topup_min"))
    if not digits or int(digits) < minimum or int(digits) > 50_000_000:
        return await message.answer(f"❗️ Summani raqamda yozing (kamida {pricing.fmt(minimum)}):", reply_markup=cancel_kb())
    await send_card(message, state, int(digits))


@router.callback_query(F.data.startswith("ta:"))
async def topup_pick(call: CallbackQuery, state: FSMContext):
    await show_card(call, state, int(call.data.split(":")[1]))


async def card_view(amount: int) -> tuple[str, object]:
    number = await db.get_setting("card_number")
    holder = await db.get_setting("card_holder")
    text = (
        f"💳 <b>To'lov</b>\n{LINE}\n"
        f"Quyidagi kartaga <b>{pricing.fmt(amount)}</b> o'tkazing:\n\n"
        f"💳 <code>{esc(number)}</code>\n"
        + (f"👤 {esc(holder)}\n" if holder else "")
        + f"\n📸 So'ng to'lov <b>chekini (skrinshot)</b> shu yerga yuboring.\n"
        "⏱ Admin odatda 5–15 daqiqada tasdiqlaydi."
    )
    markup = kb(
        [b("📋 Karta raqamini nusxalash", copy=re.sub(r"\s", "", number))],
        [b("✖️ Bekor qilish", "home", style="danger")],
    )
    return text, markup


async def show_card(call: CallbackQuery, state: FSMContext, amount: int):
    await state.set_state(Topup.receipt)
    await state.update_data(amount=amount)
    text, markup = await card_view(amount)
    await edit(call, text, markup)


async def send_card(message: Message, state: FSMContext, amount: int):
    await state.set_state(Topup.receipt)
    await state.update_data(amount=amount)
    text, markup = await card_view(amount)
    await message.answer(text, reply_markup=markup)


@router.message(Topup.receipt, F.photo | F.document)
async def receipt(message: Message, state: FSMContext):
    amount = int((await state.get_data())["amount"])
    file_id = message.photo[-1].file_id if message.photo else message.document.file_id
    topup_id = await db.execute(
        "INSERT INTO topups(user_id, amount, photo, created_at) VALUES (?, ?, ?, ?)",
        message.from_user.id, amount, file_id, db.now(), lastrowid=True,
    )
    await state.clear()
    await message.answer(
        f"✅ <b>Chek qabul qilindi!</b>\n\n🧾 So'rov #{topup_id} · {pricing.fmt(amount)}\n"
        "Admin tasdiqlashi bilan balansingizga tushadi va sizga xabar keladi.",
        reply_markup=kb(nav()),
    )
    u = message.from_user
    caption = (
        f"💳 <b>Yangi to'lov #{topup_id}</b>\n{LINE}\n"
        f"👤 {esc(u.full_name)} {('@' + u.username) if u.username else ''}\n🆔 <code>{u.id}</code>\n"
        f"💵 Summa: <b>{pricing.fmt(amount)}</b>"
    )
    markup = kb(
        [b(f"✅ {pricing.fmt(amount)} tasdiqlash", f"tp_ok:{topup_id}", style="success")],
        [b("✏️ Boshqa summa", f"tp_amt:{topup_id}"), b("❌ Rad etish", f"tp_no:{topup_id}", style="danger")],
    )
    from ..config import settings

    for admin_id in settings.admin_ids:
        try:
            if message.photo:
                await message.bot.send_photo(admin_id, file_id, caption=caption, reply_markup=markup)
            else:
                await message.bot.send_document(admin_id, file_id, caption=caption, reply_markup=markup)
        except Exception:  # noqa: BLE001 — rasm bormasa, matnni yuboramiz
            try:
                await message.bot.send_message(admin_id, caption, reply_markup=markup)
            except Exception:  # noqa: BLE001
                pass


@router.message(Topup.receipt)
async def receipt_wrong(message: Message):
    await message.answer("📸 Iltimos, to'lov chekini <b>rasm</b> ko'rinishida yuboring.", reply_markup=cancel_kb())
