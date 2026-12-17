// أمر يسدّ برامج بالاسم (مثل taskkill /IM node.exe) يسدّ كل النسخ اللي على الحاسبة:
// سيرفرات المشاريع الثانية، وهذا البرنامج نفسه. نكشفه حتى بطاقة الموافقة تنبّه عليه.
// هذا تنبيه للمستخدم مو حاجز: الأمر المكتوب بطريقة ملتوية ما ينكشف
const PATTERNS = [
  /\btaskkill(?:\.exe)?\b[^\n;|&]*\s[-/]{1,2}(?:im|fi)\b/i,
  /(?:^|[\s;&|(`/])(?:killall|pkill)(?=\s)/i,
  /\b(?:stop-process|spps)\b[^\n;|&]*\s-(?:n|name|processname)\b/i,
  /\b(?:get-process|gps)\b[^\n;&]*\|\s*(?:[^\n;&]*\|\s*)?(?:stop-process|spps|kill)\b/i,
  /\bwmic\b[^\n;&]*\bprocess\b[^\n;&]*\b(?:delete|terminate)\b/i,
  /\bkill\b[^\n;|&]*\$\(\s*(?:pgrep|pidof)\b/i,
  /\b(?:pgrep|pidof)\b[^\n;&]*\|\s*xargs\b[^\n;&]*\bkill\b/i,
];

const killsByName = (command) => typeof command === 'string' && PATTERNS.some((p) => p.test(command));

module.exports = { killsByName };
