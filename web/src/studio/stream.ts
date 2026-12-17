// قناة التحديث: اتصال واحد لكل تبويب، لأن المتصفح يسمح بستة اتصالات بس لنفس السيرفر.
// كل موضوع (app، أو محادثة، أو فريق) إله مخزن: لقطة كاملة، وبعدها التغييرات بس.
// إذا تبدلت المواضيع ينفتح اتصال جديد، والقديم يبقى لحد ما توصل لقطات الجديد، فما يضيع تغيير بينهم
export interface Topic<S> {
  state: S | null;
  error: { code: string; text: string } | null; // الموضوع ما انفتح (مثل محادثة انحذفت)
}

type Reduce = (state: unknown, ops: unknown[]) => unknown;
export type Message = { topic: string; snapshot?: unknown; error?: { code: string; text: string }; ops?: unknown[] };

interface Store {
  value: Topic<unknown>;
  reduce: Reduce;
  listeners: Set<() => void>;
  usedAt: number;
}

const EMPTY: Topic<never> = { state: null, error: null };
const MAX_KEPT = 12; // مواضيع انسدت وبعدها محفوظة: الرجوع إلها يبين مباشرة لحد ما توصل لقطتها الجديدة
const MAX_WAIT = 10_000;
const CLOSED = 2; // EventSource.CLOSED

export class Stream {
  // كل رسالة توصل، بعد ما يتحدث المخزن. resync: رجع الاتصال بعد انقطاع، وممكن ضاعت إشعارات
  onMessage: (message: Message, resync: boolean) => void = () => {};
  online = true;

  private stores = new Map<string, Store>();
  private source: EventSource | null = null;
  private old: EventSource[] = []; // اتصالات انتبدلت وبعدها تشتغل لحد ما يرد الجديد
  private opened = ''; // مواضيع الاتصال الحالي
  private lost = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private onlineListeners = new Set<() => void>();
  private clock = 0;

  constructor(private readonly url: string, private readonly connect = (url: string) => new EventSource(url)) {}

  read<S>(topic: string): Topic<S> {
    return (this.stores.get(topic)?.value ?? EMPTY) as Topic<S>;
  }

  // يبقي الموضوع مفتوح لحد ما تنستدعى الدالة اللي يرجعها
  watch<S, O>(topic: string, reduce: (state: S, ops: O[]) => S, listener: () => void) {
    let store = this.stores.get(topic);
    if (!store) {
      store = { value: EMPTY, reduce: reduce as Reduce, listeners: new Set(), usedAt: 0 };
      this.stores.set(topic, store);
    }
    store.listeners.add(listener);
    store.usedAt = ++this.clock;
    this.plan(0);
    return () => {
      store.listeners.delete(listener);
      this.plan(0);
    };
  }

  onOnline = (listener: () => void) => {
    this.onlineListeners.add(listener);
    return () => this.onlineListeners.delete(listener);
  };

  close() {
    clearTimeout(this.timer);
    this.source?.close();
    this.source = null;
    this.opened = '';
    this.closeOld();
  }

  private closeOld() {
    for (const source of this.old) source.close();
    this.old = [];
  }

  // التغييرات اللي تصير بنفس اللحظة (شاشة تنسد وثانية تنفتح) تنجمع باتصال واحد
  private plan(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.sync(), ms);
  }

  private sync() {
    const wanted = [...this.stores].filter(([, s]) => s.listeners.size).map(([topic]) => topic).sort();
    this.forgetOld();
    if (!wanted.length) return this.close();
    const query = wanted.map((t) => `topic=${encodeURIComponent(t)}`).join('&');
    if (query !== this.opened || !this.source || this.source.readyState === CLOSED) this.open(query);
  }

  private open(query: string) {
    if (this.source) this.old.push(this.source);
    const source = this.connect(`${this.url}?${query}`);
    this.source = source;
    this.opened = query;
    source.onopen = () => {
      this.failures = 0;
      this.setOnline(true);
    };
    source.onmessage = (event) => {
      if (source.readyState === CLOSED) return;
      if (this.source === source) this.closeOld(); // اللقطات وصلت، فالقديم ما إله لزوم
      this.receive(JSON.parse(event.data));
    };
    source.onerror = () => {
      if (this.source !== source) return source.close();
      this.closeOld();
      this.lost = true;
      this.setOnline(false);
      // المتصفح يعيد المحاولة لوحده، إلا إذا السيرفر رد بخطأ: وقتها إحنا نعيدها
      if (source.readyState === CLOSED) this.plan(Math.min(MAX_WAIT, 1000 * 2 ** this.failures++));
    };
  }

  private receive(message: Message) {
    const store = this.stores.get(message.topic);
    if (store) {
      if (message.ops) {
        if (store.value.state !== null) store.value = { state: store.reduce(store.value.state, message.ops), error: null };
      } else {
        store.value = message.error ? { state: null, error: message.error } : { state: message.snapshot, error: null };
      }
      for (const listener of store.listeners) listener();
    }
    const resync = this.lost && message.topic === 'app' && !message.ops;
    if (resync) this.lost = false;
    this.onMessage(message, resync);
  }

  private setOnline(online: boolean) {
    if (this.online === online) return;
    this.online = online;
    for (const listener of this.onlineListeners) listener();
  }

  private forgetOld() {
    const unused = [...this.stores].filter(([, s]) => !s.listeners.size).sort((a, b) => b[1].usedAt - a[1].usedAt);
    for (const [topic] of unused.slice(MAX_KEPT)) this.stores.delete(topic);
  }
}
