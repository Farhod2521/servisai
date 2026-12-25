"""Admin panel (botda): narxlar, ustamalar, kurs, to'lovlar, buyurtmalar, statistika, xabar yuborish.

Barcha o'zgarishlar sayt bazasiga yoziladi — sayt va bot bir xil narx bilan sotadi.
"""

import asyncio
import html
import logging
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from aiogram import F, Router
from aiogram.filters import Command
from aiogram.fsm.context import FSMContext
from aiogram.types import CallbackQuery, FSInputFile, InlineKeyboardMarkup, Message, TelegramObject
from sqlalchemy import case, func, select
from sqlalchemy.orm import selectinload

from .. import app_settings, bot_text
from ..database import SessionLocal
from ..models import Order, OrderEvent, OrderStatus, Product, TopUp, TopUpStatus, TransactionType, User
from ..notify import notify_order_status, notify_topup_result, order_keyboard, user_contact
from ..stock import give_back, was_auto_delivered
from ..supplier import client as canboso
from ..supplier import fragment, moonum
from ..supplier import sync as canboso_sync
from ..wallet import TopUpAlreadyReviewed, change_balance, review_topup
from .common import order_text
from .states import Admin
from .ui import LINE, b, cancel_kb, esc, is_admin, kb, nav, pager, show, som

log = logging.getLogger("servisai.bot.admin")
router = Router(name="admin")

SOURCES = {"canboso": "🛍 Canboso — obunalar", "moonum": "📱 Moonum — raqamlar", "fragment": "⭐️ Fragment — Stars/Premium"}
PAID = (OrderStatus.paid, OrderStatus.processing, OrderStatus.completed)


class AdminOnly:
    def __call__(self, event: TelegramObject) -> bool:
        user = getattr(event, "from_user", None)
        return bool(user) and is_admin(user.id)


router.message.filter(AdminOnly())
router.callback_query.filter(AdminOnly())


# ───────────── Yordamchilar ─────────────


async def resync(source: str | None = None) -> list[str]:
    """Narx siyosati o'zgarganda katalogni darhol qayta hisoblaydi (sayt ham yangilanadi)."""
    out = []
    jobs = {
        "canboso": (canboso.enabled, canboso_sync.sync),
        "moonum": (moonum.enabled, moonum.sync),
        "fragment": (fragment.enabled, fragment.sync),
    }
    for name, (on, job) in jobs.items():
        if source not in (None, name) or not on():
            continue
        try:
            async with SessionLocal() as session:
                res = await job(session)
            if isinstance(res, dict):
                out.append(f"{SOURCES[name]}: +{res.get('created', 0)} ~{res.get('updated', 0)}")
            else:
                out.append(f"{SOURCES[name]}: +{res.created} ~{res.updated} −{res.hidden}")
        except Exception as ex:  # noqa: BLE001
            log.warning("Sinxronlash %s: %s", name, ex)
            out.append(f"{SOURCES[name]}: ❌ {esc(ex)}")
    return out


async def unlock_price(pid: str) -> str | None:
    async with SessionLocal() as session:
        p = await session.get(Product, pid)
        if p is None:
            return None
        p.supplier_meta = {k: v for k, v in (p.supplier_meta or {}).items() if k != "price_locked"}
        await session.commit()
        return p.source


def panel_kb():
    return kb(
        [b("📊 Statistika", "a_stats", style="primary"), b("💼 API balanslar", "a_api", style="primary")],
        [b("💹 Ustamalar", "a_markup"), b("💱 Dollar kursi", "a_rate")],
        [b("🔒 Qo'lda narxlar", "a_lock:0"), b("🔌 Bo'limlar", "a_srv")],
        [b("⏳ To'lovlar", "a_tops"), b("🧾 Buyurtmalar", "a_ord:0")],
        [b("💳 To'lov kartasi", "a_set:card"), b("💸 Balans berish", "a_set:give")],
        [b("📣 Xabar yuborish", "a_bc", style="success"), b("🔄 Katalogni yangilash", "a_refresh")],
        [b("✨ Premium emojilar", "em_list")],
        nav(),
    )


