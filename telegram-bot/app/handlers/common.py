"""Bosh menyu, kabinet, buyurtmalar, yordam."""

from datetime import datetime

from aiogram import F, Router
from aiogram.filters import Command, CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, Message

from .. import db, pricing
from ..config import is_admin
from ..services import order_admin_kb, order_text
from ..ui import BRAND, LINE, STATUS, b, esc, grid, kb, nav, pager

router = Router(name="common")

PAGE = 8


async def home_view(user) -> tuple[str, object]:
    bal = await db.balance(user.id)
    text = (
        f"✨ <b>{BRAND}</b>\n{LINE}\n"
        "🤖 AI obunalar · ⭐️ Telegram Stars va Premium · 📱 Telegram raqamlar\n"
        "⚡ Avtomatik yetkazib berish — 24/7\n\n"
        f"👤 <b>{esc(user.first_name)}</b>\n"
        f"💰 Balans: <b>{pricing.fmt(bal)}</b>\n{LINE}\n"
        "👇 Bo'limni tanlang:"
    )
    rows = [
        [b("🛍 AI va obunalar", "shop", style="primary")],
        [b("⭐️ Stars va Premium", "stars", style="primary"), b("📱 Telegram raqamlar", "num", style="primary")],
        [b("💳 Hisobni to'ldirish", "topup", style="success"), b("👤 Kabinet", "me")],
        [b("📦 Buyurtmalarim", "orders:0"), b("🆘 Yordam", "help")],
    ]
    if is_admin(user.id):
        rows.append([b("👑 Admin panel", "adm", style="danger")])
    return text, kb(*rows)


@router.message(CommandStart())
async def start(message: Message, state: FSMContext):
    await state.clear()
    text, markup = await home_view(message.from_user)
    await message.answer(text, reply_markup=markup)


@router.message(Command("menu"))
async def menu_cmd(message: Message, state: FSMContext):
    await start(message, state)


@router.callback_query(F.data == "home")
async def home(call: CallbackQuery, state: FSMContext):
    await state.clear()
    text, markup = await home_view(call.from_user)
    await edit(call, text, markup)


@router.callback_query(F.data == "noop")
async def noop(call: CallbackQuery):
    await call.answer()


async def edit(call: CallbackQuery, text: str, markup=None) -> None:
    """Xabarni tahrirlaydi; rasm bo'lsa yoki tahrirlab bo'lmasa — yangisini yuboradi."""
    await call.answer()
    try:
        if call.message.photo:
            raise ValueError
        await call.message.edit_text(text, reply_markup=markup, disable_web_page_preview=True)
    except Exception:  # noqa: BLE001 — "message is not modified" va h.k.
        try:
            await call.message.answer(text, reply_markup=markup, disable_web_page_preview=True)
        except Exception:  # noqa: BLE001
            pass


@router.callback_query(F.data == "me")
async def cabinet(call: CallbackQuery):
    u = await db.get_user(call.from_user.id)
    stats = await db.fetchone(
        "SELECT COUNT(*) n, COALESCE(SUM(price), 0) s FROM orders WHERE user_id = ? AND status != ?",
        call.from_user.id, db.CANCELLED,
    )
    joined = datetime.fromtimestamp(u["created_at"]).strftime("%d.%m.%Y")
    text = (
        f"👤 <b>Shaxsiy kabinet</b>\n{LINE}\n"
        f"🆔 ID: <code>{call.from_user.id}</code>\n"
        f"🙍 Ism: {esc(call.from_user.full_name)}\n"
        f"📅 A'zo bo'lgan: {joined}\n\n"
        f"💰 Balans: <b>{pricing.fmt(u['balance'])}</b>\n"
        f"🛒 Xaridlar: <b>{stats['n']}</b> ta\n"
        f"💸 Jami sarflangan: <b>{pricing.fmt(stats['s'])}</b>"
    )
    await edit(call, text, kb([b("💳 Hisobni to'ldirish", "topup", style="success")], [b("📦 Buyurtmalarim", "orders:0")], nav()))


@router.callback_query(F.data.startswith("orders:"))
async def orders(call: CallbackQuery):
    page = int(call.data.split(":")[1])
    total = await db.scalar("SELECT COUNT(*) FROM orders WHERE user_id = ?", call.from_user.id)
    if not total:
        return await edit(
            call,
            f"📦 <b>Buyurtmalarim</b>\n{LINE}\nHali xarid qilmagansiz.\n\n🛍 Do'kondan birinchi xaridingizni qiling!",
            kb([b("🛍 Do'konga o'tish", "shop", style="primary")], nav()),
        )
    pages = (total + PAGE - 1) // PAGE
    page = max(0, min(page, pages - 1))
    rows = await db.fetchall(
        "SELECT id, title, price, status FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?",
        call.from_user.id, PAGE, page * PAGE,
    )
    buttons = [[b(f"{STATUS.get(r['status'], '•')[:1]} #{r['id']} · {r['title'][:28]}", f"ord:{r['id']}")] for r in rows]
    await edit(
        call,
        f"📦 <b>Buyurtmalarim</b> — {total} ta\n{LINE}\nBatafsil ko'rish uchun tanlang 👇",
        kb(*buttons, pager("orders", page, pages), nav()),
    )


@router.callback_query(F.data.startswith("ord:"))
async def order_view(call: CallbackQuery):
    order = await db.get_order(int(call.data.split(":")[1]))
    admin = is_admin(call.from_user.id)
    if order is None or (order["user_id"] != call.from_user.id and not admin):
        return await call.answer("Buyurtma topilmadi", show_alert=True)
    rows = []
    if order["status"] == db.WAIT_CODE:
        rows.append([b("🔄 Kodni tekshirish", f"code:{order['id']}", style="primary")])
    if admin and order["status"] not in (db.CANCELLED, db.COMPLETED):
        rows += order_admin_kb(order["id"]).inline_keyboard
    rows.append(nav("orders:0"))
    await edit(call, order_text(order, admin=admin), kb(*rows))


@router.callback_query(F.data == "help")
async def help_(call: CallbackQuery):
    support = await db.get_setting("support")
    text = (
        f"🆘 <b>Yordam</b>\n{LINE}\n"
        "<b>Qanday xarid qilaman?</b>\n"
        "1️⃣ 💳 Hisobni to'ldiring (karta orqali, chek yuborasiz)\n"
        "2️⃣ 🛍 Kerakli mahsulotni tanlang\n"
        "3️⃣ ✅ «Sotib olish» ni bosing — mahsulot shu zahoti keladi\n\n"
        "<b>Telegram raqam</b>: raqamni oling, Telegramga kiriting — kirish kodi botga avtomatik keladi.\n"
        "<b>Stars / Premium</b>: @username yozasiz — bir necha soniyada o'sha akkauntga tushadi.\n\n"
        "❗️ Mahsulot berilmasa, pul hisobingizga avtomatik qaytadi."
    )
    rows = []
    if support:
        rows.append([b("💬 Operator bilan bog'lanish", url=f"https://t.me/{support.lstrip('@')}", style="primary")])
    rows.append(nav())
    await edit(call, text, kb(*rows))


__all__ = ["router", "edit", "home_view", "grid"]
