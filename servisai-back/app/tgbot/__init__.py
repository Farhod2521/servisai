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

from .. import integrations
from ..config import settings
from ..database import SessionLocal
from ..models import User
from . import admin, common, shop, wallet
from .ui import is_admin

log = logging.getLogger("servisai.bot")


class Guard(BaseMiddleware):
    """Faqat shaxsiy chat; admin o'chirib qo'ygan (is_active=False) foydalanuvchi botdan foydalana olmaydi."""

    async def __call__(self, handler: Callable[[TelegramObject, dict], Awaitable[Any]], event: TelegramObject, data: dict) -> Any:
        user = getattr(event, "from_user", None)
        if user is None or user.is_bot:
            return None
        if isinstance(event, Message) and event.chat.type != "private":
            return None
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
    # Tartib muhim: /start istalgan holatda ishlashi uchun common birinchi
    root.include_routers(common.router, admin.router, shop.router, wallet.router)
    dp.include_router(root)
    return dp


async def setup_profile(bot: Bot) -> None:
    try:
        await bot.set_my_commands([BotCommand(command="start", description="🏠 Bosh menyu")])
        await bot.set_my_description(
            "✨ AI obunalar (ChatGPT, Claude, Gemini, Cursor, Canva…), Telegram Stars va Premium, Telegram raqamlar — "
            "avtomatik, 24/7.\n\n🌐 servisai.uz bilan bitta hisob.\n\n👇 «Start» ni bosing"
        )
        await bot.set_my_short_description("🤖 AI obunalar · ⭐️ Stars va Premium · 📱 raqamlar — servisai.uz")
    except Exception:  # noqa: BLE001
        log.warning("Bot profilini yangilab bo'lmadi", exc_info=True)
    for admin_id in settings.admin_telegram_id_list:
        try:
            await bot.set_my_commands(
                [BotCommand(command="start", description="🏠 Bosh menyu"), BotCommand(command="admin", description="👑 Admin panel")],
                scope=BotCommandScopeChat(chat_id=admin_id),
            )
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
    await setup_profile(bot)
    await bot.delete_webhook(drop_pending_updates=False)
    # Token paneldan almashtirilsa — bot o'zini qayta ishga tushiradi (Docker yangi token bilan ko'taradi)
    watcher = asyncio.create_task(integrations.run_refresher(("telegram_bot_token",), "bot"))
    try:
        await build().start_polling(bot)
    finally:
        watcher.cancel()
