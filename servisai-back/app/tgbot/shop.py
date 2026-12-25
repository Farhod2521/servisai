"""Katalog (sayt bazasidan): AI obunalar (Canboso), Telegram raqamlar (Moonum), Stars va Premium (Fragment).

Xarid sayt bilan bir xil yo'ldan o'tadi: shop.place_order → (Canboso) fulfill; Moonum va Fragment buyurtmalarini
backenddagi fon jarayonlari bajaradi va natijani shu botga yuboradi.
"""

import re

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, KeyboardButton, Message, ReplyKeyboardMarkup
from aiogram.types import User as TgUser
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from .. import app_settings
from ..database import SessionLocal
from ..models import Order, OrderStatus, Product, User
from ..notify import duration_label, notify_order_created
from ..shop import ShopError, place_order
from ..supplier import fragment, moonum
from ..supplier.fulfill import fulfill
from .common import order_text
from .states import Admin, Buy
from .support import REPLY_KB, label_filter
from .ui import LINE, b, cancel_kb, esc, get_user, grid, icon, is_admin, kb, nav, pager, short, show, som

router = Router(name="shop")

PAGE = 8
NUM_PAGE = 14
POPULAR = ["UZ", "US", "RU", "KZ", "GB", "DE", "TR", "IN", "ID", "CA"]
_busy: set[int] = set()
_no_phone: set[int] = set()  # telefonini aytishni istamaganlardan qayta so'ralmaydi
SKIP_PHONE = "➡️ O'tkazib yuborish"
PHONE_KB = ReplyKeyboardMarkup(
    keyboard=[[KeyboardButton(text="📞 Raqamni yuborish", request_contact=True)], [KeyboardButton(text=SKIP_PHONE)]],
    resize_keyboard=True,
    one_time_keyboard=True,
)


async def _closed(call: CallbackQuery, source: str) -> bool:
    if await app_settings.enabled(source):
        return False
    await show(call, "⛔️ <b>Bu bo'lim vaqtincha yopiq</b>\n\nTez orada qayta ochiladi.", kb(nav()))
    return True


async def _brands(session) -> list[tuple[str, int, int]]:
    """(brend, soni, eng arzon narx) — sayt tartibida."""
    rows = await session.execute(
        select(Product.brand, func.count(Product.id), func.min(Product.price), func.min(Product.sort_order))
        .where(Product.source == "canboso", Product.is_active, Product.brand.is_not(None))
        .group_by(Product.brand)
        .order_by(func.min(Product.sort_order), Product.brand)
    )
    return [(r[0], r[1], r[2]) for r in rows]


# ───────────── AI va obunalar (Canboso) ─────────────


@router.callback_query(F.data.in_({"shop", "m:buy"}))
async def shop(call: CallbackQuery, state: FSMContext):
    await state.clear()
    if await _closed(call, "canboso"):
        return
    async with SessionLocal() as session:
        brands = await _brands(session)
    if not brands:
        return await show(call, "😔 Hozircha mahsulotlar yo'q. Birozdan keyin urinib ko'ring.", kb(nav()))
    total = sum(n for _, n, _ in brands)
    buttons = [b(f"{icon(name)} {name} · {n}", f"br:{i}:0") for i, (name, n, _) in enumerate(brands)]
    text = (
        f"🛍 <b>AI va obunalar</b>\n{LINE}\n"
        f"📦 Mavjud: <b>{total}</b> ta tarif · {len(brands)} ta brend\n"
        "⚡ Ko'pchiligi <b>darhol</b> yetkaziladi\n\n👇 Brendni tanlang:"
    )
    await show(call, text, kb(*grid(buttons, 2), nav()))


