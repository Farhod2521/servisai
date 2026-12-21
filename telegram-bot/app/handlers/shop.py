"""Katalog (Canboso obunalari, Moonum raqamlari), mahsulot kartasi va sotib olish."""

import asyncio
import re

from aiogram import F, Router
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, Message

from .. import brands, db, pricing, services, workers
from ..config import is_admin
from ..providers import Product, ProviderError, canboso, fragment, moonum
from ..states import Admin, Buy
from ..ui import LINE, b, cancel_kb, esc, grid, kb, nav, pager
from .common import edit

router = Router(name="shop")

GROUPS = [brand for _, brand, _ in brands.BRANDS if brand not in {"Telegram"}] + [brands.OTHER[0]]
PAGE = 8
NUM_PAGE = 14
_busy: set[int] = set()


async def _off(call: CallbackQuery, provider: str) -> bool:
    if await services.is_enabled(provider):
        return False
    await edit(call, "⛔️ <b>Bu bo'lim vaqtincha yopiq</b>\n\nTez orada qayta ochiladi.", kb(nav()))
    return True


async def _price_map(items: list[Product]) -> dict[str, int]:
    overrides = await db.all_overrides()
    rate = await pricing.usd_rate()
    out = {}
    for p in items:
        if p.key in overrides:
            out[p.key] = overrides[p.key]
        else:
            markup = await db.get_float(f"markup:{p.provider}")
            out[p.key] = pricing.round_uzs(p.usd * rate * (1 + markup / 100))
    return out


# ───────────── Canboso: brendlar ─────────────


@router.callback_query(F.data == "shop")
async def shop(call: CallbackQuery):
    if await _off(call, canboso.NAME):
        return
    try:
        items = await canboso.catalog()
    except ProviderError as ex:
        return await edit(call, f"😔 Katalogni yuklab bo'lmadi.\n<i>{esc(ex)}</i>", kb([b("🔄 Qayta urinish", "shop")], nav()))
    counts: dict[str, int] = {}
    for p in items:
        counts[p.group] = counts.get(p.group, 0) + 1
    buttons = [
        b(f"{brands.ICONS.get(g, '📦')} {g} · {counts[g]}", f"br:{GROUPS.index(g)}:0")
        for g in GROUPS
        if counts.get(g)
    ]
    text = (
        f"🛍 <b>AI va obunalar</b>\n{LINE}\n"
        f"📦 Mavjud: <b>{len(items)}</b> ta mahsulot\n"
        "⚡ Ko'pchiligi <b>darhol</b> yetkaziladi\n\n"
        "👇 Brendni tanlang:"
    )
    await edit(call, text, kb(*grid(buttons, 2), nav()))


@router.callback_query(F.data.startswith("br:"))
async def brand(call: CallbackQuery):
    _, idx, page = call.data.split(":")
    group = GROUPS[int(idx)]
    items = [p for p in await canboso.catalog() if p.group == group]
    if not items:
        return await edit(call, "😔 Bu brendda hozir mahsulot qolmadi.", kb(nav("shop")))
    prices = await _price_map(items)
    items.sort(key=lambda p: prices[p.key])
    pages = (len(items) + PAGE - 1) // PAGE
    page = max(0, min(int(page), pages - 1))
    chunk = items[page * PAGE : (page + 1) * PAGE]
    rows = [[b(f"{brands.short(p.title, 34)} · {pricing.fmt(prices[p.key])}", f"pr:{p.key}")] for p in chunk]
    icon = brands.ICONS.get(group, "📦")
    text = (
        f"{icon} <b>{esc(group)}</b>\n{LINE}\n"
        f"📦 {len(items)} ta mahsulot · narxi {pricing.fmt(min(prices.values()))} dan\n\n"
        "👇 Tarifni tanlang:"
    )
    await edit(call, text, kb(*rows, pager(f"br:{idx}", page, pages), nav("shop")))


# ───────────── Moonum: Telegram raqamlar ─────────────


