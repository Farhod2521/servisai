"""Telegram bot — kod app/tgbot/ paketida. Ishga tushirish: python -m app.bot"""

import asyncio

from .tgbot import main

if __name__ == "__main__":
    asyncio.run(main())