@router.callback_query(F.data.startswith("br:"))
async def brand(call: CallbackQuery):
    _, idx, page = call.data.split(":")
    async with SessionLocal() as session:
        brands = await _brands(session)
        if int(idx) >= len(brands):
            return await show(call, "🔄 Ro'yxat yangilandi.", kb([b("🛍 Brendlar", "shop")], nav()))
        name = brands[int(idx)][0]
        items = (
            await session.scalars(
                select(Product).where(Product.source == "canboso", Product.is_active, Product.brand == name).order_by(Product.price)
            )
        ).all()
    if not items:
        return await show(call, "😔 Bu brendda hozir mahsulot qolmadi.", kb(nav("shop")))
    pages = (len(items) + PAGE - 1) // PAGE
    page = max(0, min(int(page), pages - 1))
    rows = [
        [b(f"{'❌ ' if p.stock == 0 else ''}{short(p.name)} · {som(p.price)}", f"pr:{p.id}")]
        for p in items[page * PAGE : (page + 1) * PAGE]
    ]
    text = (
        f"{icon(name)} <b>{esc(name)}</b>\n{LINE}\n"
        f"📦 {len(items)} ta tarif · {som(items[0].price)} dan\n\n👇 Tarifni tanlang:"
    )
    await show(call, text, kb(*rows, pager(f"br:{idx}", page, pages), nav("shop")))


# ───────────── Telegram raqamlar (Moonum) ─────────────


@router.callback_query(F.data == "num")
async def numbers(call: CallbackQuery, state: FSMContext):
    await state.clear()
    if await _closed(call, "moonum"):
        return
    lines = [f"📱 <b>Telegram raqamlar</b>\n{LINE}", "Yangi Telegram akkaunt ochish uchun virtual raqam.",
             "Kirish kodi shu botga <b>avtomatik</b> keladi.\n"]
    icons = {1: "💎", 2: "💰", 3: "⚠️", 4: "🎲"}
    rows = []
    async with SessionLocal() as session:
        for num, srv in moonum.SERVERS.items():
            n = await session.scalar(
                select(func.count(Product.id)).where(
                    Product.source == moonum.SOURCE, Product.is_active, Product.external_id.startswith(f"{moonum.PREFIX}{num}:")
                )
            )
            if n:
                lines.append(f"{icons[num]} <b>{srv.brand.split(': ')[-1]}</b> — {srv.description}")
                rows.append([b(f"{icons[num]} {srv.brand.split(': ')[-1]} · {n} davlat", f"ns:{num}:0", style="primary" if num == 1 else None)])
    if not rows:
        return await show(call, "📱 <b>Telegram raqamlar</b>\n\n😔 Hozir raqamlar yo'q. Keyinroq urinib ko'ring.", kb(nav()))
    lines.append("\n👇 Turini tanlang:")
    await show(call, "\n".join(lines), kb(*rows, nav()))


def _country(p: Product) -> str:
    return p.external_id.split(":")[-1]


@router.callback_query(F.data.startswith("ns:"))
async def server(call: CallbackQuery):
    _, num, page = call.data.split(":")
    async with SessionLocal() as session:
        items = (
            await session.scalars(
                select(Product).where(
                    Product.source == moonum.SOURCE, Product.is_active, Product.external_id.startswith(f"{moonum.PREFIX}{num}:")
                )
            )
        ).all()
    if not items:
        return await show(call, "😔 Hozir raqamlar yo'q.", kb(nav("num")))
    items = sorted(items, key=lambda p: (POPULAR.index(_country(p)) if _country(p) in POPULAR else 99, p.price))
    pages = (len(items) + NUM_PAGE - 1) // NUM_PAGE
    page = max(0, min(int(page), pages - 1))
    buttons = [
        b(f"{short(p.name.split(' (')[0], 18)} · {p.price // 1000}k", f"pr:{p.id}")
        for p in items[page * NUM_PAGE : (page + 1) * NUM_PAGE]
    ]
    srv = moonum.SERVERS[int(num)]
    text = (
        f"📱 <b>{esc(srv.brand)}</b>\n{LINE}\n{esc(srv.description)}\n\n"
        f"🌍 {len(items)} ta davlat · {som(min(p.price for p in items))} dan\n👇 Davlatni tanlang (k = ming so'm):"
    )
    await show(call, text, kb(*grid(buttons, 2), pager(f"ns:{num}", page, pages), nav("num")))


