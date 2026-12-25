"""Davlat nomlari o‘zbekcha (ISO 3166-1 alpha-2). Ro‘yxatda yo‘q bo‘lsa — ta’minotchidagi inglizcha nom ishlatiladi."""

_RAW = """
AF Afg‘oniston|AL Albaniya|DZ Jazoir|AD Andorra|AO Angola|AI Angilya|AG Antigua va Barbuda|AR Argentina|AM Armaniston
AW Aruba|AU Avstraliya|AT Avstriya|AZ Ozarbayjon|BS Bagama orollari|BH Bahrayn|BD Bangladesh|BB Barbados|BY Belarus
BE Belgiya|BZ Beliz|BJ Benin|BM Bermuda|BT Butan|BO Boliviya|BA Bosniya va Gersegovina|BW Botsvana|BR Braziliya
BN Bruney|BG Bolgariya|BF Burkina-Faso|BI Burundi|KH Kambodja|CM Kamerun|CA Kanada|CV Kabo-Verde|KY Kayman orollari
CF Markaziy Afrika Respublikasi|TD Chad|CL Chili|CN Xitoy|CO Kolumbiya|KM Komor orollari|CG Kongo|CD Kongo (KDR)
CR Kosta-Rika|CI Kot-d’Ivuar|HR Xorvatiya|CU Kuba|CW Kyurasao|CY Kipr|CZ Chexiya|DK Daniya|DJ Jibuti|DM Dominika
DO Dominikan Respublikasi|EC Ekvador|EG Misr|SV Salvador|GQ Ekvatorial Gvineya|ER Eritreya|EE Estoniya|SZ Esvatini
ET Efiopiya|FJ Fiji|FI Finlandiya|FR Fransiya|GF Fransuz Gvianasi|PF Fransuz Polineziyasi|GA Gabon|GM Gambiya|GE Gruziya
DE Germaniya|GH Gana|GI Gibraltar|GR Gretsiya|GL Grenlandiya|GD Grenada|GP Gvadelupa|GT Gvatemala|GN Gvineya
GW Gvineya-Bisau|GY Gayana|HT Gaiti|HN Gonduras|HK Gonkong|HU Vengriya|IS Islandiya|IN Hindiston|ID Indoneziya|IR Eron
IQ Iroq|IE Irlandiya|IL Isroil|IT Italiya|JM Yamayka|JP Yaponiya|JO Iordaniya|KZ Qozog‘iston|KE Keniya|XK Kosovo|KW Quvayt
KG Qirg‘iziston|LA Laos|LV Latviya|LB Livan|LS Lesoto|LR Liberiya|LY Liviya|LI Lixtenshteyn|LT Litva|LU Lyuksemburg
MO Makao|MG Madagaskar|MW Malavi|MY Malayziya|MV Maldiv orollari|ML Mali|MT Malta|MQ Martinika|MR Mavritaniya|MU Mavrikiy
MX Meksika|MD Moldova|MC Monako|MN Mongoliya|ME Chernogoriya|MS Montserrat|MA Marokash|MZ Mozambik|MM Myanma|NA Namibiya
NP Nepal|NL Niderlandiya|NC Yangi Kaledoniya|NZ Yangi Zelandiya|NI Nikaragua|NE Niger|NG Nigeriya|MK Shimoliy Makedoniya
NO Norvegiya|OM Ummon|PK Pokiston|PS Falastin|PA Panama|PG Papua-Yangi Gvineya|PY Paragvay|PE Peru|PH Filippin|PL Polsha
PT Portugaliya|PR Puerto-Riko|QA Qatar|RE Reyunion|RO Ruminiya|RU Rossiya|RW Ruanda|KN Sent-Kits va Nevis|LC Sent-Lyusiya
VC Sent-Vinsent va Grenadin|WS Samoa|SM San-Marino|ST San-Tome va Prinsipi|SA Saudiya Arabistoni|SN Senegal|RS Serbiya
SC Seyshel orollari|SL Syerra-Leone|SG Singapur|SK Slovakiya|SI Sloveniya|SB Solomon orollari|SO Somali|ZA Janubiy Afrika
KR Janubiy Koreya|SS Janubiy Sudan|ES Ispaniya|LK Shri-Lanka|SD Sudan|SR Surinam|SE Shvetsiya|CH Shveytsariya|SY Suriya
TW Tayvan|TJ Tojikiston|TZ Tanzaniya|TH Tailand|TL Sharqiy Timor|TG Togo|TO Tonga|TT Trinidad va Tobago|TN Tunis|TR Turkiya
TM Turkmaniston|TC Turks va Kaykos|UG Uganda|UA Ukraina|AE BAA (Dubay)|GB Buyuk Britaniya|US AQSH|UY Urugvay|UZ O‘zbekiston
VU Vanuatu|VE Venesuela|VN Vyetnam|VG Britaniya Virgin orollari|VI AQSH Virgin orollari|YE Yaman|ZM Zambiya|ZW Zimbabve
"""

