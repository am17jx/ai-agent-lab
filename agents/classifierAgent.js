const { askClaude } = require('../lib/askClaude');
const { parseJson } = require('../lib/parseJson');

// orderId قيمة ولّدها نموذج، فنوحّد شكلها فقط هنا (null إذا ما انذكر).
// تحويل الأرقام العربية، والتأكد إن الرقم مذكور فعلًا بالشكوى، والتحقق من الصيغة: كلها بالكود
// عند نقطة الاستخدام قبل الأداة (prepareOrderLookup في tools/lookupOrder.js)، مو هنا.
function normalizeOrderId(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' || trimmed.toLowerCase() === 'null' ? null : trimmed;
  }
  return value; // نوع غريب: نخليه كما هو حتى يرفضه التحقق بدل ما نخفيه
}

async function classifierAgent(complaint) {
  const prompt = `
أنت Agent مختص بتصنيف شكاوى الزبائن.
اقرأ الشكوى وارجع JSON فقط، بدون أي نص قبله أو بعده، وبدون علامات \`\`\`.
الشكل المطلوب بالضبط:
{
  "category": "فنية" أو "مالية" أو "عامة",
  "summary": "ملخص بجملة وحدة",
  "priority": "منخفضة" أو "متوسطة" أو "عالية",
  "orderId": "رقم الطلب كنص بالأرقام الإنجليزية إذا ذُكر في الشكوى، أو null إذا لم يُذكر رقم طلب"
}
لا تخترع رقم طلب غير مذكور في الشكوى.

الشكوى: "${complaint}"
`;

  const raw = await askClaude(prompt);
  // orderId يجوز يكون null، فما ندخله بالحقول المطلوبة (parseJson يعتبر null حقل ناقص)
  const result = parseJson(raw, ['category', 'summary', 'priority']);
  result.orderId = normalizeOrderId(result.orderId);
  return result;
}

module.exports = { classifierAgent };
