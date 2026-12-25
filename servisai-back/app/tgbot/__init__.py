"""Telegram bot (sayt bilan bitta baza): do'kon, Stars/Premium, raqamlar, hisob, saytga kirish, admin panel.

Ishga tushirish: python -m app.bot
"""

import asyncio
import logging
from typing import Any, Awaitable, Callable

from aiogram import BaseMiddleware, Bot, Dispatcher, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.types import BotCommand, BotCommandScopeChat, CallbackQuery, Message, TelegramObject
from sqlalchemy import select

from .. import bot_text, integrations
from ..config import settings
from ..database import SessionLocal
from ..models import User
from . import admin, common, emoji, shop, support, wallet
from .outgoing import Outgoing
from .ui import is_admin

log = logging.getLogger("servisai.bot")


class Guard(BaseMiddleware):
    """Faqat shaxsiy chat (admin guruhida — faqat adminlarning mijozga javobi va tugmalari); admin o'chirib qo'ygan (is_active=False) foydalanuvchi botdan foydalana olmaydi."""

    async def __call__(self, handler: Callable[[TelegramObject, dict], Awaitable[Any]], event: TelegramObject, data: dict) -> Any:
        user = getattr(event, "from_user", None)
        if user is None or user.is_bot:
            return None
        chat = event.chat if isinstance(event, Message) else event.message.chat if event.message else None
        if chat is not None and chat.type != "private":
            if not is_admin(user.id) or isinstance(event, Message) and not await support.reply_target(event):
                return None
        bot_text.current_lang.set(await bot_text.lang_of(user.id))
        if not is_admin(user.id):
            async with SessionLocal() as session:
                active = await session.scalar(select(User.is_active).where(User.telegram_id == user.id))
            if active is False:
                if isinstance(event, CallbackQuery):
                    await event.answer("🚫 Hisobingiz bloklangan", show_alert=True)
                return None
        return await handler(event, data)


def build() -> Dispatcher:
    dp = Dispatcher()
    dp.message.outer_middleware(Guard())
    dp.callback_query.outer_middleware(Guard())
    root = Router(name="root")
    # Tartib muhim: buyruqlar va pastki klaviatura istalgan holatda ishlashi uchun support va common birinchi,
    # mijoz xabarini adminga yuboruvchi tail — eng oxirgi
    root.include_routers(support.router, common.router, emoji.router, admin.router, shop.router, wallet.router, support.tail)
    dp.include_router(root)
    return dp


COMMANDS = {
    "uz": [("start", "Boshlash"), ("katalog", "Xizmatlar katalogi"), ("narxlar", "Narxlar ro'yxati"), ("tolov", "To'lov usullari"),
           ("savol", "Savol-javob"), ("admin", "Adminga yozish"), ("til", "Til / Язык")],
    "ru": [("start", "Начать"), ("katalog", "Каталог услуг"), ("narxlar", "Прайс-лист"), ("tolov", "Способы оплаты"),
           ("savol", "Вопросы и ответы"), ("admin", "Написать админу"), ("til", "Til / Язык")],
}
ADMIN_COMMANDS = [
    ("start", "Bosh menyu"), ("admin", "Admin panel"), ("buyurtmalar", "Oxirgi 10 buyurtma"), ("statistika", "Statistika"),
    ("yangila", "Katalog va narxlarni yangilash"), ("sozlash", "Premium emojilarni sozlash"), ("emoji", "Premium emojilar ro'yxati"),
    ("emoji_test", "Premium emojini tekshirish"), ("til", "Til / Язык"), ("id", "Telegram ID"),
]
DESCRIPTION = {
    "uz": "✨ AI obunalar (ChatGPT, Claude, Gemini, CapCut, Canva…), Telegram Stars va Premium, Telegram raqamlar — avtomatik, 24/7.\n\n"
          "💳 To'lov: Click, Payme, Uzcard, Humo\n🌐 servisai.uz bilan bitta hisob.\n\n👇 «Start» ni bosing",
    "ru": "✨ AI подписки (ChatGPT, Claude, Gemini, CapCut, Canva…), Telegram Stars и Premium, номера Telegram — автоматически, 24/7.\n\n"
          "💳 Оплата: Click, Payme, Uzcard, Humo\n🌐 Один счёт с сайтом servisai.uz.\n\n👇 Нажмите «Start»",
}
ABOUT = {
    "uz": "🤖 AI obunalar · ⭐️ Stars va Premium · 📱 raqamlar — servisai.uz",
    "ru": "🤖 AI подписки · ⭐️ Stars и Premium · 📱 номера — servisai.uz",
}


def _commands(items: list[tuple[str, str]]) -> list[BotCommand]:
    return [BotCommand(command=c, description=d) for c, d in items]


async def setup_profile(bot: Bot) -> None:
    try:
        for lang, code in (("uz", None), ("ru", "ru")):
            await bot.set_my_commands(_commands(COMMANDS[lang]), language_code=code)
            await bot.set_my_description(DESCRIPTION[lang], language_code=code)
            await bot.set_my_short_description(ABOUT[lang], language_code=code)
    except Exception:  # noqa: BLE001
        log.warning("Bot profilini yangilab bo'lmadi", exc_info=True)
    for admin_id in settings.admin_telegram_id_list:
        try:
            await bot.set_my_commands(_commands(ADMIN_COMMANDS), scope=BotCommandScopeChat(chat_id=admin_id))
        except Exception:  # noqa: BLE001 — admin hali botga yozmagan
            pass


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    try:
        await integrations.refresh()  # admin paneldagi token / adminlar
    except Exception:  # noqa: BLE001
        log.exception("Integratsiyalarni o'qib bo'lmadi — .env qiymatlari ishlatiladi")
    if not settings.telegram_bot_token:
        log.error("Bot tokeni yo'q (.env yoki admin panel → Integratsiyalar) — kiritilishini kutamiz")
        while not settings.telegram_bot_token:
            await asyncio.sleep(integrations.REFRESH_EVERY)
            try:
                await integrations.refresh()
            except Exception:  # noqa: BLE001
                pass
    bot = Bot(settings.telegram_bot_token, default=DefaultBotProperties(parse_mode="HTML"))
    bot.session.middleware(Outgoing())
    await setup_profile(bot)
    await bot.delete_webhook(drop_pending_updates=False)
    # Token paneldan almashtirilsa — bot o'zini qayta ishga tushiradi (Docker yangi token bilan ko'taradi)
    watcher = asyncio.create_task(integrations.run_refresher(("telegram_bot_token",), "bot"))
    try:
        await build().start_polling(bot)
    finally:
        watcher.cancel()