# ───────────── Stars va Premium (Fragment) ─────────────


async def _fragment_items(brand: str) -> list[Product]:
    async with SessionLocal() as session:
        items = (
            await session.scalars(select(Product).where(Product.source == fragment.SOURCE, Product.is_active, Product.brand == brand))
        ).all()
    key = "amount" if brand == "Telegram Stars" else "months"
    return sorted(items, key=lambda p: int((p.supplier_meta or {}).get(key) or 0))


@router.callback_query(F.data == "stars")
async def stars_menu(call: CallbackQuery, state: FSMContext):
    await state.clear()
    if await _closed(call, fragment.SOURCE):
        return
    text = (
        f"⭐️ <b>Telegram Stars va Premium</b>\n{LINE}\n"
        "Rasmiy Fragment orqali — istalgan @username ga bir necha soniyada.\n\n"
        "⭐️ <b>Stars</b> — kanal/bot to'lovlari, sovg'alar va reaksiyalar uchun\n"
        "💎 <b>Premium</b> — tezkor yuklash, stikerlar, 4 GB fayl va boshqa imkoniyatlar\n\n👇 Tanlang:"
    )
    await show(call, text, kb([b("⭐️ Telegram Stars", "st_list", style="primary")], [b("💎 Telegram Premium", "pm_list", style="primary")], nav()))


@router.callback_query(F.data == "st_list")
async def stars_list(call: CallbackQuery, state: FSMContext):
    await state.clear()
    items = await _fragment_items("Telegram Stars")
    if not items:
        return await show(call, "😔 Stars hozircha mavjud emas. Birozdan keyin urinib ko'ring.", kb(nav("stars")))
    rows = [
        [b(f"⭐️ {p.supplier_meta['amount']:,} Stars — {som(p.price)}".replace(",", " "), f"pr:{p.id}")]
        for p in items
    ]
    await show(call, "⭐️ <b>Telegram Stars</b>\n👇 Paketni tanlang:", kb(*rows, nav("stars")))


@router.callback_query(F.data == "pm_list")
async def premium_list(call: CallbackQuery, state: FSMContext):
    await state.clear()
    items = await _fragment_items("Telegram Premium")
    if not items:
        return await show(call, "😔 Premium hozircha mavjud emas.", kb(nav("stars")))
    rows = [[b(f"💎 {p.supplier_meta['months']} oy — {som(p.price)}", f"pr:{p.id}")] for p in items]
    text = (
        f"💎 <b>Telegram Premium</b>\n{LINE}\n"
        "✅ Rasmiy obuna — Fragment orqali sovg'a sifatida\n✅ Parol kerak emas, faqat @username\n"
        "✅ Bir necha soniyada faollashadi\n\n👇 Muddatni tanlang:"
    )
    await show(call, text, kb(*rows, nav("stars")))


# ───────────── Mahsulot kartasi ─────────────


async def back_of(p: Product) -> str:
    if p.source == fragment.SOURCE:
        return "pm_list" if p.brand == "Telegram Premium" else "st_list"
    if p.source == moonum.SOURCE:
        return f"ns:{p.external_id.split(':')[1]}:0"
    if p.source == "canboso":
        async with SessionLocal() as session:
            names = [n for n, _, _ in await _brands(session)]
        return f"br:{names.index(p.brand)}:0" if p.brand in names else "shop"
    return "home"


def _desc(p: Product, limit: int = 600) -> str:
    text = "\n".join(p.features) if p.features else p.description
    text = re.sub(r"\n{3,}", "\n\n", text.strip())
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "…"


