# ServisAI Market — Telegram bot

AI obunalar (Canboso), Telegram raqamlar (Moonum) va Telegram Stars/Premium (Fragment) sotadigan bot. Python 3.12+, aiogram 3, SQLite.

## Ishga tushirish

```bash
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt     # Linux: .venv/bin/pip
cp .env.example .env                              # tokenlar va kalitlarni yozing
.venv/Scripts/python run.py
```

Docker: `docker build -t shopbot . && docker run -d --env-file .env -v $(pwd)/data:/bot/data shopbot`

Bitta token bilan bot faqat bitta joyda ishlay oladi: serverda ishga tushirsangiz, kompyuterdagisini to'xtating.

## Tuzilishi

| Fayl | Vazifasi |
|---|---|
| `app/providers/canboso.py` | Canboso API: katalog, xarid, holat, balans |
| `app/providers/moonum.py` | Moonum API: davlatlar, raqam olish, kirish kodi |
| `app/providers/fragment.py` | Fragment: Stars va Premium, TON hamyondan to'lov (pyfragment) |
| `app/pricing.py` | Narx = tannarx × kurs × (1 + ustama%) yoki admin qo'ygan narx |
| `app/services.py` | Xarid jarayoni: pul yechish → API → yetkazish / pulni qaytarish |
| `app/workers.py` | Fon jarayoni: Moonum kodlari, Canboso'ning kechiktirilgan buyurtmalari |
| `app/handlers/` | Menyu, do'kon, hisob to'ldirish, admin panel |

Yangi API qo'shish: `app/providers/` ga modul yozing (`catalog/get/purchase/balance`) va `services.PROVIDERS` ga qo'shing.

## Fragment

- `FRAGMENT_SEED` — to'lov qiladigan TON hamyon so'zlari. Hamyonning Fragment'ga ulangan hamyon bo'lishi shart.
- `FRAGMENT_MNEMONIC_TYPE=multichain` — so'zlar BIP-39 (Telegram Wallet / multichain) bo'lsa.
- `FRAGMENT_COOKIES` — fragment.com cookie'lari (JSON). Muddati tugasa xarid «sessiya eskirgan» xatosi bilan rad etiladi
  va mijoz puli qaytadi: yangi cookie'larni `.env` ga yozib, `docker compose up -d` qiling.
- TON balansini admin paneldagi «💼 API balanslar» da ko'rasiz.

## Admin

`/admin` yoki menyudagi «👑 Admin panel»:

- **Narx o'zgartirish**: mahsulotni oching → «✏️ Narxni o'zgartirish». «♻️ Avto narx» avtomatik narxga qaytaradi.
- **Ustamalar**: har bir ta'minotchi uchun foiz (standart: Canboso 25%, Moonum 40%, Fragment 12%).
- **Dollar kursi**: Markaziy bank kursi (avtomatik) yoki qo'lda.
- **To'lovlar**: mijoz chek yuboradi, admin «✅ Tasdiqlash» ni bosadi va pul balansga tushadi.
- **API balanslar**, **statistika**, **buyurtmalar** (pulni qaytarish), **xabar yuborish**, `/ban ID`, `/unban ID`.

Ishga tushgandan keyin birinchi qiladigan ishlar: **💳 To'lov kartasi** va **🆘 Yordam kontakti**ni kiriting.
