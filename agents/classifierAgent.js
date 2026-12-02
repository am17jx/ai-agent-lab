const { askClaude } = require('../lib/askClaude');
const { parseJson } = require('../lib/parseJson');

async function classifierAgent(complaint) {
  const prompt = `
أنت Agent مختص بتصنيف شكاوى الزبائن.
اقرأ الشكوى وارجع JSON فقط، بدون أي نص قبله أو بعده، وبدون علامات \`\`\`.
الشكل المطلوب بالضبط:
{
  "category": "فنية" أو "مالية" أو "عامة",
  "summary": "ملخص بجملة وحدة",
  "priority": "منخفضة" أو "متوسطة" أو "عالية"
}

الشكوى: "${complaint}"
`;

  const raw = await askClaude(prompt);
  return parseJson(raw, ['category', 'summary', 'priority']);
}

module.exports = { classifierAgent };
