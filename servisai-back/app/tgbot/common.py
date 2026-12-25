"""Bosh menyu, saytga kirishni tasdiqlash, kabinet, buyurtmalar, do'st taklif qilish."""

from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from aiogram import F, Router
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, FSInputFile, KeyboardButton, Message, ReplyKeyboardMarkup
from aiogram.types import User as TgUser
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from ..accounts import AccountConflict, upsert_telegram_user
from .. import bot_text
from ..config import settings
from ..database import SessionLocal
from ..models import Order, OrderStatus, TelegramLoginSession, TelegramLoginStatus, User
from ..notify import duration_label
from ..referrals import bot_link, ensure_code, friends_count, grant_rewards, notify_grants, notify_referral
from .states import Buy
from .support import REPLY_KB, ask_language
from .ui import BRAND, LINE, STATUS, b, esc, get_user, is_admin, kb, nav, pager, show, site_url, som

router = Router(name="common")

CONTACT_KEYBOARD = ReplyKeyboardMarkup(
    keyboard=[[KeyboardButton(text="📞 Raqamni yuborish", request_contact=True)]],
    resize_keyboard=True,
    one_time_keyboard=True,
)
PAGE = 8
LOGO = Path(__file__).resolve().parent.parent / "static" / "bot_logo.png"


# ───────────── Bosh menyu ─────────────


def home_markup(tg_id: int):
    site = site_url("/")
    links = ([b("📢 Kanalimiz", url=settings.telegram_channel_url)] if settings.telegram_channel_url else []) + (
        [b("🌐 Saytimiz", url=site)] if site else []
    )
    market = site_url("/mahsulotlar?bolim=fragment")
    rows = [
        [b("🛍 AI va obunalar", "shop", style="primary")],
        [b("⭐️ Stars va Premium", "stars", style="primary"), b("📱 Telegram raqamlar", "num", style="primary")],
        [b("💎 Fragment: username, +888, sovg'alar", url=market)] if market else [],
        [b("💳 Hisobni to'ldirish", "topup", style="success"), b("👤 Kabinet", "me")],
        [b("📦 Buyurtmalarim", "orders:0"), b("🎁 Do'st taklif qilish", "ref")],
        [b("💰 Narxlar ro'yxati", "prices"), b("💳 To'lov usullari", "pay_info")],
        [b("❓ Savol-javob", "faq"), b("👨‍💻 Adminga yozish", "ask")],
        links,
        [b("🗣 Til / Язык", "langs")],
    ]
    if is_admin(tg_id):
        rows.append([b("👑 Admin panel", "adm", style="danger")])
    return kb(*rows)


def home_text(user: User, first_name: str) -> str:
    return (
        f"👋 Assalomu alaykum, <b>{esc(first_name)}</b>!\n\n"
        f"✨ <b>{BRAND}</b> — raqamli servislar do'koni\n{LINE}\n"
        "🤖 AI obunalar · ⭐️ Telegram Stars va Premium · 📱 Telegram raqamlar\n"
        "⚡ Avtomatik yetkazib berish — 24/7\n\n"
        f"💰 Balans: <b>{som(user.balance)}</b>\n"
        "🌐 Hisobingiz saytda ham bir xil\n"
        f"{LINE}\n👇 Bo'limni tanlang:"
    )


async def send_home(target: Message | CallbackQuery, tg: TgUser, ref_code: str | None = None) -> None:
    async with SessionLocal() as session:
        user = await get_user(session, tg, ref_code)
        text = home_text(user, tg.first_name)
    await show(target, text, home_markup(tg.id))


_logo_id: str | None = None


async def send_logo(message: Message) -> None:
    """/start: logotip va pastki klaviatura (Katalog, Menyu, Adminga yozish)."""
    global _logo_id
    caption = f"✨ <b>{BRAND} | AI obunalar</b>"
    try:
        sent = await message.answer_photo(_logo_id or FSInputFile(LOGO), caption=caption, reply_markup=REPLY_KB)
        _logo_id = sent.photo[-1].file_id if sent.photo else None
    except (TelegramAPIError, OSError):  # rasm ketmasa ham bot ishlayveradi
        _logo_id = None
        await message.answer(caption, reply_markup=REPLY_KB)


async def pick_language(tg: TgUser, ref_code: str | None = None, *, guess: bool = False) -> bool:
    """Til tanlangan bo'lsa True. guess — havola bilan kelganda so'ralmaydi, Telegram tiliga qarab qo'yiladi."""
    async with SessionLocal() as session:
        user = await get_user(session, tg, ref_code)
        if user.bot_lang is None and guess:
            user.bot_lang = "ru" if (tg.language_code or "").startswith("ru") else "uz"
            await session.commit()
            bot_text.remember_lang(tg.id, user.bot_lang)
            bot_text.current_lang.set(user.bot_lang)
        return user.bot_lang is not None


