const { askClaude } = require('../lib/askClaude');
const { parseJson } = require('../lib/parseJson');

async function reviewerAgent(complaint, reply) {
  const prompt = `
أنت Agent مختص بمراجعة ردود خدمة الزبائن قبل إرسالها.
افحص الرد التالي على الشكوى، وتأكد أنه يحقق كل الشروط:
1. مهذب ومحترم.
2. ٣ جمل كحد أقصى.
3. بدون أي وعد بمبلغ أو تعويض أو استرجاع أو موعد محدد.

الشكوى: "${complaint}"
الرد: "${reply}"

ارجع JSON فقط بدون أي نص إضافي وبدون علامات \`\`\`:
{
  "approved": true أو false,
  "notes": "ملاحظات قصيرة: سبب الرفض أو تأكيد الموافقة"
}
`;

  const raw = await askClaude(prompt);
  return parseJson(raw, ['approved', 'notes']);
}

module.exports = { reviewerAgent };