async def card_view(tg_id: int, p: Product) -> tuple[str, object]:
    head = f"{icon(p.brand) if p.source != moonum.SOURCE else '📱'} <b>{esc(p.name)}</b>\n{LINE}\n"
    if p.source == moonum.SOURCE:
        body = (
            f"ℹ️ {esc(p.description)}\n\n"
            "✅ Raqam darhol beriladi\n✅ Kirish kodi botga avtomatik keladi\n⏱ Kodni 120 daqiqa ichida oling\n"
            "❗️ Raqam berilgach pul qaytarilmaydi; berilmasa — avtomatik qaytadi"
        )
    elif p.source == fragment.SOURCE:
        body = "\n".join(f"✅ {esc(f)}" for f in p.features) + "\n❗️ Username to'g'ri ekanini tekshiring"
    else:
        body = f"<blockquote expandable>{esc(_desc(p)) or 'Tavsif yo‘q'}</blockquote>"
        need = {"email": "\n📧 Xariddan oldin email so'raladi", "accounts": "\n👤 Xariddan oldin akkauntingiz so'raladi"}
        body += f"\n🚚 Yetkazish: {'⚡ darhol, avtomatik' if p.instant_delivery else esc(p.delivery_time)}{need.get(p.needs_input, '')}"
        if p.durations and p.duration_unit != "item":
            body += f"\n⏳ Muddat: {duration_label(p.durations[0], p.duration_unit)}"
    stock = ""
    if p.stock is not None:
        stock = "\n📦 <b>Tugagan</b>" if p.stock == 0 else f"\n📦 Omborda: <b>{p.stock:,}</b> ta".replace(",", " ")
    text = f"{head}{body}\n{stock}\n\n💎 Narx: <b>{som(p.price)}</b>"
    rows = []
    if p.stock != 0:
        rows.append([b(f"✅ Sotib olish — {som(p.price)}", f"buy:{p.id}", style="success")])
    if is_admin(tg_id):
        locked = bool((p.supplier_meta or {}).get("price_locked"))
        cost = p.supplier_price or 0
        text += (
            f"\n\n🔧 <b>Admin</b>: tannarx {som(cost)}" + (f" (${p.supplier_meta.get('usd')})" if (p.supplier_meta or {}).get("usd") else "")
            + f"\nFoyda: <b>{som(p.price - cost)}</b> · {'🔒 qo‘lda narx' if locked else '🤖 avto narx'}"
        )
        admin_row = [b("✏️ Narxni o'zgartirish", f"op:{p.id}", style="primary")]
        if locked:
            admin_row.append(b("♻️ Avto narx", f"or:{p.id}"))
        rows.append(admin_row)
        if p.is_active:
            rows.append([b("📢 Guruhga yuborish", f"cp:{p.id}")])
    rows.append(nav(await back_of(p)))
    return text, kb(*rows)


@router.callback_query(F.data.startswith(("pr:", "p:")))
async def card(call: CallbackQuery, state: FSMContext):
    await state.clear()
    async with SessionLocal() as session:
        p = await session.get(Product, call.data.split(":", 1)[1])
    if p is None or not p.is_active:
        return await call.answer("😔 Bu mahsulot tugagan yoki o'zgargan", show_alert=True)
    text, markup = await card_view(call.from_user.id, p)
    await show(call, text, markup)


# ───────────── Sotib olish ─────────────

PROMPTS = {
    "email": "📧 <b>Email manzilingizni yuboring</b>\n\nObuna shu emailga ulanadi.\nMasalan: <code>ism@gmail.com</code>",
    "accounts": "👤 <b>Akkauntingizni yuboring</b>\n\nTarif shu akkauntga ulanadi.\n"
                "Qaysi ma'lumot kerakligi mahsulot tavsifida yozilgan (odatda <code>email:parol</code>).",
    "username": "👤 <b>Kimga yuboramiz?</b>\n\nTelegram <b>@username</b> ni yuboring (masalan <code>@durov</code>).\n"
                "Username bo'lmasa — Telegram sozlamalarida o'rnating.",
}