@router.callback_query(F.data == "num")
async def numbers(call: CallbackQuery):
    if await _off(call, moonum.NAME):
        return
    lines = [f"📱 <b>Telegram raqamlar</b>\n{LINE}", "Yangi Telegram akkaunt ochish uchun virtual raqam.",
             "Kirish kodi shu botga <b>avtomatik</b> keladi.\n"]
    for num, (name, icon, desc) in moonum.SERVERS.items():
        lines.append(f"{icon} <b>{name}</b> — {desc}")
    lines.append("\n👇 Turini tanlang:")
    rows = [[b(f"{icon} {name}", f"ns:{num}:0", style="primary" if num == 1 else None)] for num, (name, icon, _) in moonum.SERVERS.items()]
    await edit(call, "\n".join(lines), kb(*rows, nav()))


@router.callback_query(F.data.startswith("ns:"))
async def server(call: CallbackQuery):
    _, num, page = call.data.split(":")
    num = int(num)
    try:
        items = await moonum.countries(num)
    except ProviderError as ex:
        return await edit(call, f"😔 Ro'yxatni yuklab bo'lmadi.\n<i>{esc(ex)}</i>", kb([b("🔄 Qayta urinish", call.data)], nav("num")))
    name, icon, desc = moonum.SERVERS[num]
    if not items:
        return await edit(call, f"{icon} <b>{name}</b>\n\n😔 Hozir raqamlar yo'q. Keyinroq urinib ko'ring.", kb(nav("num")))
    prices = await _price_map(items)
    pages = (len(items) + NUM_PAGE - 1) // NUM_PAGE
    page = max(0, min(int(page), pages - 1))
    chunk = items[page * NUM_PAGE : (page + 1) * NUM_PAGE]
    buttons = [b(f"{p.icon} {brands.short(p.title.split(' (')[0], 14)} · {prices[p.key] // 1000}k", f"pr:{p.key}") for p in chunk]
    text = (
        f"{icon} <b>{name}</b>\n{LINE}\n{desc}\n\n"
        f"🌍 {len(items)} ta davlat · narxi {pricing.fmt(min(prices.values()))} dan\n"
        "👇 Davlatni tanlang (k = ming so'm):"
    )
    await edit(call, text, kb(*grid(buttons, 2), pager(f"ns:{num}", page, pages), nav("num")))


# ───────────── Fragment: Telegram Stars va Premium ─────────────


@router.callback_query(F.data == "stars")
async def stars_menu(call: CallbackQuery, state: FSMContext):
    await state.clear()
    if await _off(call, fragment.NAME):
        return
    text = (
        f"⭐️ <b>Telegram Stars va Premium</b>\n{LINE}\n"
        "Rasmiy Fragment orqali — istalgan @username ga bir necha soniyada.\n\n"
        "⭐️ <b>Stars</b> — kanal/bot to'lovlari, sovg'alar va reaksiyalar uchun\n"
        "💎 <b>Premium</b> — tezkor yuklash, stikerlar, 4 GB fayl va boshqa imkoniyatlar\n\n"
        "👇 Tanlang:"
    )
    await edit(call, text, kb([b("⭐️ Telegram Stars", "st_list", style="primary")], [b("💎 Telegram Premium", "pm_list", style="primary")], nav()))


@router.callback_query(F.data == "st_list")
async def stars_list(call: CallbackQuery, state: FSMContext):
    await state.clear()
    try:
        items = await fragment.stars_catalog()
    except ProviderError as ex:
        return await edit(call, f"😔 Stars narxlarini olib bo'lmadi.\n<i>{esc(ex)}</i>", kb([b("🔄 Qayta urinish", "st_list")], nav("stars")))
    prices = await _price_map(items)
    def num(n: int) -> str:
        return f"{n:,}".replace(",", " ")

    popular = {100, 500, 1000}
    rows = [
        [b(f"⭐️ {num(p.extra['amount'])} Stars — {num(prices[p.key])} so'm", f"pr:{p.key}",
           style="primary" if p.extra["amount"] in popular else None)]
        for p in items
    ]
    text = "⭐️ <b>Telegram Stars</b>\n👇 Paketni tanlang:"
    await edit(call, text, kb(*rows, [b("✍️ Boshqa miqdor", "st_custom", style="success")], nav("stars")))


