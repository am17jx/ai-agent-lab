// شكد انصرف: توكن كل جلسة وهي شغالة، وشكد زاد حد الاشتراك خلال شغل الفريق.
// كل رد من النموذج يجيب أرقامه وياه، فالعدّاد يمشي بنص الجولة. ونهاية الجولة تجيب المجموع الرسمي ويحل محل حسابنا
const { fail } = require('./errors');
const { tr } = require('./language');

const FIELDS = ['input', 'output', 'cacheWrite', 'cacheRead'];
const zero = () => ({ input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
const each = (fn) => Object.fromEntries(FIELDS.map((f) => [f, fn(f)]));
const add = (a, b) => each((f) => a[f] + b[f]);
const size = (u) => FIELDS.reduce((n, f) => n + u[f], 0);

const fromCall = (u) => ({ input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 });
const fromModel = (u) => ({ input: u.inputTokens ?? 0, output: u.outputTokens ?? 0, cacheWrite: u.cacheCreationInputTokens ?? 0, cacheRead: u.cacheReadInputTokens ?? 0 });

class UsageMeter {
  // saved: المصروف قبل ما تنفتح الجلسة من جديد
  constructor(saved) {
    this.settled = { ...zero(), ...saved };
    this.calls = new Map(); // رقم الرد ← أرقامه. بس اللي بعد آخر مجموع رسمي
    this.open = new Map(); // الرد اللي بعده ينكتب: parent ← رقمه
    this.last = null; // آخر مجموع رسمي من هذي العملية
  }

  get live() {
    return [...this.calls.values()].reduce(add, zero());
  }

  // null: بعده ما صرف شي
  get total() {
    const total = add(this.settled, this.live);
    return size(total) ? total : null;
  }

  // ترجع true إذا تغيّر الرقم
  message(m) {
    const parent = m.parent_tool_use_id ?? '';
    const message = m.type === 'assistant' ? m.message : m.event?.type === 'message_start' ? m.event.message : null;
    if (message && m.type === 'stream_event') this.open.set(parent, message.id);
    if (message?.usage) return this.call(message.id, message.usage);
    if (m.event?.type === 'message_delta' && m.event.usage && this.open.has(parent)) return this.call(this.open.get(parent), m.event.usage);
    return false;
  }

  // نفس الرد يوصل أكثر من مرة (كل بلوك، وبداية الكتابة ونهايتها)، وأرقامه تزيد بس
  call(id, usage) {
    const before = this.calls.get(id) ?? zero();
    const now = fromCall(usage);
    const next = each((f) => Math.max(before[f], now[f]));
    this.calls.set(id, next);
    return size(next) !== size(before);
  }

  // modelUsage: مجموع العملية كلها، بكل الموديلات وبالـ agents الفرعية
  result(modelUsage) {
    const now = Object.values(modelUsage ?? {}).map(fromModel).reduce(add, zero());
    if (!size(now)) return this.fold();
    if (this.last && size(now) >= size(this.last)) this.settled = add(this.settled, each((f) => Math.max(0, now[f] - this.last[f])));
    // أول مجموع بعد ما تنفتح الجلسة: عادةً يكمل القديم، وإذا ما كان محفوظ يبدي من الصفر. الأقرب لحسابنا هو الصحيح
    else if (!this.last && Math.abs(size(now) - size(add(this.settled, this.live))) <= Math.abs(size(now) - size(this.live))) this.settled = now;
    else this.settled = add(this.settled, now);
    this.last = now;
    this.calls.clear();
    return undefined;
  }

  fold() {
    this.settled = add(this.settled, this.live);
    this.calls.clear();
  }

  // العملية انتهت، والجاية تحسب من جديد
  restart() {
    this.fold();
    this.open.clear();
    this.last = null;
  }
}

// ---- حد الاشتراك ----
// لكل حد: آخر نسبة شفناها، وشكد زادت من بدا الفريق. نجمع الزيادات لأن الحد ممكن يرجع للصفر بنص الشغل
const round = (n) => Math.round(n * 10_000) / 10_000;
const sameWindow = (a, b) => !a.resetsAt || !b.resetsAt || Math.abs(a.resetsAt - b.resetsAt) < 60_000;

function trackLimits(list = [], limits) {
  const next = new Map(list.map((w) => [w.id, w]));
  for (const { id, used, resetsAt } of limits?.windows ?? []) {
    const old = next.get(id);
    const known = typeof old?.used === 'number';
    const step = !known ? 0 : sameWindow(old, { resetsAt }) ? Math.max(0, used - old.used) : used;
    next.set(id, { id, used, resetsAt, rise: round((old?.rise ?? 0) + step) });
  }
  return [...next.values()];
}

// الفريق يرجع بعد توقف: اللي زاد بين الوقتين مو منه
const holdLimits = (list = []) => list.map((w) => ({ ...w, used: null }));

// ---- سقف الصرف ----
// budget: { tokens, limit } أو null. tokens: شكد توكن مسموح لكل دفعة شغل. limit: نسبة من حد الـ 5 ساعات (1 إلى 100)
const MIN_BUDGET = 10_000; // بداية أي جلسة لوحدها تاخذ قريب من هذا
const spentOf = (u) => (u ? u.input + u.output + u.cacheWrite : 0); // المقروء من الذاكرة ما يدخل، نفس الرقم اللي بالواجهة

function checkBudget(value) {
  if (value === null) return null;
  const { tokens = null, limit = null } = value ?? {};
  if (tokens !== null && (!Number.isInteger(tokens) || tokens < MIN_BUDGET || tokens > 1e9)) throw fail('INVALID_INPUT', tr(`سقف التوكن لازم يكون رقم صحيح من ${MIN_BUDGET} وفوق`, `The token cap must be a whole number of ${MIN_BUDGET} or more`));
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 100)) throw fail('INVALID_INPUT', tr('سقف الحد لازم يكون نسبة من 1 إلى 100', 'The limit cap must be a percentage from 1 to 100'));
  return tokens === null && limit === null ? null : { tokens, limit };
}