@router.callback_query(F.data.startswith("buy:"))
async def buy(call: CallbackQuery, state: FSMContext):
    pid = call.data[4:]
    async with SessionLocal() as session:
        p = await session.get(Product, pid)
    if p is None or not p.is_active:
        return await call.answer("😔 Bu mahsulot tugagan", show_alert=True)
    if p.needs_input:
        await state.set_state(Buy.input)
        await state.update_data(pid=pid, need=p.needs_input)
        rows = []
        if p.needs_input == "username" and call.from_user.username:
            rows.append([b(f"🙋 O'zimga — @{call.from_user.username}", f"self:{pid}", style="success")])
        rows.append([b("✖️ Bekor qilish", f"pr:{pid}", style="danger")])
        return await show(call, PROMPTS[p.needs_input], kb(*rows))
    await state.clear()
    await state.update_data(pid=pid, value=None)
    text, markup = await confirm_view(call.from_user, p)
    await show(call, text, markup)


@router.callback_query(F.data.startswith("self:"))
async def buy_self(call: CallbackQuery, state: FSMContext):
    pid = call.data[5:]
    async with SessionLocal() as session:
        p = await session.get(Product, pid)
    if p is None or not call.from_user.username:
        return await call.answer("😔 Topilmadi", show_alert=True)
    await call.answer("🔎 Tekshirilmoqda…")
    name, error = await fragment.check_recipient(p, call.from_user.username)
    if error:
        await state.set_state(Buy.input)
        await state.update_data(pid=pid, need="username")
        return await show(call, f"❗️ {esc(error)}\n\nBoshqa @username yuboring:", cancel_kb(f"pr:{pid}"))
    await state.update_data(pid=pid, value=call.from_user.username, name=name)
    text, markup = await confirm_view(call.from_user, p, call.from_user.username, name)
    await show(call, text, markup)


@router.message(Buy.input, F.text)
async def buy_input(message: Message, state: FSMContext):
    data = await state.get_data()
    value = message.text.strip()
    async with SessionLocal() as session:
        p = await session.get(Product, data["pid"])
    if p is None or not p.is_active:
        await state.clear()
        return await message.answer("😔 Bu mahsulot tugagan.", reply_markup=kb(nav()))
    name = None
    if data["need"] == "username":
        value = fragment.clean_username(value)
        wait = await message.answer("🔎 Tekshirilmoqda…")
        name, error = await fragment.check_recipient(p, value)
        await wait.delete()
        if error:
            return await message.answer(f"❗️ {esc(error)}\n\nQaytadan yuboring:", reply_markup=cancel_kb(f"pr:{p.id}"))
    elif data["need"] == "email" and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", value):
        return await message.answer("❗️ Email noto'g'ri. Qaytadan yuboring:", reply_markup=cancel_kb(f"pr:{p.id}"))
    elif len(value) > 300:
        return await message.answer("❗️ Juda uzun. Qisqaroq yuboring:")
    await state.update_data(value=value, name=name)
    text, markup = await confirm_view(message.from_user, p, value, name)
    await message.answer(text, reply_markup=markup)


async def confirm_view(tg, p: Product, value: str | None = None, name: str | None = None):
    async with SessionLocal() as session:
        user = await get_user(session, tg)
    lines = [f"🧾 <b>Buyurtmani tasdiqlang</b>\n{LINE}", f"{icon(p.brand)} {esc(p.name)}"]
    if p.needs_input == "username" and value:
        lines.append(f"👤 Qabul qiluvchi: <b>{esc(name or value)}</b> (@{esc(value)})")
    elif value:
        lines.append(f"📝 Ma'lumot: <code>{esc(value)}</code>")
    lines += ["", f"💎 Narx: <b>{som(p.price)}</b>", f"💰 Balansingiz: {som(user.balance)}"]
    if user.balance < p.price:
        need = p.price - user.balance
        lines += ["", f"⚠️ Mablag' yetarli emas. Yana <b>{som(need)}</b> kerak."]
        return "\n".join(lines), kb([b("💳 Hisobni to'ldirish", f"topup:{need}", style="success")], nav(f"pr:{p.id}"))
    lines.append(f"📉 Xariddan keyin: {som(user.balance - p.price)}")
    return "\n".join(lines), kb(
        [b("✅ Tasdiqlash va to'lash", f"ok:{p.id}", style="success")],
        [b("✖️ Bekor qilish", f"pr:{p.id}", style="danger")],
    )


