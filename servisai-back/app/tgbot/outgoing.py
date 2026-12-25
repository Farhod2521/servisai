"""Botdan chiqayotgan har bir so'rov: matn va tugmalar mijoz tilida, belgilar premium emoji bilan.

Telegram premium emojini rad etsa (bot egasida Premium yo'q), xabar oddiy emojilar bilan qayta yuboriladi.
"""

from aiogram import Bot
from aiogram.client.session.middlewares.base import BaseRequestMiddleware
from aiogram.exceptions import TelegramBadRequest
from aiogram.methods import AnswerCallbackQuery, TelegramMethod

from .. import bot_text


class Outgoing(BaseRequestMiddleware):
    async def __call__(self, make_request, bot: Bot, method: TelegramMethod):
        if isinstance(method, AnswerCallbackQuery):
            text = bot_text.translate(method.text, bot_text.current_lang.get(), short=True)
            return await make_request(bot, method.model_copy(update={"text": text}) if text != method.text else method)

        fields = [f for f in ("text", "caption") if isinstance(getattr(method, f, None), str)]
        markup = getattr(method, "reply_markup", None)
        chat_id = getattr(method, "chat_id", None)
        if chat_id is None or not (fields or markup):
            return await make_request(bot, method)

        lang = await bot_text.lang_of(chat_id)
        ids = await bot_text.emoji_ids() if bot_text.premium_ok() else {}

        def build(ids: dict) -> TelegramMethod:
            update = {f: bot_text.decorate(bot_text.translate(getattr(method, f), lang), ids) for f in fields}
            if markup is not None:
                raw = markup.model_dump(exclude_none=True)
                update["reply_markup"] = type(markup).model_validate(bot_text.dress(raw, lang, ids))
            return method.model_copy(update=update)

        plain = build({})
        rich = build(ids) if ids else plain
        if rich == plain:
            return await make_request(bot, plain)
        try:
            return await make_request(bot, rich)
        except TelegramBadRequest as ex:
            if "not modified" in ex.message:
                raise
            result = await make_request(bot, plain)
            bot_text.premium_failed(ex.message)  # oddiy emoji bilan o'tdi — demak sabab premium emoji
            return result
