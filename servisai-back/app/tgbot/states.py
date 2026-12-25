from aiogram.fsm.state import State, StatesGroup


class Buy(StatesGroup):
    input = State()      # email, akkaunt yoki @username
    phone = State()      # to'lashdan oldin telefon raqam (ixtiyoriy)


class TopUpFlow(StatesGroup):
    amount = State()
    receipt = State()


class Admin(StatesGroup):
    input = State()      # maydon — state data["field"] da
    broadcast = State()
    emoji = State()      # /sozlash — ketma-ket premium emojilar
