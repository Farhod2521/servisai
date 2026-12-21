"""Admin panel: narxlar, ustama, kurs, to'lovlar, statistika, xabar yuborish."""

import asyncio
import re
import time

from aiogram import F, Router
from aiogram.filters import Command
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, Message, TelegramObject

from .. import db, pricing, services
from ..config import is_admin
from ..providers import PROVIDER_NAMES, ProviderError, canboso, fragment, moonum
from ..states import Admin
from ..ui import LINE, STATUS, b, cancel_kb, esc, grid, kb, nav, pager
from .common import edit

router = Router(name="admin")


class AdminOnly:
    """Faqat adminlar uchun filtr."""

    def __call__(self, event: TelegramObject) -> bool:
        return bool(getattr(event, "from_user", None)) and is_admin(event.from_user.id)


router.message.filter(AdminOnly())
router.callback_query.filter(AdminOnly())


def panel_kb():
    return kb(
        [b("📊 Statistika", "a_stats", style="primary"), b("💼 API balanslar", "a_api", style="primary")],
        [b("💹 Ustamalar", "a_markup"), b("💱 Dollar kursi", "a_rate")],
        [b("✏️ Qo'lda narxlar", "a_ovr:0"), b("🔌 Xizmatlar", "a_srv")],
        [b("⏳ To'lovlar", "a_tops"), b("🧾 Buyurtmalar", "a_ord:0")],
        [b("💳 To'lov kartasi", "a_set:card"), b("🆘 Yordam kontakti", "a_set:support")],
        [b("💸 Balans berish", "a_set:give"), b("📣 Xabar yuborish", "a_bc", style="success")],
        [b("🔄 Katalogni yangilash", "a_refresh")],
        nav(),
    )


async def panel_text() -> str:
    users = await db.scalar("SELECT COUNT(*) FROM users")
    pending = await db.scalar("SELECT COUNT(*) FROM topups WHERE status = 'pending'")
    review = await db.scalar("SELECT COUNT(*) FROM orders WHERE status = ?", db.REVIEW)
    rate = await pricing.usd_rate()
    manual = await db.get_float("usd_rate") > 0
    alerts = ""
    if pending:
        alerts += f"\n🔔 Tasdiqlanmagan to'lovlar: <b>{pending}</b>"
    if review:
        alerts += f"\n🔍 Tekshirish kerak buyurtmalar: <b>{review}</b>"
    return (
        f"👑 <b>Admin panel</b>\n{LINE}\n"
        f"👥 Foydalanuvchilar: <b>{users}</b>\n"
        f"💱 Kurs: <b>{rate:,.0f}</b> so'm {'(qo‘lda)' if manual else '(Markaziy bank)'}\n"
        f"💹 Ustama: Canboso <b>{await db.get_setting('markup:canboso')}%</b> · "
        f"Moonum <b>{await db.get_setting('markup:moonum')}%</b> · "
        f"Fragment <b>{await db.get_setting('markup:fragment')}%</b>"
        f"{alerts}"
    ).replace(",", " ")


@router.message(Command("admin"))
async def admin_cmd(message: Message, state: FSMContext):
    await state.clear()
    await message.answer(await panel_text(), reply_markup=panel_kb())


@router.callback_query(F.data == "adm")
async def panel(call: CallbackQuery, state: FSMContext):
    await state.clear()
    await edit(call, await panel_text(), panel_kb())


# ───────────── Statistika va API ─────────────


