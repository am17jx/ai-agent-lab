const { lookupOrder, validateOrderId } = require('./lookupOrder');

// كل أداة: { validate?, run }
//  - validate(input): يرمي خطأ إذا المدخل مرفوض. المحرك يستدعيه قبل run، فالمدخل المرفوض ما يوصل للأداة
//  - run(input): تنفّذ الأداة وترجع نتيجتها
const tools = {
  lookupOrder: {
    validate: (input) => validateOrderId(input.orderId),
    run: (input) => lookupOrder(input.orderId),
  },
};

module.exports = { tools };