async def confirm_login(message: Message, token: str) -> None:
    """Saytdagi «Telegram orqali kirish»: bir martalik token bilan kelgan /start."""
    tg = message.from_user
    async with SessionLocal() as session:
        login = await session.get(TelegramLoginSession, token, with_for_update=True)
        if login is None or login.status != TelegramLoginStatus.pending or login.expires_at < datetime.now(timezone.utc):
            await message.answer(
                "⚠️ Havola eskirgan yoki allaqachon ishlatilgan.\nSaytda «Telegram orqali kirish» tugmasini qayta bosing.",
                reply_markup=kb(nav()),
            )
            return
        link_to = await session.get(User, login.link_user_id) if login.link_user_id else None
        try:
            user = await upsert_telegram_user(
                session, telegram_id=tg.id, first_name=tg.first_name, last_name=tg.last_name, username=tg.username,
                link_to=link_to, ref_code=login.ref_code,
            )
        except AccountConflict as e:
            login.error = str(e)
            await session.commit()
            await message.answer(f"⚠️ {esc(e)}.")
            return
        login.user_id = user.id
        login.status = TelegramLoginStatus.confirmed
        await session.commit()
        has_phone = bool(user.phone)
    await notify_referral(user)
    await pick_language(tg, guess=True)

    text = (
        f"✅ <b>{esc(tg.first_name)}</b>, Telegram profilingiz ulandi!"
        if link_to
        else f"✅ <b>Xush kelibsiz, {esc(tg.first_name)}!</b>\nSiz servisai.uz saytiga muvaffaqiyatli kirdingiz."
    )
    site = site_url("/profil")
    await message.answer(
        f"{text}\n\n🔄 Brauzerdagi sahifaga qayting — u avtomatik yangilanadi va xaridni davom ettirasiz.",
        reply_markup=kb([b("🌐 Saytga qaytish", url=site, style="primary")] if site else [], [b("🏠 Botda davom etish", "home")]),
    )
    if not has_phone:
        await message.answer(
            "📱 Buyurtmalar bo'yicha tezroq bog'lanishimiz uchun telefon raqamingizni yuboring (ixtiyoriy).",
            reply_markup=CONTACT_KEYBOARD,
        )


async def open_product(message: Message, pid: str) -> None:
    """Guruh/kanal e'lonidagi «Sotib olish» tugmasi: t.me/<bot>?start=p_<id> → mahsulot kartasi."""
    from ..models import Product
    from .shop import card_view  # shop → common importi bor, shuning uchun shu yerda

    tg = message.from_user
    async with SessionLocal() as session:
        await get_user(session, tg)  # yangi foydalanuvchi bo'lsa ro'yxatdan o'tkaziladi
        p = await session.get(Product, pid)
    from .. import app_settings

    if p is None or not p.is_active or not await app_settings.enabled(p.source):
        await message.answer("😔 Bu mahsulot hozir sotuvda yo'q. Boshqa mahsulotlarni ko'ring 👇")
        await send_home(message, tg)
        return
    text, markup = await card_view(tg.id, p)
    await message.answer(text, reply_markup=markup)


@router.message(CommandStart(deep_link=True))
async def start_args(message: Message, command: CommandObject, state: FSMContext):
    await state.clear()
    args = command.args or ""
    if args.lower().startswith("ref_"):
        await welcome(message, ref_code=args)
    elif args.startswith("p_"):
        await pick_language(message.from_user, guess=True)
        await open_product(message, args[2:])
    else:
        await confirm_login(message, args)


async def welcome(message: Message, ref_code: str | None = None) -> None:
    if not await pick_language(message.from_user, ref_code):
        return await ask_language(message)
    await send_logo(message)
    await send_home(message, message.from_user)


@router.message(CommandStart())
async def start(message: Message, state: FSMContext):
    await state.clear()
    await welcome(message)


@router.message(Command("menu"))
async def menu_cmd(message: Message, state: FSMContext):
    await state.clear()
    await send_home(message, message.from_user)


@router.callback_query(F.data.in_({"home", "m:home"}))
async def home(call: CallbackQuery, state: FSMContext):
    await state.clear()
    await send_home(call, call.from_user)


@router.callback_query(F.data == "noop")
async def noop(call: CallbackQuery):
    await call.answer()


