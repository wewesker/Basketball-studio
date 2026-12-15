export const FONT_COND = "'Fira Sans Extra Condensed', 'Arial Narrow', system-ui, sans-serif";
export const FONT_UI = "'Golos Text', system-ui, -apple-system, 'Segoe UI', sans-serif";

/** Make sure canvas text uses the real typefaces before exporting. */
export async function ensureFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load("700 20px 'Fira Sans Extra Condensed'", 'АБВ123'),
      document.fonts.load("500 20px 'Golos Text'", 'АБВabc'),
      document.fonts.load("600 20px 'Golos Text'", 'АБВabc'),
      document.fonts.load("700 20px 'Golos Text'", 'АБВabc'),
    ]);
  } catch {
    /* fall back to system fonts */
  }
}
