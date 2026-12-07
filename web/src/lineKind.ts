// اتجاه سطر بنص فيه عربي وكود. تستخدمه محادثة الفريق وعرض «قبل/بعد» لملفات النص
// نص عربي بيه كود، سطر سطر:
// - كود: قبل أول حرف عربي فيه رمز كود، مثل "return 0; // يرجع صفر" أو "console.log('مرحبا')" أو "});".
//   من اليسار وبخط monospace. بداية القائمة مثل "1)" أو "-" مو كود
// - بيه عربي، أو ما بيه حروف أصلًا (مثل "1)" أو "---"): من اليمين. حتى "count.js صار..." تبقى من اليمين
// - إنجليزي بدون رموز كود: من اليسار، بنفس الخط
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const CODE_MARK = /[;{}()[\]=<>]/;
const LIST_START = /^\s*(\d+[.)]|[-*•])(\s|$)/;

export function lineKind(line: string): 'code' | 'rtl' | 'ltr' {
  const arabicAt = line.search(ARABIC);
  const head = (arabicAt === -1 ? line : line.slice(0, arabicAt)).replace(LIST_START, '');
  // "(ملاحظة: ...)" مو كود: الرمز قبل العربي يحسب بس إذا وياه حرف إنجليزي
  if (CODE_MARK.test(head) && (arabicAt === -1 || /[A-Za-z]/.test(head))) return 'code';
  return arabicAt !== -1 || !/[A-Za-z]/.test(line) ? 'rtl' : 'ltr';
}
