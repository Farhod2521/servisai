from aiogram.fsm.state import State, StatesGroup


class Buy(StatesGroup):
    input = State()      # email, akkaunt yoki @username kiritish
    stars_amount = State()


class Topup(StatesGroup):
    amount = State()
    receipt = State()


class Admin(StatesGroup):
    input = State()      # qaysi maydon — state data["field"] da
    broadcast = State()
