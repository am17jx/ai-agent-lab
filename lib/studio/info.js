// معلومات Claude على هذا الجهاز: الموديلات المتاحة، ونوع الاشتراك، والأوامر، وقد باقي من الحد.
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
  const windows = WINDOWS.filter((id) => typeof raw.unifiedWindows?.[id]?.utilization === 'number').map((id) => {
    const w = raw.unifiedWindows[id];
    return { id, used: w.utilization, resetsAt: w.resetsAt ? w.resetsAt * 1000 : null };
  });
  if (!windows.length && typeof raw.utilization === 'number' && raw.rateLimitType) windows.push({ id: raw.rateLimitType, used: raw.utilization, resetsAt: raw.resetsAt ? raw.resetsAt * 1000 : null });
  return { status: str(raw.status), resetsAt: raw.resetsAt ? raw.resetsAt * 1000 : null, windows, at: now };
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
  let limits = null;

  async function read() {
    const sdk = await loadSdk();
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
      return { ...value, limits };
    },
    limits: () => limits,
    onLimits(raw) {
      limits = cleanLimits(raw, now());
      hub.publish('app', { op: 'limits', limits });
    },
  };
}

module.exports = { createInfo, cleanLimits };
