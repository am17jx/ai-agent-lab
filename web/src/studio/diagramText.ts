// النص داخل المخطط ينرسم من اليسار، فالجملة العربية اللي بيها كلمة إنكليزية تنقلب كلماتها.
// نلف كل سطر عربي بعلامات اتجاه (RLI و PDI): الترتيب يتصلح، ومكان النص بالرسم يبقى
const ARABIC = /[\u0600-\u06FF]/;

export const orderText = (svg: string) =>
  svg.replace(/>([^<>]+)</g, (whole, text: string) => (ARABIC.test(text) ? `>\u2067${text}\u2069<` : whole));
