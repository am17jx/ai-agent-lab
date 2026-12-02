const { askClaude } = require('../lib/askClaude');
const { parseJson } = require('../lib/parseJson');

async function responderAgent(complaint, classification, feedback = null) {
  const feedbackSection = feedback
    ? `\nملاحظات المراجع على محاولتك السابقة (صحّح الرد بناءً عليها):\n- ${feedback}\n`
    : '';

  const prompt = `
أنت Agent مختص بكتابة ردود خدمة الزبائن.
اكتب ردًا مهذبًا وقصيرًا (٣ جمل كحد أقصى) على الشكوى التالية.
لا تعطي الزبون أي وعد بمبلغ أو تعويض أو موعد محدد.

الشكوى: "${complaint}"

معلومات من فريق التصنيف:
- نوع الشكوى: ${classification.category}
- الملخص: ${classification.summary}
- الأولوية: ${classification.priority}
${feedbackSection}
إذا الأولوية "عالية"، وضّح للزبون إن الموضوع رح يُعالج بسرعة.
ارجع JSON فقط بدون أي نص إضافي وبدون علامات \`\`\`:
{
  "reply": "نص الرد"
}
`;

  const raw = await askClaude(prompt);
  return parseJson(raw, ['reply']);
}

module.exports = { responderAgent };
