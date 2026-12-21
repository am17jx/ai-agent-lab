// معلومات Claude و Codex على هذا الجهاز: الموديلات المتاحة، ونوع الاشتراك، والأوامر، وقد باقي من الحد.
// نشغّل Claude Code لحظة بدون ما نرسل رسالة، فما يصرف من الاشتراك
const fs = require('fs');
const { fail } = require('./errors');
const { childEnv, inputChannel } = require('./sdk');
const { cleanCommands } = require('./chat');
const { tr } = require('./language');
const { str } = require('./toolView');

const FRESH = 10 * 60_000;
const TIMEOUT = 30_000;
const WINDOWS = ['five_hour', 'seven_day'];

// النافذتين (5 ساعات، وأسبوع) توصل بحقل غير موثّق، فنعتبره اختياري: إذا راح، يبقى الموثّق
function cleanLimits(raw, now) {
  if (!raw) return null;
  if (raw.engine === 'codex') return codexLimits(raw, now);
  const windows = WINDOWS.filter((id) => typeof raw.unifiedWindows?.[id]?.utilization === 'number').map((id) => {
    const w = raw.unifiedWindows[id];
    return { id, used: w.utilization, resetsAt: w.resetsAt ? w.resetsAt * 1000 : null };
  });
  if (!windows.length && typeof raw.utilization === 'number' && raw.rateLimitType) windows.push({ id: raw.rateLimitType, used: raw.utilization, resetsAt: raw.resetsAt ? raw.resetsAt * 1000 : null });
  return { status: str(raw.status), resetsAt: raw.resetsAt ? raw.resetsAt * 1000 : null, windows, at: now };
}

// Codex: نافذتين حسب الخطة (5 ساعات، أو يوم، أو أسبوع)، والاسم يطلع من طولها
const DAY = 24 * 60;
const windowId = (minutes) => (Math.abs(minutes - 300) < 60 ? 'five_hour' : Math.abs(minutes - DAY) < 60 ? 'day' : Math.abs(minutes - 7 * DAY) < 60 ? 'seven_day' : `m${minutes}`);
function codexLimits(raw, now) {
  const windows = new Map(); // نافذتين بنفس الطول: الأعلى تكفي
  for (const w of [raw.primary, raw.secondary]) {
    if (typeof w?.usedPercent !== 'number') continue;
    const id = windowId(w.windowDurationMins ?? 0);
    const used = w.usedPercent / 100;
    if (!windows.has(id) || windows.get(id).used < used) windows.set(id, { id, used, resetsAt: w.resetsAt ? w.resetsAt * 1000 : null });
  }
  return { engine: 'codex', status: str(raw.rateLimitReachedType) || 'allowed', resetsAt: null, windows: [...windows.values()], at: now };
}

const cleanModel = (m) => ({
  value: m.value,
  name: str(m.displayName) || m.value,
  description: str(m.description),
  resolved: str(m.resolvedModel),
  older: m.overflow === true,
  efforts: m.supportsEffort ? m.supportedEffortLevels ?? [] : [],
  auto: m.supportsAutoMode === true,
});

function createInfo({ loadSdk, env, cwd, hub, now = Date.now, timeout = TIMEOUT }) {
  let value;
  let at = 0;
  let loading;
  let codex; // آخر جواب من codexInfo
  let asked = 0;
  const limits = { claude: null, codex: null };

  function onLimits(raw) {
    const engine = raw?.engine ?? 'claude';
    limits[engine] = cleanLimits(raw, now());
    hub.publish('app', { op: 'limits', engine, limits: limits[engine] });
  }

  async function read() {
    const [claude] = await Promise.all([loadSdk().then(readClaude), readCodex()]);
    return claude;
  }

  // Codex إضافة يفعّلها المستخدم: مطفي أو بيه مشكلة، Claude يبقى يشتغل والواجهة تكول شنو الناقص
  async function readCodex() {
    const turn = ++asked;
    const next = await (await loadSdk()).codexInfo?.();
    if (turn !== asked) return; // تفعّل أو انطفى والسؤال بالطريق: الجواب الأحدث هو الصحيح
    codex = next;
    if (next?.limits) onLimits(next.limits);
    else if (next?.state === 'off' && limits.codex) {
      limits.codex = null;
      hub.publish('app', { op: 'limits', engine: 'codex', limits: null });
    }
  }
  const link = () => ({ state: codex?.state ?? 'off', plan: codex?.plan ?? '', main: codex?.main ?? null, error: codex?.error ?? '' });

  async function readClaude(sdk) {
    const channel = inputChannel();
    let query;
    let timer;
    try {
      fs.mkdirSync(cwd, { recursive: true });
      query = sdk.query({ prompt: channel, options: { cwd, env: childEnv(env), settingSources: ['user'], strictMcpConfig: true, persistSession: false } });
      const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(tr('Claude ما جاوب بالوقت', "Claude didn't answer in time"))), timeout); });
      const init = await Promise.race([query.initializationResult(), late]);
      const account = init.account ?? {};
      return {
        models: (init.models ?? []).map(cleanModel),
        commands: cleanCommands(init.commands),
        plan: str(account.subscriptionType) || (account.apiKeySource || account.tokenSource ? 'API' : ''),
      };
    } catch (err) {
      throw fail('AGENT_FAILED', tr(`ما قدرت أشغّل Claude: ${err.message}`, `Couldn't start Claude: ${err.message}`));
    } finally {
      clearTimeout(timer);
      channel.close();
      query?.close();
    }
  }

  return {
    async get({ fresh = false } = {}) {
      if (!value || fresh || now() - at > FRESH) {
        loading ??= read().then((v) => { value = v; at = now(); }).finally(() => { loading = undefined; });
        await loading;
      }
      return { ...value, models: [...value.models, ...(codex?.models ?? [])], limits: limits.claude, codex: link() };
    },
    limits: (engine = 'claude') => limits[engine],
    // حالة ربط Codex لوحدها، بدون ما ننتظر Claude
    async codex({ fresh = false } = {}) {
      if (!codex || fresh) await readCodex();
      return link();
    },
    codexModel: () => codex?.main ?? null, // null: Codex مو جاهز
    onLimits,
  };
}

module.exports = { createInfo, cleanLimits };
