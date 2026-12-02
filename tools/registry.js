const { lookupOrder, prepareOrderLookup } = require('./lookupOrder');

// كل أداة: { prepare?, run }
//  - prepare(input): يجهّز المدخل قبل run ويقرر هل تنستدعى الأداة. المحرك يستدعيه قبل run:
//      { input }              → المحرك يستدعي run بهذا المدخل (بعد التنظيف)
//      { skip: true, output } → مدخل مرفوض بشكل متوقع: run ما ينستدعى، و output يصير مخرج الخطوة، والتنفيذ يكمل
//      throw                  → خطأ حقيقي (مثل إعداد غلط): الخطوة failed
//  - run(input): تنفّذ الأداة. أي خطأ = فشل نظام (مثل ملف ما ينقرأ): الخطوة failed
const tools = {
  lookupOrder: {
    prepare: prepareOrderLookup,
    run: (input) => lookupOrder(input.orderId),
  },
};

module.exports = { tools };
