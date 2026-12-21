// معاينة المشروع وية التقاط الأخطاء: وسيط محلي بين المتصفح وسيرفر المشروع. يمرر كل شي مثل ما هو، ويضيف للصفحة ملف صغير
// (previewCapture.js) يرسل أخطاء المتصفح، ويسجل ردود السيرفر 500 وفوق. يشتغل على 127.0.0.1 بس، ولعناوين هذا الجهاز بس.
// بالكونتينر (AGENT_LAB_PREVIEW_PORTS=3900-3909) المتصفح ما يوصل إلا لهاي المنافذ، فالمعاينات تاخذ منها
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const zlib = require('zlib');
const { Transform } = require('stream');
const { fail } = require('./errors');
const { getLanguage, tr } = require('./language');
const { str } = require('./toolView');

const HOST = process.env.AGENT_LAB_BIND || '127.0.0.1';
const [FIRST, LAST] = (process.env.AGENT_LAB_PREVIEW_PORTS || '0-0').split('-').map(Number); // 0: أي منفذ فاضي
const PORTS = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i);
const OWN = '/__agent-lab/';
const TAG = `<script src="${OWN}capture.js"></script>`;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_REPORT = 64 * 1024;
const MAX_HEAD = 64 * 1024; // إذا ما لكينا <head> لحد هنا، ما نضيف شي
const NOISE = /ResizeObserver loop|\[vite\]|\[HMR\]|React DevTools|WebSocket connection|favicon\.ico|^Script error\.?$/i;

function targetOf(input) {
  let url;
  try {
    url = new URL(str(input).trim());
  } catch {
    throw fail('INVALID_INPUT', tr('اكتب عنوان كامل، مثل http://localhost:5173', 'Write a full address, such as http://localhost:5173'));
  }
  if (!/^https?:$/.test(url.protocol) || !LOCAL.has(url.hostname)) throw fail('INVALID_INPUT', tr('المعاينة لعناوين جهازك بس، مثل http://localhost:5173', 'Previews are only for addresses on your computer, such as http://localhost:5173'));
  return url;
}

// يضيف السكربت بعد <head> والصفحة تمر. latin1 حتى البايتات تبقى مثل ما هي، مهما كان الترميز
function injector() {
  let head = '';
  let done = false;
  const place = (last) => {
    const m = /<head(?:\s[^>]*)?>/i.exec(head) ?? (last || head.length > MAX_HEAD ? /<html(?:\s[^>]*)?>|<!doctype[^>]*>/i.exec(head) : null);
    if (!m && !last && head.length <= MAX_HEAD) return null;
    done = true;
    const at = m ? m.index + m[0].length : 0;
    const out = m || /<\w/.test(head) ? head.slice(0, at) + TAG + head.slice(at) : head;
    head = '';
    return Buffer.from(out, 'latin1');
  };
  return new Transform({
    transform(chunk, _, next) {
      if (done) return next(null, chunk);
      head += chunk.toString('latin1');
      return next(null, place(false) ?? undefined);
    },
    flush(next) {
      next(null, done ? undefined : place(true));
    },
  });
}

const DECODERS = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

