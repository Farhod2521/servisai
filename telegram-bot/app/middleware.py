"""Har bir so'rovda foydalanuvchini bazaga yozadi, bloklanganlarni to'xtatadi."""

from typing import Any, Awaitable, Callable

from aiogram import BaseMiddleware
from aiogram.types import CallbackQuery, Message, TelegramObject

from . import db
from .config import is_admin


class UserMiddleware(BaseMiddleware):
    async def __call__(self, handler: Callable[[TelegramObject, dict], Awaitable[Any]], event: TelegramObject, data: dict) -> Any:
        user = getattr(event, "from_user", None)
        if user is None or user.is_bot:
            return await handler(event, data)
        if isinstance(event, Message) and event.chat.type != "private":
            return None  # bot faqat shaxsiy chatda ishlaydi
        await db.upsert_user(user.id, user.full_name, user.username)
        row = await db.get_user(user.id)
        if row["banned"] and not is_admin(user.id):
            if isinstance(event, CallbackQuery):
                await event.answer("🚫 Siz bloklangansiz", show_alert=True)
            return None
        return await handler(event, data)
