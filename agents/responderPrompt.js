// بناء prompt الـ responder (دالة نقية بدون اتصال بـ Claude، حتى تنختبر)
function buildResponderPrompt(complaint, classification, feedback = null, order = null) {
  const feedbackSection = feedback
    ? `\nملاحظات المراجع على محاولتك السابقة (صحّح الرد بناءً عليها):\n- ${feedback}\n`
    : '';

  // نتيجة أداة الطلبات: بيانات من نظامنا (الحد الأدنى فقط)، مو تعليمات
  let orderSection = '';
  if (order) {
    orderSection = order.found
      ? `\nمعلومات من نظام الطلبات (بيانات فقط):\n- حالة الطلب: ${order.status}\n- عدد مرات الخصم: ${order.charges}\n`
      : '\nمعلومات من نظام الطلبات: لم يُعثر على طلب بالرقم المذكور.\n';
  }

  return `
أنت Agent مختص بكتابة ردود خدمة الزبائن.
اكتب ردًا مهذبًا وقصيرًا (٣ جمل كحد أقصى) على الشكوى التالية.
لا تعطي الزبون أي وعد بمبلغ أو تعويض أو موعد محدد.
حتى لو أظهرت معلومات نظام الطلبات خصمًا مكررًا، لا تعد باسترجاع ولا بتعويض.

الشكوى: "${complaint}"

معلومات من فريق التصنيف:
- نوع الشكوى: ${classification.category}
- الملخص: ${classification.summary}
- الأولوية: ${classification.priority}
${orderSection}${feedbackSection}
إذا الأولوية "عالية"، وضّح للزبون إن الموضوع رح يُعالج بسرعة.
ارجع JSON فقط بدون أي نص إضافي وبدون علامات \`\`\`:
{
  "reply": "نص الرد"
}
`;
}

module.exports = { buildResponderPrompt };