// onProblem({ title, details, file, line, urgent })
function createPreview(address, { onProblem, ports = PORTS }) {
  const target = targetOf(address);
  const lib = target.protocol === 'https:' ? https : http;
  let own = '';

  const options = (req) => {
    const headers = { ...req.headers, host: target.host };
    // سيرفرات التطوير ترفض طلب Origin مالته غير عنوانها
    for (const name of ['origin', 'referer']) if (headers[name]) headers[name] = headers[name].replace(/^https?:\/\/[^/]+/, target.origin);
    return {
      protocol: target.protocol, hostname: target.hostname.replace(/[[\]]/g, ''), port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method, path: req.url, headers,
      rejectUnauthorized: false, // شهادة تطوير على نفس الجهاز
    };
  };

  function problem({ title, details = '', file = '', line = null, urgent = false }) {
    if (!title || NOISE.test(title)) return;
    onProblem({ title, details, file, line, urgent });
  }

  function report(req, res) {
    const site = req.headers['sec-fetch-site'];
    if (req.method !== 'POST' || (site && site !== 'same-origin')) return res.writeHead(403).end();
    let body = '';
    req.setEncoding('utf8').on('data', (c) => {
      body += c;
      if (body.length > MAX_REPORT) req.destroy();
    }).on('end', () => {
      res.writeHead(204).end();
      let data;
      try {
        data = JSON.parse(body);
      } catch {
        return;
      }
      // http://localhost:1234/src/App.tsx?t=1 ← src/App.tsx. ممكن يكون ملف مبني، فما نأكد إنه موجود هنا
      const file = /^https?:\/\/[^/]+\/([^?#]+)/.exec(str(data.file))?.[1] ?? '';
      problem({
        title: str(data.title).split('\n')[0].slice(0, 200),
        details: tr(`بالمتصفح، بصفحة ${str(data.page).slice(0, 300) || '/'}${data.details ? `\n\n\`\`\`text\n${str(data.details)}\n\`\`\`` : ''}`, `In the browser, on page ${str(data.page).slice(0, 300) || '/'}${data.details ? `\n\n\`\`\`text\n${str(data.details)}\n\`\`\`` : ''}`),
        file: file.startsWith('@') ? '' : file,
        line: Number.isInteger(data.line) ? data.line : null,
        urgent: data.kind === 'error',
      });
    });
    return undefined;
  }

  function forward(req, res) {
    const wantsPage = /text\/html/.test(req.headers.accept ?? '');
    const out = lib.request(options(req), (back) => {
      const headers = { ...back.headers };
      if (headers.location) headers.location = headers.location.replace(target.origin, own);
      const pathOnly = req.url.split('?')[0];
      if (back.statusCode >= 500) problem({ title: tr(`${req.method} ${pathOnly} رجع ${back.statusCode}`, `${req.method} ${pathOnly} returned ${back.statusCode}`), details: tr('رد من سيرفر المشروع وقت المعاينة.', "A response from the project's server during the preview."), urgent: true });
      const decode = DECODERS[headers['content-encoding']];
      const page = wantsPage && /text\/html/.test(headers['content-type'] ?? '') && req.method === 'GET' && (!headers['content-encoding'] || decode);
      if (!page) {
        res.writeHead(back.statusCode, headers);
        back.pipe(res);
        return;
      }
      delete headers['content-length'];
      delete headers['content-encoding'];
      delete headers.etag;
      res.writeHead(back.statusCode, headers);
      const steps = [back, ...(decode ? [decode()] : []), injector(), res];
      steps.reduce((from, to) => from.on('error', () => res.destroy()).pipe(to));
    });
    out.on('error', (err) => {
      if (res.headersSent || res.destroyed) return res.destroy();
      res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
      const reason = err.code === 'ECONNREFUSED' || err.name === 'AggregateError' ? tr('سيرفر المشروع ما يرد على هذا العنوان. يمكن بعده يبدي، أو وقف.', "The project's server isn't responding at this address. It may still be starting, or it stopped.") : tr(`ما وصلت لسيرفر المشروع (${err.code ?? 'خطأ'}).`, `Couldn't reach the project's server (${err.code ?? 'error'}).`);
      res.end(tr(`<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><title>المعاينة</title><body style="font:16px/1.9 system-ui;padding:3rem;background:#0a0a0a;color:#ededed">${reason}<script>setTimeout(()=>location.reload(),3000)</script>`, `<!doctype html><html dir="ltr" lang="en"><meta charset="utf-8"><title>Preview</title><body style="font:16px/1.9 system-ui;padding:3rem;background:#0a0a0a;color:#ededed">${reason}<script>setTimeout(()=>location.reload(),3000)</script>`));
      return undefined;
    });
    res.on('close', () => out.destroy());
    req.pipe(out);
  }

  const server = http.createServer((req, res) => {
    // DNS rebinding: موقع ثاني ما يوصل لسيرفر المشروع عن طريقنا
    if (!LOCAL.has(String(req.headers.host ?? '').replace(/:\d+$/, ''))) return res.writeHead(403).end();
    if (req.url === `${OWN}capture.js`) {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(`window.__agentLabLanguage = '${getLanguage()}';\n${fs.readFileSync(path.join(__dirname, 'previewCapture.js'), 'utf8')}`);
    }
    if (req.url === `${OWN}report`) return report(req, res);
    return forward(req, res);
  });

  // WebSocket: التحديث الفوري بسيرفرات التطوير، وأي اتصال حي بالمشروع
  server.on('upgrade', (req, socket, head) => {
    if (!LOCAL.has(String(req.headers.host ?? '').replace(/:\d+$/, ''))) return socket.destroy();
    const out = lib.request(options(req));
    const drop = () => socket.destroy();
    socket.on('error', () => out.destroy());
    out.on('error', drop);
    out.on('response', drop);
    out.on('upgrade', (back, upstream, first) => {
      const lines = Object.entries(back.headers).flatMap(([k, v]) => [v].flat().map((x) => `${k}: ${x}`));
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
      if (first.length) socket.write(first);
      upstream.on('error', drop).on('close', drop);
      socket.on('close', () => upstream.destroy());
      upstream.pipe(socket).pipe(upstream);
    });
    if (head.length) out.write(head);
    out.end();
    return undefined;
  });

  return new Promise((resolve, reject) => {
    const left = [...ports];
    const next = () => server.listen(left.shift(), HOST);
    server.on('error', (err) => {
      if (err.code !== 'EADDRINUSE') return reject(err);
      return left.length ? next() : reject(fail('NOT_READY', tr('كل منافذ المعاينة مشغولة. وقّف معاينة مفتوحة وجرّب من جديد', 'All preview ports are in use. Stop an open preview and try again')));
    });
    server.once('listening', () => {
      own = `http://localhost:${server.address().port}`;
      resolve({
        target: target.href,
        url: `${own}${target.pathname}${target.search}`,
        close() {
          server.closeAllConnections();
          server.close();
        },
      });
    });
    next();
  });
}

// معاينة وحدة لكل مشروع وعنوان
function createPreviews({ issues, hub, ports }) {
  const open = new Map(); // رقم المشروع ← { target: Promise }
  const of = (pid) => open.get(pid) ?? open.set(pid, new Map()).get(pid);
  const changed = (pid) => hub.publish('app', { op: 'runs', projectId: pid });
  return {
    async list(pid) {
      return (await Promise.all([...of(pid).values()])).map(({ target, url }) => ({ target, url }));
    },
    async start(pid, address) {
      const key = targetOf(address).origin;
      const all = of(pid);
      if (!all.has(key)) {
        const made = createPreview(address, {
          ports,
          onProblem: ({ urgent, ...found }) => issues.report(pid, { kind: 'runtime', severity: urgent ? 'high' : 'medium', ...found }, { type: 'browser', id: key, by: key }),
        });
        all.set(key, made);
        made.catch(() => all.delete(key));
      }
      const { target, url } = await all.get(key);
      changed(pid);
      return { target, url };
    },
    async stop(pid, address) {
      const key = targetOf(address).origin;
      const made = of(pid).get(key);
      of(pid).delete(key);
      if (made) (await made).close();
      changed(pid);
    },
    async closeProject(pid) {
      const list = [...of(pid).values()];
      open.delete(pid);
      for (const made of list) (await made).close();
    },
    async closeAll() {
      for (const pid of [...open.keys()]) await this.closeProject(pid);
    },
  };
}

module.exports = { createPreview, createPreviews };
