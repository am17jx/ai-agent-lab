// هذا الملف يشتغل داخل صفحة مشروع المستخدم (يقدمه preview.js): يمسك أخطاء المتصفح ويرسلها للبرنامج
(() => {
  if (window.__agentLab) return;
  window.__agentLab = true;
  const PATH = '/__agent-lab/report';
  const tr = (ar, en) => (window.__agentLabLanguage === 'en' ? en : ar);
  const realFetch = window.fetch.bind(window);
  const recent = new Map();
  let left = 60; // صفحة بيها حلقة أخطاء ما تغرق القائمة

  const send = (kind, title, details, extra) => {
    const text = String(title || '').slice(0, 400);
    if (!text) return;
    const last = recent.get(text);
    if ((last && Date.now() - last < 5000) || left <= 0) return;
    recent.set(text, Date.now());
    left--;
    const body = JSON.stringify({ kind, title: text, details: String(details || '').slice(0, 6000), page: location.pathname + location.search.replace(/=[^&]*/g, '=…'), ...extra });
    realFetch(PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  };

  const show = (value) => {
    if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`;
    if (typeof value === 'object' && value !== null) {
      try {
        return JSON.stringify(value).slice(0, 1000);
      } catch {
        return String(value);
      }
    }
    return String(value);
  };

  window.addEventListener('error', (e) => {
    const el = e.target;
    if (el && el !== window && el.tagName) {
      const url = el.src || el.href;
      if (url) send('resource', `${tr('ما تحمّل', "Didn't load")} ${el.tagName.toLowerCase()}: ${url.split('?')[0]}`, '');
      return;
    }
    send('error', e.error ? `${e.error.name}: ${e.error.message}` : e.message, e.error && e.error.stack, { file: e.filename, line: e.lineno });
  }, true);

  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    if (r && r.name === 'AbortError') return;
    send('error', r instanceof Error ? `${r.name}: ${r.message}` : `${tr('وعد فشل وما انمسك', 'Unhandled promise rejection')}: ${show(r)}`, r && r.stack);
  });

  const realError = console.error.bind(console);
  console.error = (...args) => {
    realError(...args);
    // %s مال React: نحط القيم بمكانها
    const list = args.slice();
    let first = show(list.shift());
    if (typeof args[0] === 'string') first = first.replace(/%[sdioOc]/g, (m) => (m === '%c' ? (list.shift(), '') : list.length ? show(list.shift()) : m));
    send('console', first.split('\n')[0], [first, ...list.map(show)].join('\n'));
  };

  const other = (url) => {
    try {
      return new URL(url, location.href).origin !== location.origin;
    } catch {
      return false;
    }
  };
  // أخطاء السيرفر بنفس العنوان يمسكها الوسيط، فهنا بس العناوين الثانية والطلبات اللي ما وصلت
  const failed = (method, url, status) => send('network', `${method} ${url.split('?')[0]} ${status ? `${tr('رجع', 'returned')} ${status}` : tr('ما وصل', "didn't get through")}`, '');
  window.fetch = async (input, init) => {
    const url = String((input && input.url) || input);
    const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    try {
      const res = await realFetch(input, init);
      if (res.status >= 500 && other(url)) failed(method, url, res.status);
      return res;
    } catch (err) {
      if (err.name !== 'AbortError') failed(method, url);
      throw err;
    }
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.addEventListener('load', () => this.status >= 500 && other(String(url)) && failed(method, String(url), this.status));
    this.addEventListener('error', () => failed(method, String(url)));
    return open.call(this, method, url, ...rest);
  };
})();