@router.callback_query(F.data == "a_stats")
async def stats(call: CallbackQuery):
    day = int(time.time()) - 86400
    rate = await pricing.usd_rate()

    async def period(since: int):
        r = await db.fetchone(
            "SELECT COUNT(*) n, COALESCE(SUM(price),0) s, COALESCE(SUM(cost_usd),0) c FROM orders "
            "WHERE status != ? AND created_at >= ?", db.CANCELLED, since,
        )
        return r["n"], r["s"], r["s"] - r["c"] * rate

    n1, s1, p1 = await period(day)
    n0, s0, p0 = await period(0)
    users = await db.scalar("SELECT COUNT(*) FROM users")
    new = await db.scalar("SELECT COUNT(*) FROM users WHERE created_at >= ?", day)
    balances = await db.scalar("SELECT COALESCE(SUM(balance),0) FROM users")
    tops = await db.scalar("SELECT COALESCE(SUM(amount),0) FROM topups WHERE status = 'approved'")
    text = (
        f"📊 <b>Statistika</b>\n{LINE}\n"
        f"👥 Foydalanuvchilar: <b>{users}</b> (+{new} bugun)\n\n"
        f"📅 <b>So'nggi 24 soat</b>\n🛒 {n1} ta sotuv · {pricing.fmt(s1)}\n💚 Foyda ≈ {pricing.fmt(p1)}\n\n"
        f"🗂 <b>Jami</b>\n🛒 {n0} ta sotuv · {pricing.fmt(s0)}\n💚 Foyda ≈ {pricing.fmt(p0)}\n\n"
        f"💳 Tasdiqlangan to'lovlar: {pricing.fmt(tops)}\n"
        f"👛 Mijozlar balansidagi pul: {pricing.fmt(balances)}"
    )
    await edit(call, text, kb(nav("adm")))


@router.callback_query(F.data == "a_api")
async def api_balances(call: CallbackQuery):
    await call.answer("⏳ Tekshirilmoqda…")
    cb, mn, fw = await asyncio.gather(canboso.balance(), moonum.balance(), fragment.wallet())
    fr_usd = await fragment.balance() if fw else None
    rate = await pricing.usd_rate()

    def line(name: str, val: float | None) -> str:
        if val is None:
            return f"{name}: ❌ javob yo'q"
        warn = " ⚠️ <b>to'ldiring!</b>" if val < 5 else ""
        return f"{name}: <b>${val:.2f}</b> ≈ {pricing.fmt(val * rate)}{warn}"

    text = (
        f"💼 <b>Ta'minotchi hamyonlari</b>\n{LINE}\n"
        f"{line('🛍 Canboso', cb)}\n{line('📱 Moonum', mn)}\n"
        + (
            f"⭐️ Fragment: <b>{fw[0]:.2f} TON</b>" + (f" ≈ ${fr_usd:.2f}" if fr_usd is not None else "")
            + (" ⚠️ <b>to'ldiring!</b>" if fw[0] < 3 else "")
            + f"\n<code>{esc(fw[1])}</code>\n\n"
            if fw else "⭐️ Fragment: ❌ hamyonga ulanib bo'lmadi\n\n"
        )
        + "ℹ️ Hamyonda pul bo'lmasa xarid o'tmaydi va mijoz puli avtomatik qaytariladi."
    )
    await edit(call, text, kb([b("🔄 Yangilash", "a_api")], nav("adm")))


@router.callback_query(F.data == "a_refresh")
async def refresh(call: CallbackQuery):
    await call.answer("🔄 Yangilanmoqda…")
    msgs = []
    try:
        msgs.append(f"🛍 Canboso: {len(await canboso.catalog(force=True))} ta mahsulot")
    except ProviderError as ex:
        msgs.append(f"🛍 Canboso: ❌ {esc(ex)}")
    try:
        msgs.append(f"⭐️ Fragment: {len(await fragment.stars_catalog(force=True))} Stars paketi, "
                    f"{len(await fragment.premium_catalog(force=True))} Premium tarifi")
    except ProviderError as ex:
        msgs.append(f"⭐️ Fragment: ❌ {esc(ex)}")
    for num in moonum.SERVERS:
        try:
            msgs.append(f"📱 Moonum {num}: {len(await moonum.countries(num, force=True))} ta davlat")
        except ProviderError as ex:
            msgs.append(f"📱 Moonum {num}: ❌ {esc(ex)}")
    await edit(call, "🔄 <b>Katalog yangilandi</b>\n" + LINE + "\n" + "\n".join(msgs), kb(nav("adm")))