async def _load(session, order_id: int) -> Order:
    return await session.scalar(select(Order).options(selectinload(Order.events)).where(Order.id == order_id))


@router.callback_query(F.data.startswith("ok:"))
async def pay(call: CallbackQuery, state: FSMContext):
    pid = call.data[3:]
    tg_id = call.from_user.id
    if tg_id in _busy:
        return await call.answer("⏳ Oldingi buyurtma bajarilmoqda…", show_alert=True)
    data = await state.get_data()
    value = data.get("value") if data.get("pid") == pid else None
    async with SessionLocal() as session:
        p = await session.get(Product, pid)
    if p is None or not p.is_active:
        return await call.answer("😔 Bu mahsulot tugagan", show_alert=True)
    if p.needs_input and not value:
        return await buy(call, state)
    async with SessionLocal() as session:
        has_phone = bool((await get_user(session, call.from_user)).phone)
    if not has_phone and tg_id not in _no_phone:
        await state.set_state(Buy.phone)
        await state.update_data(pid=pid, value=value)
        await call.answer()
        try:
            await call.message.edit_reply_markup(reply_markup=None)
        except Exception:  # noqa: BLE001 — juda eski xabarni tahrirlab bo'lmaydi
            pass
        return await ask_phone(call.message)
    await state.clear()
    await call.answer()
    # Juda eski xabar (InaccessibleMessage) tahrirlanmaydi — natija yangi xabarda chiqadi
    status = call.message if isinstance(call.message, Message) else await call.message.answer("⏳ <b>Buyurtma bajarilmoqda…</b>")
    await checkout(status, call.from_user, pid, value)


async def ask_phone(message: Message) -> None:
    await message.answer(
        "📞 Siz bilan bog'lanishimiz uchun telefon raqamingizni yuboring.\n\n"
        "Pastdagi «Raqamni yuborish» tugmasini bosing yoki o'tkazib yuboring.",
        reply_markup=PHONE_KB,
    )


@router.message(Buy.phone, label_filter(SKIP_PHONE))
async def skip_phone(message: Message, state: FSMContext):
    _no_phone.add(message.from_user.id)
    await message.answer("👌 Mayli, davom etamiz.", reply_markup=REPLY_KB)
    await resume_order(message, state)


@router.message(Buy.phone, F.text)
async def phone_again(message: Message):
    await ask_phone(message)


async def resume_order(message: Message, state: FSMContext) -> None:
    """Telefon yuborildi yoki o'tkazib yuborildi — tasdiqlangan buyurtma davom etadi."""
    data = await state.get_data()
    await state.clear()
    if not data.get("pid"):
        return
    status = await message.answer("⏳ <b>Buyurtma bajarilmoqda…</b>")
    await checkout(status, message.from_user, data["pid"], data.get("value"))