@router.callback_query(F.data == "st_custom")
async def stars_custom(call: CallbackQuery, state: FSMContext):
    await state.set_state(Buy.stars_amount)
    await edit(
        call,
        f"✍️ <b>Nechta Stars kerak?</b>\n\n{fragment.MIN_STARS} dan {fragment.MAX_STARS:,} gacha son yuboring, masalan <code>320</code>".replace(",", " "),
        cancel_kb("st_list"),
    )


@router.message(Buy.stars_amount, F.text)
async def stars_custom_amount(message: Message, state: FSMContext):
    digits = re.sub(r"\D", "", message.text)
    if not digits or not fragment.MIN_STARS <= int(digits) <= fragment.MAX_STARS:
        return await message.answer(
            f"❗️ {fragment.MIN_STARS} dan {fragment.MAX_STARS} gacha son yuboring:", reply_markup=cancel_kb("st_list")
        )
    await state.clear()
    p = await services.get_product(f"{fragment.PREFIX}st:{int(digits)}")
    if p is None:
        return await message.answer("😔 Hozir Stars narxini olib bo'lmadi. Keyinroq urinib ko'ring.", reply_markup=kb(nav("stars")))
    text, markup = await card_view(message.from_user.id, p)
    await message.answer(text, reply_markup=markup)


@router.callback_query(F.data == "pm_list")
async def premium_list(call: CallbackQuery, state: FSMContext):
    await state.clear()
    try:
        items = await fragment.premium_catalog()
    except ProviderError as ex:
        return await edit(call, f"😔 Premium narxlarini olib bo'lmadi.\n<i>{esc(ex)}</i>", kb([b("🔄 Qayta urinish", "pm_list")], nav("stars")))
    prices = await _price_map(items)
    rows = [[b(f"💎 {p.extra['months']} oy — {pricing.fmt(prices[p.key])}", f"pr:{p.key}", style="success" if p.extra["months"] == 12 else None)] for p in items]
    text = (
        f"💎 <b>Telegram Premium</b>\n{LINE}\n"
        "✅ Rasmiy obuna — Fragment orqali sovg'a sifatida\n"
        "✅ Akkaunt paroli kerak emas, faqat @username\n"
        "✅ Bir necha soniyada faollashadi\n\n"
        "👇 Muddatni tanlang:"
    )
    await edit(call, text, kb(*rows, nav("stars")))


# ───────────── Mahsulot kartasi ─────────────


def _back(p: Product) -> str:
    if p.provider == fragment.NAME:
        return "pm_list" if p.extra["kind"] == "premium" else "st_list"
    if p.provider == moonum.NAME:
        return f"ns:{p.extra['server']}:0"
    return f"br:{GROUPS.index(p.group)}:0"


def _clean_desc(text: str, limit: int = 650) -> str:
    text = re.sub(r"\n{3,}", "\n\n", text.strip())
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "…"