// وصلنا السقف؟ ترجع شنو وصل، أو null. رقم قديم للحد بعده يصلح لحد ما يتجدد: الحد يزيد بس
function overLimit(budget, limits, now) {
  // Codex حسب الخطة ممكن ما عنده حد 5 ساعات: ناخذ أقصر حد إله
  const w = budget?.limit && (limits?.windows.find((x) => x.id === 'five_hour') ?? (limits?.engine === 'codex' ? limits.windows[0] : undefined));
  if (!w || (w.resetsAt ? w.resetsAt <= now : now - limits.at > 60 * 60_000)) return null;
  return w.used * 100 >= budget.limit ? { by: 'limit', cap: budget.limit, used: Math.round(w.used * 100), resetsAt: w.resetsAt, ...(limits.engine && { engine: limits.engine }) } : null;
}
const overBudget = (budget, spent, limits, now) =>
  (budget?.tokens && spent >= budget.tokens ? { by: 'tokens', cap: budget.tokens, used: spent } : overLimit(budget, limits, now));

// قبل ما يبدي شغل جديد
function checkLimit(budget, limits, now) {
  const over = overLimit(budget, limits, now);
  const which = over?.engine ? tr('حد Codex', 'Codex limit') : tr('حد الـ 5 ساعات', '5-hour limit');
  if (over) throw fail('NOT_READY', tr(`انصرف ${over.used}% من ${which}، وسقفك ${over.cap}%. ارفع السقف أو انتظر الحد يتجدد`, `${over.used}% of the ${which} is used, and your cap is ${over.cap}%. Raise the cap or wait for the limit to reset`));
}

module.exports = { UsageMeter, trackLimits, holdLimits, checkBudget, overBudget, checkLimit, spentOf };
