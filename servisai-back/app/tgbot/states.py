from aiogram.fsm.state import State, StatesGroup


class Buy(StatesGroup):
    input = State()      # email, akkaunt yoki @username


class TopUpFlow(StatesGroup):
    amount = State()
    receipt = State()


class Admin(StatesGroup):
    input = State()      # maydon — state data["field"] da
    broadcast = State()