async def panel_text() -> str:
    async with SessionLocal() as session:
        users = await session.scalar(select(func.count(User.id)))
        pending = await session.scalar(select(func.count(TopUp.id)).where(TopUp.status == TopUpStatus.pending))
        stuck = await session.scalar(select(func.count(Order.id)).where(Order.status.in_((OrderStatus.paid, OrderStatus.processing))))
    rate = await canboso.usd_rate()
    manual = await app_settings.get_float("usd_rate")

    async def mk(src: str) -> str:
        v = await app_settings.get_float(f"markup:{src}")
        return "🧠 aqlli" if v is None else f"{v:g}%"

    alerts = ""
    if pending:
        alerts += f"\n🔔 Tasdiqlanmagan to'lovlar: <b>{pending}</b>"
    if stuck:
        alerts += f"\n⏳ Bajarilmagan buyurtmalar: <b>{stuck}</b>"
    return (
        f"👑 <b>Admin panel</b>\n{LINE}\n"
        f"👥 Foydalanuvchilar: <b>{users}</b> (bot + sayt)\n"
        f"💱 Kurs: <b>{rate:,.0f}</b> so'm {'(qo‘lda)' if manual else '(avtomatik)'}\n".replace(",", " ")
        + f"💹 Ustama: Canboso {await mk('canboso')} · Moonum {await mk('moonum')} · Fragment {await mk('fragment')}"
        + alerts
    )


@router.message(Command("admin"))
async def admin_cmd(message: Message, state: FSMContext):
    await state.clear()
    await message.answer(await panel_text(), reply_markup=panel_kb())


@router.callback_query(F.data == "adm")
async def panel(call: CallbackQuery, state: FSMContext):
    await state.clear()
    await show(call, await panel_text(), panel_kb())


# ───────────── Statistika va API ─────────────


@router.message(Command("statistika"))
@router.callback_query(F.data == "a_stats")
async def stats(call: CallbackQuery | Message):
    now = datetime.now(timezone.utc)

    async def period(since):
        async with SessionLocal() as session:
            r = (
                await session.execute(
                    select(func.count(Order.id), func.coalesce(func.sum(Order.price), 0)).where(
                        Order.status.in_(PAID), Order.created_at >= since, Order.paid_from_balance
                    )
                )
            ).one()
        return r[0], r[1]

    d1, d7, d0 = await period(now - timedelta(days=1)), await period(now - timedelta(days=7)), await period(datetime(2000, 1, 1, tzinfo=timezone.utc))
    async with SessionLocal() as session:
        users = await session.scalar(select(func.count(User.id)))
        new = await session.scalar(select(func.count(User.id)).where(User.created_at >= now - timedelta(days=1)))
        balances = await session.scalar(select(func.coalesce(func.sum(User.balance), 0)))
        tops = await session.scalar(select(func.coalesce(func.sum(TopUp.amount), 0)).where(TopUp.status == TopUpStatus.approved))
        by_src = (
            await session.execute(
                select(Product.source, func.count(Order.id), func.coalesce(func.sum(Order.price), 0))
                .join(Product, Product.id == Order.product_id)
                .where(Order.status.in_(PAID))
                .group_by(Product.source)
            )
        ).all()
    src = "\n".join(f"• {SOURCES.get(s, s)}: {n} ta · {som(t)}" for s, n, t in by_src) or "—"
    text = (
        f"📊 <b>Statistika</b>\n{LINE}\n"
        f"👥 Foydalanuvchilar: <b>{users}</b> (+{new} bugun)\n\n"
        f"📅 24 soat: <b>{d1[0]}</b> ta · {som(d1[1])}\n"
        f"🗓 7 kun: <b>{d7[0]}</b> ta · {som(d7[1])}\n"
        f"🗂 Jami: <b>{d0[0]}</b> ta · {som(d0[1])}\n\n"
        f"<b>Bo'limlar bo'yicha:</b>\n{src}\n\n"
        f"💳 Tasdiqlangan to'lovlar: {som(tops)}\n👛 Mijozlar balansida: {som(balances)}"
    )
    await show(call, text, kb(nav("adm")))


