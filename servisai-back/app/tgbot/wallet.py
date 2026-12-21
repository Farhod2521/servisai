"""Hisobni to'ldirish: summa → karta → chek → admin tasdiqlaydi (sayt bilan bir xil topups mantig'i)."""

import re
from io import BytesIO

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, Message
from sqlalchemy import select

from .. import app_settings
from ..config import settings
from .. import integrations
from ..database import SessionLocal
from ..models import TopUp
from ..topups import MAX_RECEIPT_SIZE, TopUpError, check_amount, submit_topup, topup_enabled
from .states import TopUpFlow
from .ui import LINE, b, cancel_kb, esc, get_user, grid, kb, nav, show, som

router = Router(name="wallet")

AMOUNTS = [20_000, 50_000, 100_000, 200_000, 300_000, 500_000]
TOPUP_STATUS = {"pending": "⏳ tekshirilmoqda", "approved": "✅ tasdiqlandi", "rejected": "❌ rad etildi"}


async def card() -> tuple[str, str]:
    number = await app_settings.get("card_number") or settings.payment_card_number
    holder = await app_settings.get("card_holder") or settings.payment_card_holder
    return number, holder


@router.callback_query(F.data.in_({"topup", "m:wallet"}) | F.data.regexp(r"^topup:\d+$"))
async def topup(call: CallbackQuery, state: FSMContext):
    await state.clear()
    number, _ = await card()
    if not topup_enabled() or not number:
        return await show(
            call, "💳 To'lov qabul qilish hozircha sozlanmagan.\nOperator bilan bog'laning.",
            kb([b("💬 Operator", url=integrations.support_url())], nav()),
        )
    if call.data.startswith("topup:") and call.data[6:].isdigit():
        need = max(int(call.data[6:]), settings.topup_min_amount)
        step = 1000
        return await ask_receipt(call, state, -(-need // step) * step)
    async with SessionLocal() as session:
        user = await get_user(session, call.from_user)
        last = (
            await session.scalars(select(TopUp).where(TopUp.user_id == user.id).order_by(TopUp.created_at.desc()).limit(3))
        ).all()
    text = f"💳 <b>Hisobni to'ldirish</b>\n{LINE}\n💰 Hozirgi balans: <b>{som(user.balance)}</b>\n"
    if last:
        text += "\n<b>Oxirgi to'lovlar:</b>\n" + "\n".join(f"• {som(t.amount)} — {TOPUP_STATUS[t.status.value]}" for t in last) + "\n"
    text += "\n👇 Summani tanlang yoki o'zingiz yozib yuboring:"
    await state.set_state(TopUpFlow.amount)
    await show(call, text, kb(*grid([b(f"💵 {som(a)}", f"ta:{a}") for a in AMOUNTS], 2), nav()))


@router.message(TopUpFlow.amount, F.text)
async def topup_amount(message: Message, state: FSMContext):
    digits = re.sub(r"\D", "", message.text)
    try:
        amount = int(digits)
        check_amount(amount)
    except ValueError:
        return await message.answer("❗️ Summani raqamda yozing, masalan <code>150000</code>", reply_markup=cancel_kb())
    except TopUpError as e:
        return await message.answer(f"❗️ {esc(e.message)}", reply_markup=cancel_kb())
    await ask_receipt(message, state, amount)


@router.callback_query(F.data.startswith(("ta:", "t:")))
async def topup_pick(call: CallbackQuery, state: FSMContext):
    raw = call.data.split(":")[1]
    if not raw.isdigit():
        await state.set_state(TopUpFlow.amount)
        return await show(call, "✍️ Summani yozing (so'mda), masalan <code>150000</code>", cancel_kb("topup"))
    await ask_receipt(call, state, int(raw))


async def ask_receipt(target, state: FSMContext, amount: int):
    number, holder = await card()
    await state.set_state(TopUpFlow.receipt)
    await state.update_data(amount=amount)
    text = (
        f"💳 <b>To'lov</b>\n{LINE}\n"
        f"Quyidagi kartaga <b>{som(amount)}</b> o'tkazing:\n\n"
        f"💳 <code>{esc(number)}</code>\n" + (f"👤 {esc(holder)}\n" if holder else "")
        + "\n📸 So'ng to'lov <b>chekini</b> (skrinshot yoki PDF) shu yerga yuboring.\n"
        "⏱ Admin odatda 5–15 daqiqada tasdiqlaydi."
    )
    markup = kb([b("📋 Karta raqamini nusxalash", copy=re.sub(r"\s", "", number))], [b("✖️ Bekor qilish", "home", style="danger")])
    await show(target, text, markup)


@router.message(TopUpFlow.receipt, F.photo | F.document)
async def receipt(message: Message, state: FSMContext):
    amount = (await state.get_data()).get("amount")
    if message.photo:
        file_id, content_type, size = message.photo[-1].file_id, "image/jpeg", message.photo[-1].file_size
    else:
        file_id, content_type, size = message.document.file_id, message.document.mime_type, message.document.file_size
    if size and size > MAX_RECEIPT_SIZE:
        return await message.answer("⚠️ Chek hajmi 10 MB dan oshmasligi kerak.")
    buffer = await message.bot.download(file_id, destination=BytesIO())
    async with SessionLocal() as session:
        user = await get_user(session, message.from_user)
        try:
            topup_row = await submit_topup(session, user, amount, buffer.getvalue(), content_type)
        except TopUpError as e:
            return await message.answer(f"⚠️ {esc(e.message)}")
    await state.clear()
    await message.answer(
        f"✅ <b>Chek qabul qilindi!</b>\n\n🧾 So'rov #{topup_row.id} · {som(amount)}\n"
        "Admin tasdiqlashi bilan balansingizga tushadi va shu yerga xabar keladi.",
        reply_markup=kb(nav()),
    )


@router.message(TopUpFlow.receipt)
async def receipt_wrong(message: Message):
    await message.answer("📸 Iltimos, to'lov chekini <b>rasm</b> yoki PDF ko'rinishida yuboring.", reply_markup=cancel_kb())
