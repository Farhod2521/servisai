from aiogram import Router

from . import admin, common, shop, wallet


def setup() -> Router:
    root = Router(name="root")
    # Tartib muhim: /start va /menu istalgan holatda ishlashi uchun common birinchi
    root.include_routers(common.router, admin.router, shop.router, wallet.router)
    return root