async def card_view(user_id: int, p: Product) -> tuple[str, object]:
    price, manual = await pricing.sell_price(p.provider, p.key, p.usd)
    if p.provider == fragment.NAME:
        if p.extra["kind"] == "premium":
            body = (
                f"💎 <b>{esc(p.title)}</b>\n{LINE}\n"
                "Rasmiy Telegram Premium obunasi Fragment orqali sovg'a qilinadi.\n\n"
                "✅ Faqat @username kerak — parol so'ralmaydi\n✅ Bir necha soniyada faollashadi\n"
                "❗️ Akkauntda Premium allaqachon bo'lsa, sotib bo'lmaydi"
            )
        else:
            body = (
                f"⭐️ <b>{esc(p.title)}</b>\n{LINE}\n"
                "Rasmiy Telegram Stars — Fragment orqali.\n\n"
                "✅ Istalgan @username ga yuboriladi\n✅ Bir necha soniyada tushadi\n"
                "💫 Kanal/bot to'lovlari, sovg'alar, reaksiyalar uchun"
            )
    elif p.provider == moonum.NAME:
        name, sicon, desc = moonum.SERVERS[p.extra["server"]]
        body = (
            f"{p.icon} <b>{esc(p.title)}</b>\n{sicon} {name}\n{LINE}\n"
            f"ℹ️ {desc}\n\n"
            "✅ Raqam darhol beriladi\n✅ Kirish kodi botga avtomatik keladi\n"
            "⏱ Kodni 120 daqiqa ichida oling\n"
            "❗️ Raqam berilgach pul qaytarilmaydi; berilmasa — avtomatik qaytadi"
        )
    else:
        delivery = "⚡ Darhol, avtomatik" if not p.needs else "🕐 1–24 soat ichida faollashtiriladi"
        need = {"email": "\n📧 Xariddan oldin email so'raladi", "accounts": "\n👤 Xariddan oldin akkauntingiz so'raladi"}.get(p.needs, "")
        body = (
            f"{p.icon} <b>{esc(p.title)}</b>\n{LINE}\n"
            f"<blockquote expandable>{esc(_clean_desc(p.description)) or 'Tavsif yo‘q'}</blockquote>\n"
            f"🚚 Yetkazish: {delivery}{need}"
        )
    stock = f"\n📦 Omborda: <b>{p.stock:,}</b> ta".replace(",", " ") if p.stock is not None else ""
    text = f"{body}\n{stock}\n\n💎 Narx: <b>{pricing.fmt(price)}</b>"
    rows = [[b(f"✅ Sotib olish — {pricing.fmt(price)}", f"buy:{p.key}", style="success")]]
    if is_admin(user_id):
        cost = p.usd * await pricing.usd_rate()
        auto = await pricing.auto_price(p.provider, p.usd)
        text += (
            f"\n\n🔧 <b>Admin</b>: tannarx ${p.usd:.2f} ≈ {pricing.fmt(cost)}\n"
            f"Foyda: <b>{pricing.fmt(price - cost)}</b> · {'✏️ qo‘lda narx' if manual else '🤖 avto narx'} (avto: {pricing.fmt(auto)})"
        )
        admin_row = [b("✏️ Narxni o'zgartirish", f"op:{p.key}", style="primary")]
        if manual:
            admin_row.append(b("♻️ Avto narx", f"or:{p.key}"))
        rows.append(admin_row)
    rows.append(nav(_back(p)))
    return text, kb(*rows)


@router.callback_query(F.data.startswith("pr:"))
async def card(call: CallbackQuery, state: FSMContext):
    await state.clear()
    p = await services.get_product(call.data[3:])
    if p is None:
        return await call.answer("😔 Bu mahsulot tugagan yoki o'zgargan", show_alert=True)
    text, markup = await card_view(call.from_user.id, p)
    await edit(call, text, markup)


# ───────────── Sotib olish ─────────────

PROMPTS = {
    "email": "📧 <b>Email manzilingizni yuboring</b>\n\nObuna shu emailga ulanadi (taklifnoma keladi).\nMasalan: <code>ism@gmail.com</code>",
    "username": "👤 <b>Kimga yuboramiz?</b>\n\nTelegram <b>@username</b> ni yuboring (masalan <code>@durov</code>).\n"
                "Username bo'lmasa — Telegram sozlamalarida o'rnating.",
    "accounts": "👤 <b>Akkauntingizni yuboring</b>\n\nTa'minotchi shu akkauntga tarifni ulaydi.\n"
                "Mahsulot tavsifida qaysi ma'lumot kerakligi yozilgan (odatda: <code>email | parol</code>).",
}


@router.callback_query(F.data.startswith("buy:"))
async def buy(call: CallbackQuery, state: FSMContext):
    p = await services.get_product(call.data[4:])
    if p is None:
        return await call.answer("😔 Bu mahsulot tugagan", show_alert=True)
    if p.needs:
        await state.set_state(Buy.input)
        await state.update_data(key=p.key, field=p.needs)
        rows = []
        if p.needs == "username" and call.from_user.username:
            rows.append([b(f"🙋 O'zimga — @{call.from_user.username}", f"self:{p.key}", style="success")])
        rows.append([b("✖️ Bekor qilish", f"pr:{p.key}", style="danger")])
        return await edit(call, PROMPTS[p.needs], kb(*rows))
    await confirm(call, state, p)


