// لغة رسائل السيرفر: مثل لغة الواجهة. الواجهة ترسلها بهيدر وية كل طلب، وآخر لغة تبقى للشغل اللي يصير بالخلفية.
// كل نص مكتوب باللغتين بمكانه: tr('بالعربي', 'in English'). والثوابت اللي بيها نصوص تنقرا وقت الاستخدام (get)
const LANGUAGES = ['ar', 'en'];
const LANGUAGE_HEADER = 'x-agent-lab-language';

let language = 'ar';

const tr = (ar, en) => (language === 'en' ? en : ar);
const getLanguage = () => language;
function setLanguage(value) {
  if (LANGUAGES.includes(value)) language = value;
}

module.exports = { LANGUAGE_HEADER, tr, getLanguage, setLanguage };
