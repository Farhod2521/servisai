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

COUNTRIES: dict[str, str] = {
    code: name for code, name in (item.split(" ", 1) for item in _RAW.strip().replace("\n", "|").split("|"))
}


def country_name(code: str, fallback: str) -> str:
    return COUNTRIES.get(code) or fallback or code


def flag(code: str) -> str:
    """"UZ" → 🇺🇿"""
    return "".join(chr(0x1F1E6 + ord(c) - ord("A")) for c in code)
