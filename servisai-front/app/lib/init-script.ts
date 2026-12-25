import { LANG_KEY } from "./i18n";

export const THEME_KEY = "servisai_theme";

/** Sahifa chizilishidan oldin ishlaydi (layout <head>): saqlangan mavzu (tanlanmagan bo‘lsa — qorong‘i) va til qo‘llanadi, “miltillash” bo‘lmaydi */
export const initScript = `try{var d=document.documentElement;if(localStorage.getItem("${THEME_KEY}")!=="light")d.classList.add("dark");if(localStorage.getItem("${LANG_KEY}")==="ru")d.lang="ru"}catch(e){}`;