async def _recipient(p: Product, username: str, state: FSMContext) -> tuple[str | None, str | None]:
    name, error = await fragment.check_recipient(p, username)
    if name:
        await state.update_data(value=username.lstrip("@"), name=name)
    return name, error


@router.callback_query(F.data.startswith("self:"))
async def buy_self(call: CallbackQuery, state: FSMContext):
    p = await services.get_product(call.data[5:])
    if p is None or not call.from_user.username:
        return await call.answer("😔 Topilmadi", show_alert=True)
    await call.answer("🔎 Tekshirilmoqda…")
    await state.update_data(key=p.key, field="username")
    name, error = await _recipient(p, call.from_user.username, state)
    if error:
        return await edit(call, f"❗️ {esc(error)}\n\nBoshqa @username yuboring:", cancel_kb(f"pr:{p.key}"))
    text, markup = await confirm_view(call.from_user.id, p, call.from_user.username, name)
    await edit(call, text, markup)


@router.message(Buy.input, F.text)
async def buy_input(message: Message, state: FSMContext):
    data = await state.get_data()
    value = message.text.strip()
    if data["field"] == "email" and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", value):
        return await message.answer("❗️ Email noto'g'ri. Qaytadan yuboring:", reply_markup=cancel_kb(f"pr:{data['key']}"))
    if len(value) > 300:
        return await message.answer("❗️ Juda uzun. Qisqaroq yuboring:")
    p = await services.get_product(data["key"])
    if p is None:
        await state.clear()
        return await message.answer("😔 Bu mahsulot tugagan.", reply_markup=kb(nav()))
    name = None
    if data["field"] == "username":
        value = value.split("/")[-1].lstrip("@")
        wait = await message.answer("🔎 Tekshirilmoqda…")
        name, error = await _recipient(p, value, state)
        await wait.delete()
        if error:
            return await message.answer(f"❗️ {esc(error)}\n\nQaytadan yuboring:", reply_markup=cancel_kb(f"pr:{p.key}"))
    else:
        await state.update_data(value=value)
    text, markup = await confirm_view(message.from_user.id, p, value, name)
    await message.answer(text, reply_markup=markup)


async def confirm_view(user_id: int, p: Product, value: str | None = None, name: str | None = None):
    price, _ = await pricing.sell_price(p.provider, p.key, p.usd)
    bal = await db.balance(user_id)
    lines = [f"🧾 <b>Buyurtmani tasdiqlang</b>\n{LINE}", f"{p.icon} {esc(p.title)}"]
    if p.needs == "username" and value:
        lines.append(f"👤 Qabul qiluvchi: <b>{esc(name or value)}</b> (@{esc(value)})")
    elif value:
        lines.append(f"📝 Ma'lumot: <code>{esc(value)}</code>")
    lines += ["", f"💎 Narx: <b>{pricing.fmt(price)}</b>", f"💰 Balansingiz: {pricing.fmt(bal)}"]
    if bal < price:
        lines += ["", f"⚠️ Mablag' yetarli emas. Yana <b>{pricing.fmt(price - bal)}</b> kerak."]
        return "\n".join(lines), kb(
            [b("💳 Hisobni to'ldirish", f"topup:{price - bal}", style="success")], nav(f"pr:{p.key}")
        )
    lines.append(f"📉 Xariddan keyin: {pricing.fmt(bal - price)}")
    return "\n".join(lines), kb(
        [b("✅ Tasdiqlash va to'lash", f"ok:{p.key}", style="success")],
        [b("✖️ Bekor qilish", f"pr:{p.key}", style="danger")],
    )


async def confirm(call: CallbackQuery, state: FSMContext, p: Product):
    text, markup = await confirm_view(call.from_user.id, p)
    await edit(call, text, markup)