# ───────────── Ustama, kurs, xizmatlar ─────────────


@router.callback_query(F.data == "a_markup")
async def markup(call: CallbackQuery):
    rate = await pricing.usd_rate()
    lines = [f"💹 <b>Ustamalar</b>\n{LINE}", "Sotuv narxi = tannarx × kurs × (1 + ustama%)\n"]
    for prov in services.PROVIDERS:
        m = await db.get_float(f"markup:{prov}")
        lines.append(f"{PROVIDER_NAMES[prov]}: <b>{m:g}%</b> · masalan $10 → {pricing.fmt(pricing.round_uzs(10 * rate * (1 + m / 100)))}")
    lines.append("\nℹ️ Qo'lda qo'yilgan narxlarga ustama ta'sir qilmaydi.")
    await edit(
        call, "\n".join(lines),
        kb([b("✏️ Canboso %", "a_set:markup:canboso"), b("✏️ Moonum %", "a_set:markup:moonum")],
           [b("✏️ Fragment %", "a_set:markup:fragment")], nav("adm")),
    )


@router.callback_query(F.data == "a_rate")
async def rate(call: CallbackQuery):
    current = await pricing.usd_rate()
    manual = await db.get_float("usd_rate")
    text = (
        f"💱 <b>Dollar kursi</b>\n{LINE}\nHozir: <b>{current:,.0f}</b> so'm\n"
        f"Rejim: {'✏️ qo‘lda' if manual > 0 else '🏦 Markaziy bank (avtomatik)'}"
    ).replace(",", " ")
    rows = [[b("✏️ Kursni qo'lda kiritish", "a_set:rate", style="primary")]]
    if manual > 0:
        rows.append([b("🏦 Avtomatik kursga qaytish", "a_rate_auto")])
    await edit(call, text, kb(*rows, nav("adm")))


@router.callback_query(F.data == "a_rate_auto")
async def rate_auto(call: CallbackQuery):
    await db.set_setting("usd_rate", "0")
    await rate(call)


@router.callback_query(F.data == "a_srv")
async def services_view(call: CallbackQuery):
    rows = []
    lines = [f"🔌 <b>Xizmatlar</b>\n{LINE}"]
    for prov, mod in services.PROVIDERS.items():
        on = await db.get_setting(f"enabled:{prov}") == "1"
        key_ok = mod.enabled()
        lines.append(f"{PROVIDER_NAMES[prov]}: {'🟢 yoqiq' if on and key_ok else '🔴 o‘chiq'}{'' if key_ok else ' (API kalit yo‘q)'}")
        rows.append([b(f"{'🔴 O‘chirish' if on else '🟢 Yoqish'} — {prov}", f"a_tg:{prov}", style="danger" if on else "success")])
    await edit(call, "\n".join(lines), kb(*rows, nav("adm")))


@router.callback_query(F.data.startswith("a_tg:"))
async def toggle(call: CallbackQuery):
    prov = call.data.split(":")[1]
    on = await db.get_setting(f"enabled:{prov}") == "1"
    await db.set_setting(f"enabled:{prov}", "0" if on else "1")
    await services_view(call)


# ───────────── Qo'lda narxlar ─────────────


@router.callback_query(F.data.startswith("a_ovr:"))
async def overrides(call: CallbackQuery):
    await show_overrides(call, int(call.data.split(":")[1]))