@router.callback_query(F.data == "a_api")
async def api_balances(call: CallbackQuery):
    await call.answer("⏳ Tekshirilmoqda…")
    cb, mn, fw = await asyncio.gather(
        canboso.fetch_balance() if canboso.enabled() else asyncio.sleep(0),
        moonum.fetch_balance() if moonum.enabled() else asyncio.sleep(0),
        fragment.wallet(),
    )

    def line(name: str, val, enabled: bool) -> str:
        if not enabled:
            return f"{name}: ⚪️ kalit yo'q (o'chiq)"
        if val is None:
            return f"{name}: ❌ javob yo'q"
        return f"{name}: <b>${val:.2f}</b>" + (" ⚠️ <b>to'ldiring!</b>" if val < 5 else "")

    frag = (
        f"⭐️ Fragment: <b>{fw[0]:.2f} TON</b>" + (" ⚠️ <b>to'ldiring!</b>" if fw[0] < 3 else "") + f"\n<code>{esc(fw[1])}</code>"
        if fw else f"⭐️ Fragment: {'❌ hamyonga ulanib bo‘lmadi' if fragment.enabled() else '⚪️ sozlanmagan'}"
    )
    text = (
        f"💼 <b>Ta'minotchi hamyonlari</b>\n{LINE}\n"
        f"{line('🛍 Canboso', cb, canboso.enabled())}\n{line('📱 Moonum', mn, moonum.enabled())}\n{frag}\n\n"
        "ℹ️ Hamyonda pul bo'lmasa xarid o'tmaydi va mijoz puli avtomatik qaytariladi."
    )
    await show(call, text, kb([b("🔄 Yangilash", "a_api")], nav("adm")))


@router.message(Command("yangila"))
@router.callback_query(F.data == "a_refresh")
async def refresh(call: CallbackQuery | Message):
    await call.answer("🔄 Yangilanmoqda…")
    lines = await resync()
    await show(call, "🔄 <b>Katalog yangilandi</b>\n" + LINE + "\n" + ("\n".join(lines) or "Hech bir bo'lim yoqilmagan"), kb(nav("adm")))


# ───────────── Ustama, kurs, bo'limlar ─────────────


@router.callback_query(F.data == "a_markup")
async def markup(call: CallbackQuery):
    lines = [f"💹 <b>Ustamalar</b>\n{LINE}", "🧠 <b>Aqlli narx</b> — arzon mahsulotda foyda ko'proq, qimmatda kamroq,",
             "rasmiy narxdan arzonroq. Foiz qo'ysangiz — hamma mahsulotga bir xil ustama.\n"]
    rows = []
    for src in SOURCES:
        v = await app_settings.get_float(f"markup:{src}")
        lines.append(f"{SOURCES[src]}: <b>{'🧠 aqlli narx' if v is None else f'{v:g}%'}</b>")
        row = [b(f"✏️ {src.capitalize()} %", f"a_set:markup:{src}")]
        if v is not None and src != "fragment":
            row.append(b("🧠 Aqlli narx", f"a_smart:{src}"))
        rows.append(row)
    lines.append("\nℹ️ 🔒 Qo'lda qo'yilgan narxlarga ustama ta'sir qilmaydi.")
    await show(call, "\n".join(lines), kb(*rows, nav("adm")))


@router.callback_query(F.data.startswith("a_smart:"))
async def smart(call: CallbackQuery):
    src = call.data.split(":")[1]
    await app_settings.put(f"markup:{src}", "")
    await call.answer("🧠 Aqlli narx yoqildi, narxlar yangilanmoqda…")
    await resync(src)
    await markup(call)


