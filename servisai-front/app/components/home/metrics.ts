// Vitrina o‘lchamlari — 3D sahna, fon to‘lqinlari va tugmalar bitta markazga bog‘lanadi.

export type HeroMetrics = {
  /** Keng ekran: matn chapda, vitrina o‘ngda. Aks holda vitrina o‘rtada, matn tepada va pastda */
  wide: boolean;
  /** Podium markazi (px) */
  cx: number;
  /** Podium yuzasi balandligi (px) */
  sy: number;
  /** Bitta 3D birlik necha piksel */
  u: number;
};

export function heroMetrics(W: number, H: number): HeroMetrics {
  const wide = W >= 900 && W / H > 1.05;
  if (wide) return { wide, cx: W / 2 + Math.min(W * 0.16, 300), sy: H * 0.61, u: Math.min(H / 8.7, W / 18.6) };
  return { wide, cx: W / 2, sy: H * 0.57, u: Math.min(W / 7.4, H / 13.5) };
}

export const isLight = () => !document.documentElement.classList.contains("dark");

/** Mavzu tugmasi bosilganda (html.dark o‘zgarganda) chaqiriladi */
export function onTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}