async def show_overrides(call: CallbackQuery, page: int):
    rows = await db.fetchall("SELECT product_key, price, title FROM price_overrides ORDER BY updated_at DESC")
    text = (
        f"✏️ <b>Qo'lda qo'yilgan narxlar</b> — {len(rows)} ta\n{LINE}\n"
        "Narxni o'zgartirish uchun do'konda mahsulotni oching va <b>«✏️ Narxni o'zgartirish»</b> ni bosing.\n"
        "Bu yerda bosib — avto narxga qaytarasiz."
    )
    per = 10
    pages = max(1, (len(rows) + per - 1) // per)
    chunk = rows[page * per : (page + 1) * per]
    buttons = [[b(f"♻️ {r['title'][:28]} · {pricing.fmt(r['price'])}", f"a_ovd:{r['product_key']}")] for r in chunk]
    await edit(call, text, kb(*buttons, pager("a_ovr", page, pages), [b("🛍 Do'konga", "shop"), b("📱 Raqamlar", "num")], nav("adm")))


@router.callback_query(F.data.startswith("a_ovd:"))
async def override_drop(call: CallbackQuery):
    await db.drop_override(call.data[6:])
    await call.answer("♻️ Avto narx tiklandi")
    await show_overrides(call, 0)


# ───────────── Kiritish (narx, ustama, kurs, karta...) ─────────────

PROMPTS = {
    "rate": "💱 1 USD necha so'm? Masalan <code>12750</code>\n(<code>0</code> — avtomatik kurs)",
    "card": "💳 Karta raqami va egasini yuboring:\n<code>8600 1234 5678 9012 | Ism Familiya</code>",
    "support": "🆘 Yordam uchun Telegram username yuboring, masalan <code>@Servisaiuz</code>",
    "give": "💸 Foydalanuvchi ID va summani yuboring:\n<code>123456789 50000</code>\n(ayirish uchun minus: <code>123456789 -50000</code>)",
}


@router.callback_query(F.data.startswith("a_set:"))
async def ask(call: CallbackQuery, state: FSMContext):
    parts = call.data.split(":")
    field = parts[1]
    await state.set_state(Admin.input)
    if field == "markup":
        prov = parts[2]
        await state.update_data(field="markup", provider=prov)
        current = await db.get_setting(f"markup:{prov}")
        return await edit(
            call, f"💹 {PROVIDER_NAMES[prov]}\nHozirgi ustama: <b>{current}%</b>\n\nYangi ustamani % da yuboring (masalan <code>30</code>):",
            cancel_kb("a_markup"),
        )
    await state.update_data(field=field)
    await edit(call, PROMPTS[field], cancel_kb("adm"))


@router.message(Admin.input, F.text)
async def save(message: Message, state: FSMContext):
    data = await state.get_data()
    field, text = data["field"], message.text.strip()
    number = text.replace(" ", "").replace(",", ".")
    back = kb([b("👑 Admin panel", "adm")])

    if field == "price":
        digits = re.sub(r"\D", "", text)
        if not digits or int(digits) < 100:
            return await message.answer("❗️ Narxni so'mda raqam bilan yuboring, masalan <code>125000</code>")
        await db.set_override(data["key"], int(digits), data.get("title", ""))
        await state.clear()
        p = await services.get_product(data["key"])
        if p:
            from .shop import card_view

            card, markup = await card_view(message.from_user.id, p)
            return await message.answer("✅ <b>Narx saqlandi!</b>\n\n" + card, reply_markup=markup)
        return await message.answer(f"✅ Narx saqlandi: {pricing.fmt(int(digits))}", reply_markup=back)

    if field == "markup":
        try:
            value = float(number.rstrip("%"))
            assert -50 <= value <= 1000
        except (ValueError, AssertionError):
            return await message.answer("❗️ Foizni raqamda yuboring, masalan <code>30</code>")
        await db.set_setting(f"markup:{data['provider']}", f"{value:g}")
        await state.clear()
        return await message.answer(f"✅ {PROVIDER_NAMES[data['provider']]} ustamasi: <b>{value:g}%</b>", reply_markup=kb([b("💹 Ustamalar", "a_markup")], [b("👑 Admin panel", "adm")]))

    if field == "rate":
        try:
            value = float(number)
            assert value == 0 or 1000 <= value <= 100_000
        except (ValueError, AssertionError):
            return await message.answer("❗️ Kursni raqamda yuboring, masalan <code>12750</code>")
        await db.set_setting("usd_rate", f"{value:g}")
        await state.clear()
        return await message.answer("✅ Kurs saqlandi" + (" (avtomatik)" if value == 0 else f": {value:,.0f} so'm".replace(",", " ")), reply_markup=back)

    if field == "card":
        number_part, _, holder = text.partition("|")
        card = re.sub(r"\D", "", number_part)
        if len(card) < 12:
            return await message.answer("❗️ Karta raqami noto'g'ri. Namuna: <code>8600 1234 5678 9012 | Ism Familiya</code>")
        pretty = " ".join(card[i : i + 4] for i in range(0, len(card), 4))
        await db.set_setting("card_number", pretty)
        await db.set_setting("card_holder", holder.strip())
        await state.clear()
        return await message.answer(f"✅ Karta saqlandi: <code>{pretty}</code> {esc(holder.strip())}", reply_markup=back)

    if field == "support":
        username = text.lstrip("@").split("/")[-1]
        if not re.fullmatch(r"[A-Za-z0-9_]{4,32}", username):
            return await message.answer("❗️ Username noto'g'ri, masalan <code>@Servisaiuz</code>")
        await db.set_setting("support", "@" + username)
        await state.clear()
        return await message.answer(f"✅ Yordam kontakti: @{username}", reply_markup=back)

    if field == "give":
        m = re.fullmatch(r"(\d+)\s+(-?\d[\d ]*)", text)
        if not m:
            return await message.answer("❗️ Namuna: <code>123456789 50000</code>")
        uid, amount = int(m.group(1)), int(m.group(2).replace(" ", ""))
        if await db.get_user(uid) is None:
            return await message.answer("❗️ Bunday foydalanuvchi botda yo'q (avval /start bosishi kerak).")
        await db.change_balance(uid, amount, "admin", f"admin {message.from_user.id}")
        await state.clear()
        try:
            sign = "qo'shildi ✅" if amount > 0 else "ayirildi"
            await message.bot.send_message(uid, f"💰 Hisobingizga <b>{pricing.fmt(abs(amount))}</b> {sign}\nBalans: <b>{pricing.fmt(await db.balance(uid))}</b>")
        except Exception:  # noqa: BLE001
            pass
        return await message.answer(f"✅ {uid}: {pricing.fmt(amount)} · balans {pricing.fmt(await db.balance(uid))}", reply_markup=back)

    if field.startswith("topup:"):
        digits = re.sub(r"\D", "", text)
        if not digits:
            return await message.answer("❗️ Summani raqamda yuboring")
        await state.clear()
        return await approve_topup(message, int(field.split(":")[1]), int(digits))


# ───────────── To'lovlar ─────────────


async def approve_topup(event, topup_id: int, amount: int | None = None) -> None:
    bot = event.bot
    changed = await db.execute(
        "UPDATE topups SET status = 'approved', amount = COALESCE(?, amount) WHERE id = ? AND status = 'pending'",
        amount, topup_id,
    )
    t = await db.fetchone("SELECT * FROM topups WHERE id = ?", topup_id)
    reply = event.message.answer if isinstance(event, CallbackQuery) else event.answer
    if not changed:
        await reply(f"ℹ️ To'lov #{topup_id} allaqachon ko'rib chiqilgan ({t['status'] if t else '?'}).")
        return
    await db.change_balance(t["user_id"], t["amount"], "topup", f"to'lov #{topup_id}")
    bal = await db.balance(t["user_id"])
    try:
        await bot.send_message(
            t["user_id"],
            f"✅ <b>To'lov tasdiqlandi!</b>\n\n💵 +{pricing.fmt(t['amount'])}\n💰 Balans: <b>{pricing.fmt(bal)}</b>\n\nXaridlaringiz uchun rahmat 💙",
            reply_markup=kb([b("🛍 Xarid qilish", "shop", style="primary")], [b("📱 Telegram raqamlar", "num")]),
        )
    except Exception:  # noqa: BLE001
        pass
    await reply(f"✅ To'lov #{topup_id} tasdiqlandi: {pricing.fmt(t['amount'])} → <code>{t['user_id']}</code>")


@router.callback_query(F.data.startswith("tp_ok:"))
async def tp_ok(call: CallbackQuery):
    await call.answer()
    await approve_topup(call, int(call.data.split(":")[1]))
    try:
        await call.message.edit_reply_markup(reply_markup=kb([b("✅ Tasdiqlandi", "noop", style="success")]))
    except Exception:  # noqa: BLE001
        pass


@router.callback_query(F.data.startswith("tp_amt:"))
async def tp_amount(call: CallbackQuery, state: FSMContext):
    topup_id = int(call.data.split(":")[1])
    await state.set_state(Admin.input)
    await state.update_data(field=f"topup:{topup_id}")
    await call.answer()
    await call.message.answer(f"✏️ To'lov #{topup_id}: haqiqiy tushgan summani yuboring:", reply_markup=cancel_kb("adm"))


@router.callback_query(F.data.startswith("tp_no:"))
async def tp_no(call: CallbackQuery):
    topup_id = int(call.data.split(":")[1])
    changed = await db.execute("UPDATE topups SET status = 'rejected' WHERE id = ? AND status = 'pending'", topup_id)
    await call.answer("❌ Rad etildi" if changed else "Allaqachon ko'rib chiqilgan", show_alert=not changed)
    if changed:
        t = await db.fetchone("SELECT * FROM topups WHERE id = ?", topup_id)
        support = await db.get_setting("support")
        try:
            await call.bot.send_message(
                t["user_id"],
                f"❌ <b>To'lov #{topup_id} tasdiqlanmadi</b>\n\nChek topilmadi yoki summa mos kelmadi."
                + (f"\nSavollar bo'lsa: {support}" if support else ""),
            )
        except Exception:  # noqa: BLE001
            pass
        try:
            await call.message.edit_reply_markup(reply_markup=kb([b("❌ Rad etilgan", "noop", style="danger")]))
        except Exception:  # noqa: BLE001
            pass


@router.callback_query(F.data == "a_tops")
async def pending_topups(call: CallbackQuery):
    rows = await db.fetchall("SELECT * FROM topups WHERE status = 'pending' ORDER BY id LIMIT 10")
    if not rows:
        return await edit(call, f"⏳ <b>To'lovlar</b>\n{LINE}\n✨ Tasdiqlanmagan to'lov yo'q.", kb(nav("adm")))
    await edit(call, f"⏳ <b>Tasdiqlanmagan to'lovlar</b> — {len(rows)} ta\n{LINE}\nCheklar quyida 👇", kb(nav("adm")))
    for t in rows:
        markup = kb(
            [b(f"✅ {pricing.fmt(t['amount'])} tasdiqlash", f"tp_ok:{t['id']}", style="success")],
            [b("✏️ Boshqa summa", f"tp_amt:{t['id']}"), b("❌ Rad etish", f"tp_no:{t['id']}", style="danger")],
        )
        caption = f"💳 To'lov #{t['id']} · <code>{t['user_id']}</code> · {pricing.fmt(t['amount'])}"
        try:
            await call.message.answer_photo(t["photo"], caption=caption, reply_markup=markup)
        except Exception:  # noqa: BLE001 — hujjat bo'lishi mumkin
            await call.message.answer_document(t["photo"], caption=caption, reply_markup=markup)


# ───────────── Buyurtmalar ─────────────


@router.callback_query(F.data.startswith("a_ord:"))
async def all_orders(call: CallbackQuery):
    page = int(call.data.split(":")[1])
    per = 10
    total = await db.scalar("SELECT COUNT(*) FROM orders")
    pages = max(1, (total + per - 1) // per)
    rows = await db.fetchall(
        "SELECT id, title, price, status FROM orders ORDER BY (status = ?) DESC, id DESC LIMIT ? OFFSET ?",
        db.REVIEW, per, page * per,
    )
    buttons = [[b(f"{STATUS.get(r['status'], '•')[:1]} #{r['id']} · {r['title'][:22]} · {r['price'] // 1000}k", f"ord:{r['id']}")] for r in rows]
    await edit(call, f"🧾 <b>Barcha buyurtmalar</b> — {total} ta\n{LINE}\n🔍 — tekshirish kerak", kb(*buttons, pager("a_ord", page, pages), nav("adm")))


@router.callback_query(F.data.startswith("a_ref:"))
async def order_refund(call: CallbackQuery):
    order_id = int(call.data.split(":")[1])
    if not await db.refund_order(order_id, f"admin {call.from_user.id} qaytardi"):
        return await call.answer("Bu buyurtmani qaytarib bo'lmaydi", show_alert=True)
    order = await db.get_order(order_id)
    await call.answer("↩️ Pul qaytarildi")
    try:
        await call.bot.send_message(
            order["user_id"],
            f"↩️ <b>Buyurtma #{order_id} bekor qilindi</b>\n{esc(order['title'])}\n\n💰 {pricing.fmt(order['price'])} hisobingizga qaytarildi.",
        )
    except Exception:  # noqa: BLE001
        pass
    await edit(call, services.order_text(order, admin=True), kb(nav("a_ord:0")))


@router.callback_query(F.data.startswith("a_done:"))
async def order_done(call: CallbackQuery):
    order_id = int(call.data.split(":")[1])
    await db.update_order(order_id, status=db.COMPLETED)
    order = await db.get_order(order_id)
    await call.answer("✅ Bajarildi deb belgilandi")
    try:
        await call.bot.send_message(order["user_id"], "✅ <b>Buyurtmangiz bajarildi!</b>\n\n" + services.order_text(order))
    except Exception:  # noqa: BLE001
        pass
    await edit(call, services.order_text(order, admin=True), kb(nav("a_ord:0")))


# ───────────── Xabar yuborish ─────────────


@router.callback_query(F.data == "a_bc")
async def broadcast_ask(call: CallbackQuery, state: FSMContext):
    await state.set_state(Admin.broadcast)
    users = await db.scalar("SELECT COUNT(*) FROM users WHERE banned = 0")
    await edit(call, f"📣 <b>Xabar yuborish</b>\n{LINE}\n{users} ta foydalanuvchiga yuboriladi.\n\nXabarni yuboring (matn, rasm, video — istalgan):", cancel_kb("adm"))


@router.message(Admin.broadcast)
async def broadcast(message: Message, state: FSMContext):
    await state.clear()
    ids = [r["id"] for r in await db.fetchall("SELECT id FROM users WHERE banned = 0")]
    status = await message.answer(f"📣 Yuborilmoqda… 0 / {len(ids)}")

    async def run():
        ok = fail = 0
        for i, uid in enumerate(ids, 1):
            try:
                await message.copy_to(uid)
                ok += 1
            except Exception:  # noqa: BLE001
                fail += 1
            await asyncio.sleep(0.05)
            if i % 50 == 0:
                try:
                    await status.edit_text(f"📣 Yuborilmoqda… {i} / {len(ids)}")
                except Exception:  # noqa: BLE001
                    pass
        await status.edit_text(f"✅ <b>Yuborildi</b>\n\n📬 Yetdi: {ok}\n🚫 Yetmadi: {fail}", reply_markup=kb([b("👑 Admin panel", "adm")]))

    asyncio.create_task(run())


@router.message(Command("ban", "unban"))
async def ban(message: Message):
    parts = message.text.split()
    if len(parts) != 2 or not parts[1].isdigit():
        return await message.answer("Namuna: <code>/ban 123456789</code>")
    flag = 1 if parts[0].startswith("/ban") else 0
    await db.execute("UPDATE users SET banned = ? WHERE id = ?", flag, int(parts[1]))
    await message.answer(("🚫 Bloklandi: " if flag else "✅ Blokdan chiqarildi: ") + parts[1])