@router.callback_query(F.data.startswith("ok:"))
async def pay(call: CallbackQuery, state: FSMContext):
    key = call.data[3:]
    uid = call.from_user.id
    if uid in _busy:
        return await call.answer("⏳ Oldingi buyurtma bajarilmoqda…", show_alert=True)
    p = await services.get_product(key)
    if p is None:
        return await call.answer("😔 Bu mahsulot tugagan", show_alert=True)
    data = await state.get_data()
    value = data.get("value") if data.get("key") == key else None
    if p.needs and not value:
        return await buy(call, state)
    await state.clear()
    _busy.add(uid)
    try:
        await edit(call, f"⏳ <b>Buyurtma bajarilmoqda…</b>\n\n{p.icon} {esc(p.title)}\n\nBir necha soniya kuting.")
        res = await services.buy(
            call.bot, call.from_user, p,
            email=value if p.needs == "email" else None,
            account=value if p.needs == "accounts" else None,
            username=value if p.needs == "username" else None,
        )
    finally:
        _busy.discard(uid)
    if res.text == "insufficient":
        text, markup = await confirm_view(uid, p, value)
        return await call.message.edit_text(text, reply_markup=markup)
    if not res.ok:
        return await call.message.edit_text(res.text, reply_markup=kb([b("🛍 Boshqa mahsulot", _back(p))], nav()))
    order = await db.get_order(res.order_id)
    rows = []
    if order["status"] == db.WAIT_CODE:
        rows.append([b("🔄 Kodni tekshirish", f"code:{order['id']}", style="primary")])
        if order["delivery"]:
            rows.append([b("📋 Raqamni nusxalash", copy=order["delivery"])])
    rows.append([b("📦 Buyurtmalarim", "orders:0"), b("🏠 Bosh menyu", "home")])
    head = "🎉 <b>Xaridingiz uchun rahmat!</b>\n\n" if order["status"] != db.REVIEW else ""
    await call.message.edit_text(head + services.order_text(order), reply_markup=kb(*rows))


@router.callback_query(F.data.startswith("code:"))
async def check_code(call: CallbackQuery):
    order = await db.get_order(int(call.data.split(":")[1]))
    if order is None or (order["user_id"] != call.from_user.id and not is_admin(call.from_user.id)):
        return await call.answer("Topilmadi", show_alert=True)
    if order["status"] == db.WAIT_CODE:
        await workers.check_moonum(call.bot, order, notify=False)
        order = await db.get_order(order["id"])
    if order["status"] == db.WAIT_CODE:
        return await call.answer("⏳ Kod hali kelmadi. Telegramda kod so'raganingizga ishonch hosil qiling.", show_alert=True)
    await edit(call, services.order_text(order), kb([b("📦 Buyurtmalarim", "orders:0"), b("🏠 Bosh menyu", "home")]))


# ───────────── Admin: narxni o'zgartirish (kartadan) ─────────────


@router.callback_query(F.data.startswith("op:"))
async def price_edit(call: CallbackQuery, state: FSMContext):
    if not is_admin(call.from_user.id):
        return await call.answer()
    p = await services.get_product(call.data[3:])
    if p is None:
        return await call.answer("Topilmadi", show_alert=True)
    price, _ = await pricing.sell_price(p.provider, p.key, p.usd)
    cost = p.usd * await pricing.usd_rate()
    await state.set_state(Admin.input)
    await state.update_data(field="price", key=p.key, title=f"{p.icon} {p.title}")
    await edit(
        call,
        f"✏️ <b>Yangi narx</b>\n{LINE}\n{p.icon} {esc(p.title)}\n\n"
        f"Hozirgi narx: <b>{pricing.fmt(price)}</b>\nTannarx: {pricing.fmt(cost)}\n\n"
        "Yangi narxni so'mda yuboring (masalan <code>125000</code>):",
        cancel_kb(f"pr:{p.key}"),
    )


@router.callback_query(F.data.startswith("or:"))
async def price_reset(call: CallbackQuery):
    if not is_admin(call.from_user.id):
        return await call.answer()
    key = call.data[3:]
    await db.drop_override(key)
    p = await services.get_product(key)
    if p is None:
        return await call.answer("♻️ Avto narx tiklandi", show_alert=True)
    text, markup = await card_view(call.from_user.id, p)
    await edit(call, text, markup)


__all__ = ["router", "card_view", "asyncio"]