async def checkout(status: Message, tg: TgUser, pid: str, value: str | None) -> None:
    """Hisobdan yechib, buyurtma beradi. status — botning xabari, natija shuning o'rniga yoziladi."""
    tg_id = tg.id
    if tg_id in _busy:
        await status.edit_text("⏳ Oldingi buyurtma bajarilmoqda…", reply_markup=kb(nav()))
        return
    _busy.add(tg_id)
    try:
        async with SessionLocal() as session:
            p = await session.get(Product, pid)
        if p is None or not p.is_active:
            await status.edit_text("😔 Bu mahsulot tugagan.", reply_markup=kb(nav()))
            return
        await status.edit_text(f"⏳ <b>Buyurtma bajarilmoqda…</b>\n\n{icon(p.brand)} {esc(p.name)}\n\nBir necha soniya kuting.")
        async with SessionLocal() as session:
            user = await get_user(session, tg)
            product = await session.get(Product, pid)
            delivery_time, source = product.delivery_time, product.source
            try:
                order = await place_order(session, user, product, customer_input=value)
            except ShopError as e:
                rows = [[b("💳 Hisobni to'ldirish", "topup", style="success")]] if e.need_topup else []
                await status.edit_text(f"⚠️ {esc(e.message)}", reply_markup=kb(*rows, nav(f"pr:{pid}")))
                return
            await session.commit()
            order = await _load(session, order.id)
            if source == "canboso":
                await fulfill(session, order)
                order = await _load(session, order.id)
            user = await session.get(User, user.id)
            await session.refresh(user)
    finally:
        _busy.discard(tg_id)

    if source == "canboso":
        await notify_order_created(order, user, delivery_time, notify_user=False)
    rows = []
    if order.status in (OrderStatus.paid, OrderStatus.processing):
        rows.append([b("🔄 Holatni yangilash", f"ord:{order.id}", style="primary")])
    rows.append([b("📦 Buyurtmalarim", "orders:0"), b("🏠 Bosh menyu", "home")])
    if order.status == OrderStatus.cancelled:
        head = "😔 <b>Hozir bu mahsulotni berib bo'lmadi.</b> Pulingiz hisobingizga qaytarildi.\n\n"
    elif order.status == OrderStatus.completed:
        head = "🎉 <b>Xaridingiz uchun rahmat!</b>\n\n"
    elif source == fragment.SOURCE:
        head = "⏳ <b>Yuborilmoqda…</b> Bir necha soniyada tayyor bo'ladi va shu yerga xabar keladi.\n\n"
    elif source == moonum.SOURCE:
        head = "⏳ <b>Raqam olinmoqda…</b> Bir necha soniyada shu yerga keladi.\n\n"
    else:
        head = "✅ <b>Buyurtma qabul qilindi!</b>\n\n"
    await status.edit_text(
        head + order_text(order) + f"\n\n💰 Balans: {som(user.balance)}", reply_markup=kb(*rows), disable_web_page_preview=True
    )


# ───────────── Admin: narxni o'zgartirish (kartadan) ─────────────


@router.callback_query(F.data.startswith("op:"))
async def price_edit(call: CallbackQuery, state: FSMContext):
    if not is_admin(call.from_user.id):
        return await call.answer()
    async with SessionLocal() as session:
        p = await session.get(Product, call.data[3:])
    if p is None:
        return await call.answer("Topilmadi", show_alert=True)
    await state.set_state(Admin.input)
    await state.update_data(field="price", pid=p.id)
    await show(
        call,
        f"✏️ <b>Yangi narx</b>\n{LINE}\n{esc(p.name)}\n\nHozirgi narx: <b>{som(p.price)}</b>\n"
        f"Tannarx: {som(p.supplier_price or 0)}\n\n"
        "Yangi narxni so'mda yuboring (masalan <code>125000</code>).\n🔒 Narx qulflanadi: sinxronlash unga tegmaydi. "
        "Saytda ham shu narx bo'ladi.",
        cancel_kb(f"pr:{p.id}"),
    )


@router.callback_query(F.data.startswith("or:"))
async def price_reset(call: CallbackQuery):
    if not is_admin(call.from_user.id):
        return await call.answer()
    from .admin import resync, unlock_price

    pid = call.data[3:]
    source = await unlock_price(pid)
    await call.answer("♻️ Avto narx tiklanmoqda…")
    await resync(source)
    async with SessionLocal() as session:
        p = await session.get(Product, pid)
    if p is not None:
        text, markup = await card_view(call.from_user.id, p)
        await show(call, text, markup)