# Botning ruscha ko‘rinishi uchun
_RAW_RU = """
AF Афганистан|AL Албания|DZ Алжир|AD Андорра|AO Ангола|AI Ангилья|AG Антигуа и Барбуда|AR Аргентина|AM Армения
AW Аруба|AU Австралия|AT Австрия|AZ Азербайджан|BS Багамы|BH Бахрейн|BD Бангладеш|BB Барбадос|BY Беларусь|BE Бельгия
BZ Белиз|BJ Бенин|BM Бермудские о-ва|BT Бутан|BO Боливия|BA Босния и Герцеговина|BW Ботсвана|BR Бразилия|BN Бруней
BG Болгария|BF Буркина-Фасо|BI Бурунди|KH Камбоджа|CM Камерун|CA Канада|CV Кабо-Верде|KY о-ва Кайман
CF Центрально-Африканская Республика|TD Чад|CL Чили|CN Китай|CO Колумбия|KM Коморы|CG Конго|CD Конго (ДРК)
CR Коста-Рика|CI Кот-д’Ивуар|HR Хорватия|CU Куба|CW Кюрасао|CY Кипр|CZ Чехия|DK Дания|DJ Джибути|DM Доминика
DO Доминиканская Республика|EC Эквадор|EG Египет|SV Сальвадор|GQ Экваториальная Гвинея|ER Эритрея|EE Эстония
SZ Эсватини|ET Эфиопия|FJ Фиджи|FI Финляндия|FR Франция|GF Французская Гвиана|PF Французская Полинезия|GA Габон
GM Гамбия|GE Грузия|DE Германия|GH Гана|GI Гибралтар|GR Греция|GL Гренландия|GD Гренада|GP Гваделупа|GT Гватемала
GN Гвинея|GW Гвинея-Бисау|GY Гайана|HT Гаити|HN Гондурас|HK Гонконг|HU Венгрия|IS Исландия|IN Индия|ID Индонезия
IR Иран|IQ Ирак|IE Ирландия|IL Израиль|IT Италия|JM Ямайка|JP Япония|JO Иордания|KZ Казахстан|KE Кения|XK Косово
KW Кувейт|KG Киргизия|LA Лаос|LV Латвия|LB Ливан|LS Лесото|LR Либерия|LY Ливия|LI Лихтенштейн|LT Литва|LU Люксембург
MO Макао|MG Мадагаскар|MW Малави|MY Малайзия|MV Мальдивы|ML Мали|MT Мальта|MQ Мартиника|MR Мавритания|MU Маврикий
MX Мексика|MD Молдова|MC Монако|MN Монголия|ME Черногория|MS Монтсеррат|MA Марокко|MZ Мозамбик|MM Мьянма|NA Намибия
NP Непал|NL Нидерланды|NC Новая Каледония|NZ Новая Зеландия|NI Никарагуа|NE Нигер|NG Нигерия|MK Северная Македония
NO Норвегия|OM Оман|PK Пакистан|PS Палестина|PA Панама|PG Папуа — Новая Гвинея|PY Парагвай|PE Перу|PH Филиппины
PL Польша|PT Португалия|PR Пуэрто-Рико|QA Катар|RE Реюньон|RO Румыния|RU Россия|RW Руанда|KN Сент-Китс и Невис
LC Сент-Люсия|VC Сент-Винсент и Гренадины|WS Самоа|SM Сан-Марино|ST Сан-Томе и Принсипи|SA Саудовская Аравия
SN Сенегал|RS Сербия|SC Сейшельские о-ва|SL Сьерра-Леоне|SG Сингапур|SK Словакия|SI Словения|SB Соломоновы о-ва
SO Сомали|ZA Южно-Африканская Республика|KR Республика Корея|SS Южный Судан|ES Испания|LK Шри-Ланка|SD Судан
SR Суринам|SE Швеция|CH Швейцария|SY Сирия|TW Тайвань|TJ Таджикистан|TZ Танзания|TH Таиланд|TL Восточный Тимор|TG Того
TO Тонга|TT Тринидад и Тобаго|TN Тунис|TR Турция|TM Туркменистан|TC Тёркс и Кайкос|UG Уганда|UA Украина|AE ОАЭ (Дубай)
GB Великобритания|US США|UY Уругвай|UZ Узбекистан|VU Вануату|VE Венесуэла|VN Вьетнам
VG Виргинские о-ва (Великобритания)|VI Виргинские о-ва (США)|YE Йемен|ZM Замбия|ZW Зимбабве
"""


def _parse(raw: str) -> dict[str, str]:
    return dict(item.split(" ", 1) for item in raw.strip().replace("\n", "|").split("|"))


COUNTRIES: dict[str, str] = _parse(_RAW)
COUNTRIES_RU: dict[str, str] = _parse(_RAW_RU)


def country_name(code: str, fallback: str) -> str:
    return COUNTRIES.get(code) or fallback or code


def flag(code: str) -> str:
    """"UZ" → 🇺🇿"""
    return "".join(chr(0x1F1E6 + ord(c) - ord("A")) for c in code)
