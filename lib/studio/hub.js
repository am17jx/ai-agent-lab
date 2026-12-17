// قناة التحديث: كل تبويب بالمتصفح يفتح اتصال واحد (Server-Sent Events) ويختار المواضيع اللي يريدها.
// عند الاتصال توصله لقطة كاملة لكل موضوع، وبعدها التغييرات بس. إذا انقطع، يرجع يتصل وتوصله لقطة جديدة
const FLUSH_MS = 40;
const PING_MS = 25_000;

// إشعار «هاي القائمة تغيّرت» لمشروع واحد
const PROJECT_LISTS = new Set(['files', 'chats', 'issues', 'checks', 'runs', 'usage']);

const listKey = (op) => {
  if (PROJECT_LISTS.has(op.op)) return `${op.op}:${op.projectId}`;
  if (op.op === 'chat') return `chat:${op.chat.id}`;
  if (op.op === 'team') return `team:${op.team.id}`;
  return op.op === 'projects' || op.op === 'limits' ? op.op : null;
};

// النص الحي يوصل حرف حرف: ندمج الإضافات المتتالية لنفس العنصر، ونخلي آخر نسخة بس من العنصر المتكرر
function mergeOps(ops) {
  const out = [];
  for (const op of ops) {
    const last = out.at(-1);
    if (op.op === 'append' && last?.op === 'append' && last.id === op.id && last.field === op.field) {
      out[out.length - 1] = { ...last, text: last.text + op.text };
    } else if (op.op === 'put' && last?.op === 'put' && last.item.id === op.item.id) {
      out[out.length - 1] = op;
    } else if (op.op === 'lines' && last?.op === 'lines') {
      out[out.length - 1] = { op: 'lines', lines: [...last.lines, ...op.lines] };
    } else if (op.op === 'state' && last?.op === 'state') {
      out[out.length - 1] = { op: 'state', state: { ...last.state, ...op.state } };
    } else {
      // إشعارات القوائم (ملفات تغيّرت، حالة محادثة أو فريق): آخر وحدة لنفس الشي تكفي
      const key = listKey(op);
      const old = key ? out.findIndex((o) => listKey(o) === key) : -1;
      if (old !== -1) out.splice(old, 1);
      out.push(op);
    }
  }
  return out;
}

class Hub {
  constructor({ flushMs = FLUSH_MS } = {}) {
    this.flushMs = flushMs;
    this.clients = new Set();
    this.queues = new Map(); // موضوع ← عمليات بانتظار الإرسال
  }

  hasListeners(topic) {
    for (const c of this.clients) if (c.topics.has(topic)) return true;
    return false;
  }

  publish(topic, op) {
    if (!this.hasListeners(topic)) return; // اللي يتصل بعدين ياخذ لقطة كاملة
    if (!this.queues.has(topic)) this.queues.set(topic, []);
    this.queues.get(topic).push(op);
    this.timer ??= setTimeout(() => this.flush(), this.flushMs);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const [topic, ops] of this.queues) {
      const data = JSON.stringify({ topic, ops: mergeOps(ops) });
      for (const c of this.clients) if (c.topics.has(topic)) c.send(data);
    }
    this.queues.clear();
  }

  // snapshots: [{ topic, snapshot }]. كلها وقبلها الاشتراك بنفس اللحظة، فما يضيع تغيير وما يتكرر
  connect(req, res, snapshots) {
    this.flush();
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const client = { topics: new Set(snapshots.map((s) => s.topic)), send: (data) => res.write(`data: ${data}\n\n`) };
    this.clients.add(client);
    for (const s of snapshots) client.send(JSON.stringify(s));
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);
    const done = () => {
      clearInterval(ping);
      this.clients.delete(client);
    };
    res.on('close', done);
    return done;
  }
}

module.exports = { Hub, mergeOps };
