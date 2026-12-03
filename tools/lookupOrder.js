const fs = require('fs');
const path = require('path');

// بيانات تجريبية (وهمية) وليست نظام طلبات حقيقي: راجع "خارج النطاق" في README.md
const DEFAULT_DATA_FILE = path.join(__dirname, '..', 'data', 'orders.json');

// الصيغة المقبولة (بعد تحويل الأرقام): أرقام إنجليزية فقط، وطولها من 5 إلى 10
const ORDER_ID_PATTERN = /^\d{5,10}$/;

// الأرقام العربية-الهندية (٠-٩) والفارسية (۰-۹) إلى إنجليزية.
// زبائن العراق يكتبون غالبًا ١٠٢٣٤، فهذا مو حالة جانبية.
const EASTERN_DIGITS = /[٠-٩۰-۹]/g;
function toAsciiDigits(text) {
  return text.replace(EASTERN_DIGITS, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

const isDigit = (c) => c !== undefined && c >= '0' && c <= '9';

// هل الرقم مذكور فعلًا بالنص؟ كرقم كامل، مو جزء من رقم أطول (1023 مو مذكور بـ "10234")
function mentionedIn(id, text) {
  if (!id) return false;
  for (let i = text.indexOf(id); i !== -1; i = text.indexOf(id, i + 1)) {
    if (!isDigit(text[i - 1]) && !isDigit(text[i + id.length])) return true;
  }
  return false;
}

function isValidOrderId(orderId) {
  return typeof orderId === 'string' && ORDER_ID_PATTERN.test(orderId);
}

function validateOrderId(orderId) {
  if (!isValidOrderId(orderId)) {
    throw new Error('رقم الطلب غير صالح: لازم يكون نص من أرقام فقط وطوله من 5 إلى 10');
  }
}

// يحضّر مدخل البحث قبل ما نلمس البيانات. orderId قيمة ولّدها نموذج، فما نثق بيها:
//  1) نحوّل الأرقام (بالرقم وبالشكوى) لإنجليزية
//  2) الرقم لازم يكون مذكور بنص الشكوى نفسها، وإلا نعامله كأنه ما انذكر (حماية من رقم مخترع)
//  3) الصيغة لازم تكون صحيحة، وإلا invalid_id حتى الـ responder يطلب من الزبون يتأكد من الرقم
// بالحالتين 2 و3 الأداة ما تنستدعى، والتنفيذ يكمل (مدخل غلط = حالة متوقعة، مو فشل).
// الخطأ المرمي هنا = إعداد غلط بالـ workflow → الخطوة failed
function prepareOrderLookup({ orderId, complaint } = {}) {
  if (typeof complaint !== 'string') {
    throw new Error('lookupOrder يحتاج complaint بالمدخل حتى يتحقق إن رقم الطلب مذكور بالشكوى');
  }
  if (orderId === null || orderId === undefined) {
    return { skip: true, output: { found: false, reason: 'not_mentioned' } };
  }

  const id = toAsciiDigits(String(orderId)).trim();
  if (!mentionedIn(id, toAsciiDigits(complaint))) {
    return { skip: true, output: { found: false, reason: 'not_mentioned' } };
  }
  if (!isValidOrderId(id)) {
    return { skip: true, output: { found: false, reason: 'invalid_id' } };
  }
  return { inputs: { orderId: id } };
}

// يرجع الحد الأدنى اللي يحتاجه الرد فقط (data minimization):
// بدون اسم أو هاتف أو عنوان أو مبلغ. زبون ممكن يكتب رقم طلب شخص ثاني،
// وما نريد الـ responder يكدر يكتب بيانات غيره بالرد.
// الطلب غير الموجود مو خطأ: { found: false }. أما ملف مفقود أو تالف فيرمي خطأ (فشل نظام).
function lookupOrder(orderId, { dataFile = DEFAULT_DATA_FILE } = {}) {
  // خط دفاع ثاني: run يستلم رقم جاهز من prepare. إذا وصله رقم غلط فهذا خلل بالكود → يرمي
  validateOrderId(orderId);

  const orders = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  if (!Array.isArray(orders)) {
    throw new Error('ملف الطلبات تالف: لازم يكون مصفوفة');
  }

  const order = orders.find((o) => o.orderId === orderId);
  if (!order) return { found: false };

  return { found: true, status: order.status, charges: order.charges };
}

module.exports = {
  lookupOrder,
  prepareOrderLookup,
  validateOrderId,
  isValidOrderId,
  toAsciiDigits,
  ORDER_ID_PATTERN,
};