# ───────────── Kabinet ─────────────


@router.callback_query(F.data == "me")
async def cabinet(call: CallbackQuery):
    async with SessionLocal() as session:
        user = await get_user(session, call.from_user)
        n, spent = (
            await session.execute(
                select(func.count(Order.id), func.coalesce(func.sum(Order.price), 0)).where(
                    Order.user_id == user.id, Order.status != OrderStatus.cancelled
                )
            )
        ).one()
        friends = await friends_count(session, user.id)
    text = (
        f"👤 <b>Shaxsiy kabinet</b>\n{LINE}\n"
        f"🆔 ID: <code>{user.id}</code>\n"
        f"🙍 Ism: {esc(user.full_name or call.from_user.full_name)}\n"
        + (f"📧 Email: {esc(user.email)}\n" if user.email else "")
        + f"📱 Telefon: {esc(user.phone) if user.phone else '—'}\n"
        f"📅 A'zo bo'lgan: {user.created_at:%d.%m.%Y}\n\n"
        f"💰 Balans: <b>{som(user.balance)}</b>\n"
        f"🛒 Xaridlar: <b>{n}</b> ta · {som(spent)}\n"
        f"👥 Taklif qilgan do'stlar: <b>{friends}</b> ta\n\n"
        "🌐 Shu hisob bilan saytda ham xarid qilasiz."
    )
    rows = [[b("💳 Hisobni to'ldirish", "topup", style="success")], [b("📦 Buyurtmalarim", "orders:0")]]
    if not user.phone:
        rows.append([b("📱 Telefon raqamni qo'shish", "phone")])
    await show(call, text, kb(*rows, nav()))


@router.callback_query(F.data == "phone")
async def phone(call: CallbackQuery):
    await call.answer()
    await call.message.answer("Pastdagi tugma orqali raqamingizni yuboring 👇", reply_markup=CONTACT_KEYBOARD)


@router.message(F.contact)
async def save_contact(message: Message, state: FSMContext):
    if message.contact.user_id != message.from_user.id:
        return await message.answer("Iltimos, o'zingizning raqamingizni yuboring.")
    async with SessionLocal() as session:
        user = await get_user(session, message.from_user)
        p = message.contact.phone_number
        user.phone = p if p.startswith("+") else f"+{p}"
        await session.commit()
    await message.answer("📱 Raqamingiz saqlandi. Rahmat!", reply_markup=REPLY_KB)
    if await state.get_state() == Buy.phone.state:
        from .shop import resume_order

        return await resume_order(message, state)
    await send_home(message, message.from_user)


# ───────────── Buyurtmalar ─────────────