@router.callback_query(F.data == "a_rate")
async def rate(call: CallbackQuery):
    current = await canboso.usd_rate()
    manual = await app_settings.get_float("usd_rate")
    text = (
        f"💱 <b>Dollar kursi</b>\n{LINE}\nHozir: <b>{current:,.0f}</b> so'm\n".replace(",", " ")
        + f"Rejim: {'✏️ qo‘lda' if manual else '🏦 Markaziy bank (avtomatik)'}"
    )
    rows = [[b("✏️ Kursni qo'lda kiritish", "a_set:rate", style="primary")]]
    if manual:
        rows.append([b("🏦 Avtomatik kursga qaytish", "a_rate_auto")])
    await show(call, text, kb(*rows, nav("adm")))


@router.callback_query(F.data == "a_rate_auto")
async def rate_auto(call: CallbackQuery):
    await app_settings.put("usd_rate", "")
    await call.answer("🏦 Avtomatik kurs, narxlar yangilanmoqda…")
    await resync()
    await rate(call)


@router.callback_query(F.data == "a_srv")
async def sections(call: CallbackQuery):
    lines, rows = [f"🔌 <b>Bo'limlar</b>\n{LINE}", "O'chirilgan bo'lim botda ham, saytda ham sotilmaydi.\n"], []
    keys = {"canboso": canboso.enabled(), "moonum": moonum.enabled(), "fragment": fragment.enabled()}
    for src, name in SOURCES.items():
        on = await app_settings.enabled(src)
        lines.append(f"{name}: {'🟢 yoqiq' if on and keys[src] else '🔴 o‘chiq'}{'' if keys[src] else ' (API kalit yo‘q)'}")
        rows.append([b(f"{'🔴 O‘chirish' if on else '🟢 Yoqish'} — {src}", f"a_tg:{src}", style="danger" if on else "success")])
    await show(call, "\n".join(lines), kb(*rows, nav("adm")))


@router.callback_query(F.data.startswith("a_tg:"))
async def toggle(call: CallbackQuery):
    src = call.data.split(":")[1]
    await app_settings.put(f"enabled:{src}", "0" if await app_settings.enabled(src) else "1")
    await sections(call)


# ───────────── Qo'lda narxlar ─────────────


