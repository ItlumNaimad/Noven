/**
 * Oblicza czytelny kolor tekstu (#0f172a lub #ffffff) dla dowolnego koloru tła w formacie hex.
 */
export function getContrastTextColor(hexColor?: string | null): '#0f172a' | '#ffffff' {
  if (!hexColor) return '#ffffff';
  const clean = hexColor.replace('#', '').trim();
  const fullHex =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;

  if (!/^[0-9a-fA-F]{6}$/.test(fullHex)) {
    return '#ffffff';
  }

  const r = parseInt(fullHex.slice(0, 2), 16);
  const g = parseInt(fullHex.slice(2, 4), 16);
  const b = parseInt(fullHex.slice(4, 6), 16);

  // Relatywna luminancja YIQ / WCAG uproszczona (próg 0.56 daje optymalny kontrast dla jasnych akcentów jak #38bdf8)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.56 ? '#0f172a' : '#ffffff';
}
