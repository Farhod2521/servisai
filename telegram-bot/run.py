"""Botni ishga tushirish:  python run.py"""

import asyncio
import logging
import sys

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.types import BotCommand, BotCommandScopeChat

from app import db, handlers, workers
from app.config import settings
from app.middleware import UserMiddleware


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if not settings.bot_token:
        sys.exit("BOT_TOKEN .env da yo'q")
    await db.connect()
    bot = Bot(settings.bot_token, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    dp = Dispatcher()
    dp.message.outer_middleware(UserMiddleware())
    dp.callback_query.outer_middleware(UserMiddleware())
    dp.include_router(handlers.setup())

    await bot.set_my_commands([BotCommand(command="start", description="🏠 Bosh menyu")])
    for admin_id in settings.admin_ids:
        try:
            await bot.set_my_commands(
                [BotCommand(command="start", description="🏠 Bosh menyu"), BotCommand(command="admin", description="👑 Admin panel")],
                scope=BotCommandScopeChat(chat_id=admin_id),
            )
        except Exception:  # noqa: BLE001 — admin hali botga yozmagan
            pass
    await bot.set_my_description(
        "✨ AI obunalar (ChatGPT, Claude, Gemini, Cursor, Canva…) va Telegram raqamlar — avtomatik, 24/7.\n\n👇 «Start» ni bosing"
    )
    await bot.set_my_short_description("🤖 AI obunalar va 📱 Telegram raqamlar — darhol, avtomatik")

    worker = asyncio.create_task(workers.run(bot))
    try:
        await bot.delete_webhook(drop_pending_updates=False)
        await dp.start_polling(bot)
    finally:
        worker.cancel()
        await db.close()
        await bot.session.close()


if __name__ == "__main__":
    asyncio.run(main())
