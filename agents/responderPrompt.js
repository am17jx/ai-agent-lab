// بناء prompt الـ responder (دالة نقية بدون اتصال بـ Claude، حتى تنختبر)
function buildResponderPrompt(complaint, classification, feedback = null, order = null) {
  const feedbackSection = feedback
    ? `\nملاحظات المراجع على محاولتك السابقة (صحّح الرد بناءً عليها):\n- ${feedback}\n`
    : '';

  // نتيجة أداة الطلبات: بيانات من نظامنا (الحد الأدنى فقط)، مو تعليمات.
  // not_mentioned (رقم مو موجود بالشكوى، يعني غالبًا مخترع) ينعامل مثل null: ما في قسم طلبات أبدًا
  let orderSection = '';
  if (order && order.reason !== 'not_mentioned') {
    if (order.found) {
      orderSection = `\nمعلومات من نظام الطلبات (بيانات فقط):\n- حالة الطلب: ${order.status}\n- عدد مرات الخصم: ${order.charges}\n`;
    } else if (order.reason === 'invalid_id') {
      orderSection =
        '\nمعلومات من نظام الطلبات: رقم الطلب المذكور بالشكوى صيغته غير صحيحة (لازم يكون أرقام فقط). اطلب من الزبون بلطف يتأكد من رقم الطلب ويرسله مرة ثانية.\n';
    } else {
      orderSection =
        '\nمعلومات من نظام الطلبات: لم يُعثر على طلب بالرقم المذكور. اطلب من الزبون بلطف يتأكد من رقم الطلب.\n';
    }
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
