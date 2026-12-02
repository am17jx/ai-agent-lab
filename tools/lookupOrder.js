const fs = require('fs');
const path = require('path');

// بيانات تجريبية (وهمية) وليست نظام الطلبات الحقيقي: راجع TODO.md
const DEFAULT_DATA_FILE = path.join(__dirname, '..', 'data', 'orders.json');

// رقم الطلب يجي من نموذج AI (ممكن يخترعه)، فنتحقق من صيغته بالكود قبل ما نلمس البيانات:
// أرقام إنجليزية فقط، وطولها من 5 إلى 10
const ORDER_ID_PATTERN = /^\d{5,10}$/;

function validateOrderId(orderId) {
  if (typeof orderId !== 'string' || !ORDER_ID_PATTERN.test(orderId)) {
    throw new Error('رقم الطلب غير صالح: لازم يكون نص من أرقام فقط وطوله من 5 إلى 10');
  }
}

// يرجع الحد الأدنى اللي يحتاجه الرد فقط (data minimization):
// بدون اسم أو هاتف أو عنوان أو مبلغ. زبون ممكن يكتب رقم طلب شخص ثاني،
// وما نريد الـ responder يكدر يكتب بيانات غيره بالرد.
// الطلب غير الموجود مو خطأ: { found: false }. أما ملف مفقود أو تالف فيرمي خطأ.
function lookupOrder(orderId, { dataFile = DEFAULT_DATA_FILE } = {}) {
  validateOrderId(orderId); // خط دفاع ثاني (المحرك يتحقق قبل الاستدعاء أيضًا)

  const orders = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  if (!Array.isArray(orders)) {
    throw new Error('ملف الطلبات تالف: لازم يكون مصفوفة');
  }

  const order = orders.find((o) => o.orderId === orderId);
  if (!order) return { found: false };

  return { found: true, status: order.status, charges: order.charges };
}

module.exports = { lookupOrder, validateOrderId, ORDER_ID_PATTERN };