@router.callback_query(F.data.startswith("orders:"))
async def orders(call: CallbackQuery):
    page = int(call.data.split(":")[1])
    async with SessionLocal() as session:
        user = await get_user(session, call.from_user)
        total = await session.scalar(select(func.count(Order.id)).where(Order.user_id == user.id))
        pages = max(1, (total + PAGE - 1) // PAGE)
        page = max(0, min(page, pages - 1))
        rows = (
            await session.scalars(
                select(Order).where(Order.user_id == user.id).order_by(Order.id.desc()).limit(PAGE).offset(page * PAGE)
            )
        ).all()
    if not total:
        return await show(
            call,
            f"📦 <b>Buyurtmalarim</b>\n{LINE}\nHali xarid qilmagansiz.\n\n🛍 Birinchi xaridingizni qiling!",
            kb([b("🛍 Do'konga o'tish", "shop", style="primary")], nav()),
        )
    buttons = [[b(f"{STATUS[o.status][:1]} {o.number} · {o.product_name[:26]}", f"ord:{o.id}")] for o in rows]
    site = site_url("/profil?tab=buyurtmalar")
    await show(
        call,
        f"📦 <b>Buyurtmalarim</b> — {total} ta\n{LINE}\nBatafsil ko'rish uchun tanlang 👇",
        kb(*buttons, pager("orders", page, pages), [b("🌐 Saytda ko'rish", url=site)] if site else [], nav()),
    )


def order_text(o: Order, *, admin: bool = False) -> str:
    lines = [
        f"🧾 <b>Buyurtma {o.number}</b>",
        LINE,
        f"📦 {esc(o.product_name)}" + (f" × {o.quantity}" if o.quantity > 1 else ""),
        f"💵 {som(o.price)}",
        f"📅 {o.created_at:%d.%m.%Y %H:%M}",
        f"📍 Holat: <b>{STATUS[o.status]}</b>",
    ]
    if o.customer_input:
        lines.append(f"📝 Ma'lumot: <code>{esc(o.customer_input)}</code>")
    if o.delivery_info:
        lines += ["", "🔐 <b>Sizning ma'lumotlaringiz</b> (bosib nusxalang):"]
        lines += [f"<code>{esc(line)}</code>" for line in o.delivery_info.split("\n") if line.strip()]
    if o.status in (OrderStatus.paid, OrderStatus.processing):
        if o.supplier_ref and o.supplier_ref.startswith("mn:"):
            lines += ["", "👉 Raqamni Telegramga kiriting va kod so'rang — kod shu yerga <b>avtomatik</b> keladi."]
        else:
            lines += ["", "⏳ Bajarilmoqda. Tayyor bo'lishi bilan shu yerga xabar keladi."]
    if o.events and o.events[-1].note and o.status == OrderStatus.cancelled:
        lines += ["", f"ℹ️ {esc(o.events[-1].note)}"]
    if admin:
        lines += ["", f"🔧 user #{o.user_id} · ref <code>{esc(o.supplier_ref or '-')}</code>"]
    return "\n".join(lines)


@router.callback_query(F.data.startswith("ord:"))
async def order_view(call: CallbackQuery):
    order_id = int(call.data.split(":")[1])
    admin = is_admin(call.from_user.id)
    async with SessionLocal() as session:
        user = await get_user(session, call.from_user)
        o = await session.scalar(select(Order).options(selectinload(Order.events)).where(Order.id == order_id))
    if o is None or (o.user_id != user.id and not admin):
        return await call.answer("Buyurtma topilmadi", show_alert=True)
    rows = []
    if o.status in (OrderStatus.paid, OrderStatus.processing):
        rows.append([b("🔄 Yangilash", f"ord:{o.id}", style="primary")])
    if admin and o.status not in (OrderStatus.cancelled, OrderStatus.completed):
        rows.append([b("↩️ Pulni qaytarish", f"a_ref:{o.id}", style="danger"), b("✅ Bajarildi", f"a_done:{o.id}", style="success")])
    rows.append(nav("orders:0"))
    await show(call, order_text(o, admin=admin), kb(*rows))


# ───────────── Do'st taklif qilish ─────────────


async def referral_view(target, tg: TgUser) -> None:
    from ..routers.referrals import _rewards  # sayt API bilan bir xil hisob

    async with SessionLocal() as session:
        user = await get_user(session, tg)
        code = await ensure_code(session, user)
        await session.commit()
        count = await friends_count(session, user.id)
        rewards = await _rewards(session, user, count)
    link = bot_link(code) or ""
    lines = [f"🎁 <b>Do'stlaringizni taklif qiling</b>\n{LINE}", "Sizning havolangiz:", f"<code>{esc(link)}</code>", "",
             f"👥 Taklif qilganlar: <b>{count} ta</b>"]
    if rewards:
        lines.append("\n<b>Sovg'alar:</b>")
        for r in rewards:
            mark = "✅" if r.granted else ("🎉" if r.achieved else "⏳")
            st = "olindi" if r.granted else ("olish mumkin!" if r.achieved else f"{min(count, r.required_friends)}/{r.required_friends}")
            lines.append(f"{mark} {r.required_friends} ta do'st → <b>{esc(r.product_name)}</b> — {st}")
    lines.append("\nDo'stingiz havola orqali botga yoki saytga birinchi marta kirsa, sizga hisoblanadi.")
    share = f"https://t.me/share/url?url={quote(link)}&text={quote('servisai.uz — AI obunalar, Telegram Stars va Premium! 🎁')}"
    rows = [[b("📤 Do'stlarga ulashish", url=share, style="primary")]] if link else []
    if any(r.achieved and not r.granted for r in rewards):
        rows.append([b("🎁 Sovg'ani olish", "claim", style="success")])
    await show(target, "\n".join(lines), kb(*rows, nav()))


@router.callback_query(F.data.in_({"ref", "m:ref"}))
async def referral(call: CallbackQuery):
    await referral_view(call, call.from_user)


@router.callback_query(F.data == "claim")
async def claim(call: CallbackQuery):
    async with SessionLocal() as session:
        user = await get_user(session, call.from_user)
        _, grants = await grant_rewards(session, user)
        await session.commit()
    if not grants:
        return await call.answer("Hozircha olinadigan sovg'a yo'q", show_alert=True)
    await call.answer("🎉 Sovg'a berildi!")
    await notify_grants(user, grants)
    await referral_view(call, call.from_user)


__all__ = ["router", "order_text", "send_home", "duration_label"]
