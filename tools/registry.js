const { lookupOrder, prepareOrderLookup } = require('./lookupOrder');

// كل أداة: { prepare?, run }
//  - prepare(inputs): يجهّز inputs الخطوة قبل run ويقرر هل تنستدعى الأداة. المحرك يستدعيه قبل run:
//      { inputs }             → المحرك يستدعي run بهذه الـ inputs (بعد التنظيف)
//      { skip: true, output } → مدخل مرفوض بشكل متوقع: run ما ينستدعى، و output يصير مخرج الخطوة، والتنفيذ يكمل
//      throw                  → خطأ حقيقي (مثل إعداد غلط): الخطوة failed
//  - run(inputs): تنفّذ الأداة. أي خطأ = فشل نظام (مثل ملف ما ينقرأ): الخطوة failed
const tools = {
  lookupOrder: {
    prepare: prepareOrderLookup,
    run: (inputs) => lookupOrder(inputs.orderId),
  },
};

module.exports = { tools };