@router.callback_query(F.data.startswith("a_lock:"))
async def locked(call: CallbackQuery):
    page = int(call.data.split(":")[1])
    async with SessionLocal() as session:
        rows = (
            await session.scalars(
                select(Product).where(Product.supplier_meta["price_locked"].as_boolean().is_(True)).order_by(Product.name)
            )
        ).all()
    per = 10
    pages = max(1, (len(rows) + per - 1) // per)
    buttons = [[b(f"♻️ {p.name[:26]} · {som(p.price)}", f"a_unl:{p.id}")] for p in rows[page * per : (page + 1) * per]]
    text = (
        f"🔒 <b>Qo'lda qo'yilgan narxlar</b> — {len(rows)} ta\n{LINE}\n"
        "Narxni o'zgartirish: do'konda mahsulotni oching → <b>«✏️ Narxni o'zgartirish»</b>.\n"
        "Bu yerda bossangiz — avto narxga qaytadi."
    )
    await show(call, text, kb(*buttons, pager("a_lock", page, pages), [b("🛍 Do'kon", "shop"), b("⭐️ Stars", "stars"), b("📱 Raqamlar", "num")], nav("adm")))


@router.callback_query(F.data.startswith("a_unl:"))
async def unlock(call: CallbackQuery):
    source = await unlock_price(call.data[6:])
    await call.answer("♻️ Avto narx tiklanmoqda…")
    if source:
        await resync(source)
    call_data = "a_lock:0"
    await show(call, "♻️ Avto narx tiklandi.", kb([b("🔒 Qo'lda narxlar", call_data)], nav("adm")))


# ───────────── Kiritish ─────────────

PROMPTS = {
    "rate": "💱 1 USD necha so'm? Masalan <code>12750</code>",
    "card": "💳 Karta raqami va egasini yuboring:\n<code>8600 1234 5678 9012 | Ism Familiya</code>",
    "give": "💸 Foydalanuvchi ID (sayt ID yoki Telegram ID) va summani yuboring:\n<code>123 50000</code>\n"
            "(ayirish uchun minus: <code>123 -50000</code>)",
}


@router.callback_query(F.data.startswith("a_set:"))
async def ask(call: CallbackQuery, state: FSMContext):
    parts = call.data.split(":")
    await state.set_state(Admin.input)
    if parts[1] == "markup":
        src = parts[2]
        await state.update_data(field="markup", src=src)
        cur = await app_settings.get_float(f"markup:{src}")
        return await show(
            call,
            f"💹 {SOURCES[src]}\nHozir: <b>{'🧠 aqlli narx' if cur is None else f'{cur:g}%'}</b>\n\n"
            "Yangi ustamani foizda yuboring (masalan <code>20</code>).\nBarcha narxlar shu zahoti qayta hisoblanadi.",
            cancel_kb("a_markup"),
        )
    await state.update_data(field=parts[1])
    await show(call, PROMPTS[parts[1]], cancel_kb("adm"))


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
        async with SessionLocal() as session:
            p = await session.get(Product, data["pid"])
            p.price = int(digits)
            if p.old_price is not None and p.old_price <= p.price:
                p.old_price = None
            if p.source != "own":
                p.supplier_meta = {**(p.supplier_meta or {}), "price_locked": True}
            await session.commit()
            await session.refresh(p)
        await state.clear()
        from .shop import card_view

        card, markup_ = await card_view(message.from_user.id, p)
        return await message.answer("✅ <b>Narx saqlandi</b> (botda va saytda)\n\n" + card, reply_markup=markup_)

    if field == "markup":
        try:
            value = float(number.rstrip("%"))
            assert -20 <= value <= 500
        except (ValueError, AssertionError):
            return await message.answer("❗️ Foizni raqamda yuboring, masalan <code>20</code>")
        await app_settings.put(f"markup:{data['src']}", f"{value:g}")
        await state.clear()
        wait = await message.answer("⏳ Narxlar qayta hisoblanmoqda…")
        res = await resync(data["src"])
        await wait.delete()
        return await message.answer(
            f"✅ {SOURCES[data['src']]} ustamasi: <b>{value:g}%</b>\n" + "\n".join(res),
            reply_markup=kb([b("💹 Ustamalar", "a_markup")], [b("👑 Admin panel", "adm")]),
        )

    if field == "rate":
        try:
            value = float(number)
            assert 1000 <= value <= 100_000
        except (ValueError, AssertionError):
            return await message.answer("❗️ Kursni raqamda yuboring, masalan <code>12750</code>")
        await app_settings.put("usd_rate", f"{value:g}")
        await state.clear()
        wait = await message.answer("⏳ Narxlar qayta hisoblanmoqda…")
        res = await resync()
        await wait.delete()
        return await message.answer(f"✅ Kurs: {value:,.0f} so'm\n".replace(",", " ") + "\n".join(res), reply_markup=back)

    if field == "card":
        num_part, _, holder = text.partition("|")
        digits = re.sub(r"\D", "", num_part)
        if len(digits) < 12:
            return await message.answer("❗️ Namuna: <code>8600 1234 5678 9012 | Ism Familiya</code>")
        pretty = " ".join(digits[i : i + 4] for i in range(0, len(digits), 4))
        await app_settings.put("card_number", pretty)
        await app_settings.put("card_holder", holder.strip())
        await state.clear()
        return await message.answer(f"✅ Karta saqlandi: <code>{pretty}</code> {esc(holder.strip())}", reply_markup=back)

    if field == "give":
        m = re.fullmatch(r"(\d+)\s+(-?\d[\d ]*)", text)
        if not m:
            return await message.answer("❗️ Namuna: <code>123 50000</code>")
        ident, amount = int(m.group(1)), int(m.group(2).replace(" ", ""))
        async with SessionLocal() as session:
            user = await session.scalar(select(User).where((User.id == ident) | (User.telegram_id == ident)))
            if user is None:
                return await message.answer("❗️ Bunday foydalanuvchi topilmadi.")
            try:
                await change_balance(
                    session, user.id, amount, TransactionType.topup if amount > 0 else TransactionType.purchase,
                    note=f"Admin ({message.from_user.full_name})",
                )
            except Exception:  # noqa: BLE001 — balans manfiy bo'lib qolmasin
                return await message.answer("❗️ Balansda buncha pul yo'q.")
            await session.commit()
            await session.refresh(user)
        await state.clear()
        if user.telegram_id:
            sign = "qo'shildi ✅" if amount > 0 else "ayirildi"
            try:
                await message.bot.send_message(user.telegram_id, f"💰 Hisobingizga <b>{som(abs(amount))}</b> {sign}\nBalans: <b>{som(user.balance)}</b>")
            except Exception:  # noqa: BLE001
                pass
        return await message.answer(f"✅ #{user.id} {esc(user.full_name)}: {som(amount)} · balans {som(user.balance)}", reply_markup=back)


# ───────────── To'lovlar ─────────────


@router.callback_query(F.data.startswith("topup:"))
async def review(call: CallbackQuery):
    """Chek ostidagi «Tasdiqlash / Rad etish» (notify.topup_keyboard)."""
    parts = call.data.split(":")
    if len(parts) != 3 or parts[1] not in ("approve", "reject"):
        return await call.answer()
    approve = parts[1] == "approve"
    reviewer = f"@{call.from_user.username}" if call.from_user.username else call.from_user.full_name
    async with SessionLocal() as session:
        try:
            topup = await review_topup(session, int(parts[2]), approve=approve, reviewer=reviewer)
        except LookupError:
            return await call.answer("So'rov topilmadi", show_alert=True)
        except TopUpAlreadyReviewed:
            await call.answer("Bu so'rov allaqachon ko'rib chiqilgan", show_alert=True)
            try:
                await call.message.edit_reply_markup(reply_markup=None)
            except Exception:  # noqa: BLE001
                pass
            return
        await session.commit()
        user = await session.get(User, topup.user_id)
    result = (
        f"\n\n✅ <b>Tasdiqlandi</b> ({html.escape(reviewer)})\nYangi balans: {som(user.balance)}"
        if approve else f"\n\n❌ <b>Rad etildi</b> ({html.escape(reviewer)})"
    )
    try:
        await call.message.edit_caption(caption=(call.message.html_text or "") + result, reply_markup=None)
    except Exception:  # noqa: BLE001
        try:
            await call.message.edit_reply_markup(reply_markup=None)
        except Exception:  # noqa: BLE001
            pass
    await call.answer("Tasdiqlandi" if approve else "Rad etildi")
    await notify_topup_result(topup, user)


@router.callback_query(F.data == "a_tops")
async def pending_topups(call: CallbackQuery):
    async with SessionLocal() as session:
        rows = (
            await session.scalars(
                select(TopUp).options(selectinload(TopUp.user)).where(TopUp.status == TopUpStatus.pending).order_by(TopUp.id).limit(10)
            )
        ).all()
    if not rows:
        return await show(call, f"⏳ <b>To'lovlar</b>\n{LINE}\n✨ Tasdiqlanmagan to'lov yo'q.", kb(nav("adm")))
    await show(call, f"⏳ <b>Tasdiqlanmagan to'lovlar</b> — {len(rows)} ta\n{LINE}\nCheklar quyida 👇", kb(nav("adm")))
    from ..notify import topup_caption

    for t in rows:
        markup_ = kb([b("✅ Tasdiqlash", f"topup:approve:{t.id}", style="success"), b("❌ Rad etish", f"topup:reject:{t.id}", style="danger")])
        caption = topup_caption(t, t.user)
        path = Path(t.receipt_path)
        try:
            if path.is_file() and path.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                await call.message.answer_photo(FSInputFile(path), caption=caption, reply_markup=markup_)
            elif path.is_file():
                await call.message.answer_document(FSInputFile(path), caption=caption, reply_markup=markup_)
            else:
                await call.message.answer(caption + "\n<i>(chek faylini saytdagi admin paneldan ko'ring)</i>", reply_markup=markup_)
        except Exception:  # noqa: BLE001
            await call.message.answer(caption, reply_markup=markup_)


# ───────────── Buyurtmalar ─────────────


@router.callback_query(F.data.startswith("a_ord:"))
async def orders(call: CallbackQuery):
    page, per = int(call.data.split(":")[1]), 10
    open_first = case((Order.status.in_((OrderStatus.paid, OrderStatus.processing)), 0), else_=1)
    async with SessionLocal() as session:
        total = await session.scalar(select(func.count(Order.id)))
        rows = (await session.scalars(select(Order).order_by(open_first, Order.id.desc()).limit(per).offset(page * per))).all()
    pages = max(1, (total + per - 1) // per)
    icons = {OrderStatus.paid: "⏳", OrderStatus.processing: "⚙️", OrderStatus.completed: "✅", OrderStatus.cancelled: "↩️", OrderStatus.pending: "🕐"}
    buttons = [[b(f"{icons[o.status]} {o.number} · {o.product_name[:20]} · {o.price // 1000}k", f"ord:{o.id}")] for o in rows]
    await show(call, f"🧾 <b>Buyurtmalar</b> — {total} ta\n{LINE}\n⏳/⚙️ — bajarilmagan (yuqorida)", kb(*buttons, pager("a_ord", page, pages), nav("adm")))


@router.message(Command("buyurtmalar"))
async def last_orders(message: Message):
    """Oxirgi 10 ta buyurtma: holat tugmalari bilan, Reply qilinsa javob mijozga boradi."""
    async with SessionLocal() as session:
        rows = (await session.scalars(
            select(Order).options(selectinload(Order.events), selectinload(Order.user)).order_by(Order.id.desc()).limit(10)
        )).all()
    if not rows:
        return await message.answer("🧾 Hali buyurtma yo'q.")
    for o in reversed(rows):
        text, markup_ = admin_view(o, o.user)
        sent = await message.answer(text, reply_markup=markup_, disable_web_page_preview=True)
        await bot_text.remember_relay([(sent.chat.id, sent.message_id)], o.user.telegram_id)


def admin_view(o: Order, user: User):
    text = order_text(o, admin=True) + f"\n👤 {user_contact(user)}"
    if user.telegram_id:
        text += "\n\n↩️ Mijozga yozish: shu xabarga Reply qiling"
    markup_ = order_keyboard(o)
    return text, InlineKeyboardMarkup.model_validate(markup_) if markup_ else None


@router.callback_query(F.data.startswith("a_acc:"))
async def accept(call: CallbackQuery):
    order_id = int(call.data.split(":")[1])
    async with SessionLocal() as session:
        current = await session.scalar(select(Order.status).where(Order.id == order_id))
    if current == OrderStatus.processing:
        return await call.answer("Allaqachon qabul qilingan")
    res = await _set_status(order_id, OrderStatus.processing, "Admin buyurtmani qabul qildi")
    if res is None:
        return await call.answer("Bu buyurtmani o'zgartirib bo'lmaydi", show_alert=True)
    o, user = res
    await call.answer("✅ Qabul qilindi")
    await notify_order_status(o, user, o.events[-1].note)
    await show(call, *admin_view(o, user))


async def _set_status(order_id: int, status: OrderStatus, note: str) -> tuple[Order, User] | None:
    async with SessionLocal() as session:
        o = await session.scalar(select(Order).options(selectinload(Order.events)).where(Order.id == order_id).with_for_update(of=Order))
        if o is None or o.status in (OrderStatus.cancelled, OrderStatus.completed):
            return None
        if status == OrderStatus.cancelled:
            if o.paid_from_balance and o.price > 0:
                await change_balance(session, o.user_id, o.price, TransactionType.refund, note=f"{o.number} bekor qilindi", order_id=o.id)
                note += ". Mablag‘ hisobingizga qaytarildi"
            if not await was_auto_delivered(session, o.id):
                await give_back(session, o.product_id, o.quantity)
        o.status = status
        o.events.append(OrderEvent(status=status, note=note))
        await session.commit()
        return o, await session.get(User, o.user_id)


@router.callback_query(F.data.startswith("a_ref:"))
async def refund(call: CallbackQuery):
    res = await _set_status(int(call.data.split(":")[1]), OrderStatus.cancelled, "Admin bekor qildi")
    if res is None:
        return await call.answer("Bu buyurtmani o'zgartirib bo'lmaydi", show_alert=True)
    o, user = res
    await call.answer("↩️ Pul qaytarildi")
    await notify_order_status(o, user, o.events[-1].note)
    await show(call, order_text(o, admin=True), kb(nav("a_ord:0")))


@router.callback_query(F.data.startswith("a_done:"))
async def done(call: CallbackQuery):
    res = await _set_status(int(call.data.split(":")[1]), OrderStatus.completed, "Bajarildi")
    if res is None:
        return await call.answer("Bu buyurtmani o'zgartirib bo'lmaydi", show_alert=True)
    o, user = res
    await call.answer("✅ Bajarildi")
    await notify_order_status(o, user, None)
    await show(call, order_text(o, admin=True), kb(nav("a_ord:0")))


# ───────────── Xabar yuborish ─────────────


@router.callback_query(F.data == "a_bc")
async def broadcast_ask(call: CallbackQuery, state: FSMContext):
    await state.set_state(Admin.broadcast)
    async with SessionLocal() as session:
        n = await session.scalar(select(func.count(User.id)).where(User.telegram_id.is_not(None), User.is_active))
    await show(call, f"📣 <b>Xabar yuborish</b>\n{LINE}\nTelegramdagi {n} ta foydalanuvchiga yuboriladi.\n\nXabarni yuboring (matn, rasm, video):", cancel_kb("adm"))


@router.message(Admin.broadcast)
async def broadcast(message: Message, state: FSMContext):
    await state.clear()
    async with SessionLocal() as session:
        ids = list((await session.scalars(select(User.telegram_id).where(User.telegram_id.is_not(None), User.is_active))).all())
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


# ───────────── Guruh/kanalga e'lon ─────────────


@router.callback_query(F.data.startswith("cp:"))
async def channel_post(call: CallbackQuery):
    from .. import channel

    targets = await channel.chats()
    if not targets:
        return await call.answer("Guruh ko'rsatilmagan (admin panel → Mahsulotlar → Telegram guruh)", show_alert=True)
    async with SessionLocal() as session:
        p = await session.get(Product, call.data[3:])
    if p is None or not p.is_active:
        return await call.answer("Mahsulot saytda ko'rinmaydi", show_alert=True)
    await call.answer("⏳ Yuborilmoqda…")
    errors = [f"{c}: {e}" for c in targets if (e := await channel.send(p, c))]
    if errors:
        await call.message.answer("⚠️ Yuborilmadi:\n" + esc("\n".join(errors)) + "\n\nBot guruhga qo'shilganini (kanalda — admin) tekshiring.")
    else:
        await call.message.answer(f"✅ «{esc(p.name)}» e'loni yuborildi: {esc(', '.join(targets))}")
