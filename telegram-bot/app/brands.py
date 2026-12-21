"""Mahsulot nomidan brend va ikonka aniqlash, nomni o'zbekchalashtirish."""

import re

# (regex, brend, ikonka). Tartib muhim: aniqrog'i oldinda.
BRANDS: list[tuple[str, str, str]] = [
    (r"codex", "Codex", "👨‍💻"),
    (r"chat\s*gpt|\bgpt\b|openai|sora", "ChatGPT", "🤖"),
    (r"claude", "Claude", "🧠"),
    (r"gemini|google ai|google one|veo|notebook\s*lm|\bgg\b", "Gemini", "✨"),
    (r"grok|super\s*grok", "Grok", "⚡"),
    (r"cursor", "Cursor", "🖱"),
    (r"perplexity", "Perplexity", "🔎"),
    (r"deepseek", "DeepSeek", "🐋"),
    (r"copilot|github", "Copilot", "🛩"),
    (r"qwen", "Qwen", "🌀"),
    (r"kimi|genspark|muse\b", "Boshqa AI chat", "💬"),
    (r"jetbrain", "JetBrains", "🧩"),
    (r"lovable|replit|windsurf|\bv0\b|bolt|trae|kiro|manus|warp", "Dasturlash AI", "🧑‍💻"),
    (r"midjourney|leonardo|ideogram|krea|flux|recraft|open\s*art|freepik|\[image\]|pollo|tryclico|lartai|flora ai|photos?\b", "Rasm AI", "🖼"),
    (r"kling|runway|hailuo|pika|luma|higgsfield|seedance|heygen|hedra|pixverse|vidu|dreamina|invideo", "Video AI", "🎥"),
    (r"eleven\s*labs|elevenlabs|suno|udio|minimax", "Ovoz va musiqa AI", "🎙"),
    (r"canva", "Canva", "🎨"),
    (r"capcut", "CapCut", "✂️"),
    (r"adobe|photoshop|lightroom|premiere|illustrator|acrobat|firefly", "Adobe", "🅰️"),
    (r"figma|framer", "Figma va Framer", "🎯"),
    (r"picsart|alight motion|meitu|wink\b", "Foto va video tahrir", "🪄"),
    (r"gamma", "Gamma", "📑"),
    (r"notion", "Notion", "📝"),
    (r"icloud", "iCloud", "☁️"),
    (r"ilovepdf|studocu", "PDF va hujjatlar", "📄"),
    (r"grammarly|quillbot|turnitin", "Yozish yordamchisi", "✍️"),
    (r"office|microsoft\s*365|\bm365\b|excel|word\b", "Microsoft 365", "📊"),
    (r"windows", "Windows", "🪟"),
    (r"autodesk|autocad|3ds|revit", "Autodesk", "📐"),
    (r"netflix|prime video", "Kino", "🎬"),
    (r"spotify", "Spotify", "🎧"),
    (r"youtube", "YouTube", "▶️"),
    (r"duolingo", "Duolingo", "🦉"),
    (r"zoom", "Zoom", "📹"),
    (r"vpn|nord|express|surfshark|proton", "VPN", "🛡"),
    (r"kaspersky|eset|norton|avast|bitdefender|mcafee", "Antivirus", "🦠"),
    (r"coursera|udemy|linkedin|skillshare|scribd|quizlet", "Ta'lim", "🎓"),
    (r"telegram", "Telegram", "✈️"),
]
OTHER = ("Boshqa", "📦")

_COMPILED = [(re.compile(rx, re.I), brand, icon) for rx, brand, icon in BRANDS]
ICONS = {brand: icon for _, brand, icon in BRANDS} | {OTHER[0]: OTHER[1]}

# Platforma qoidalariga zid yoki xavfli mahsulotlar (soxta obunachi, OTP ijarasi, bloklarni aylanib o'tish) — ko'rsatilmaydi
BLOCKED = re.compile(
    r"\bbuff\b|\bfollow(?:er)?s?\b|\bmembers?\b|\bunlock\b|selfie|verif(?:y|ied|ication)|blue\s*check|dormant|clone"
    r"|\botp\b|\bspam\b|bypass|\btokens?\s+(?:account|login)\b|\b(?:discord|telegram|steam|session|auth|login)\s+tokens?\b"
    r"|soaked|onlyfan|hotmail|outlook|oauth|^\W*(?:old\s+random\s+)?gmail|was created|automation|list of groups|paysafecard|gpm login|seomax|random credit|\bapple id\b|\bvia\b.*\bnumber\b",
    re.I,
)


def detect(name: str) -> tuple[str, str]:
    for rx, brand, icon in _COMPILED:
        if rx.search(name):
            return brand, icon
    return OTHER


_REPLACE = [
    (r"\bfull\s+warranty\b", "to'liq kafolat"),
    (r"\b(?:no|without|not)\s+warranty\b|\bwarranty\s*free\b|\(not valid\)", "kafolatsiz"),
    (r"\b(\d+)\s*-?\s*(?:days?|d)\b\s*warranty\b", r"\1 kun kafolat"),
    (r"\bwarranty\s+(\d+)\s*(?:days?|d)\b", r"\1 kun kafolat"),
    (r"\b(\d+)\s*-?\s*(?:hours?|h)\b\s*warranty\b", r"\1 soat kafolat"),
    (r"\b(\d+)\s*-?\s*months?\b\s*warranty\b", r"\1 oy kafolat"),
    (r"\bwarranty\b", "kafolat"),
    (r"\bpermanent\b", "doimiy"),
    (r"\b1\s*months?\b", "1 oy"),
    (r"\b(\d+)\s*months?\b", r"\1 oy"),
    (r"\b1\s*years?\b", "1 yil"),
    (r"\b(\d+)\s*years?\b", r"\1 yil"),
    (r"\b(\d+)\s*days?\b", r"\1 kun"),
    (r"\b30D\b", "30 kun"),
]
_REPLACE_C = [(re.compile(a, re.I), b) for a, b in _REPLACE]


def localize(name: str) -> str:
    """Inglizcha nomdagi muddat/kafolat so'zlarini o'zbekchaga o'giradi, ortiqcha belgilarni tozalaydi."""
    out = re.sub(r"\s+", " ", name).strip()
    for rx, repl in _REPLACE_C:
        out = rx.sub(repl, out)
    out = re.sub(r"\(\s*\)", "", out)
    return re.sub(r"\s{2,}", " ", out).strip(" -·|")


def flag(code: str) -> str:
    code = code.upper()
    if len(code) != 2 or not code.isalpha():
        return "🏳"
    return chr(0x1F1E6 + ord(code[0]) - 65) + chr(0x1F1E6 + ord(code[1]) - 65)


def short(text: str, limit: int = 38) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"
