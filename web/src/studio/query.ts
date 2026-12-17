// القراءة من السيرفر مع ذاكرة صغيرة: نفس المسار ينطلب مرة وحدة مهما كان عدد المكونات اللي تستخدمه،
// والبيانات القديمة تبقى معروضة لحد ما توصل الجديدة. invalidate() تعيد طلب اللي معروض هسه
import { useCallback, useSyncExternalStore } from 'react';
import { call } from './client';

export interface Query<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
}

interface Entry {
  value: Query<unknown>;
  listeners: Set<() => void>;
  stale: boolean;
  busy: boolean;
  at: number;
}

const EMPTY: Query<never> = { data: undefined, error: null, loading: true };
const IDLE: Query<never> = { ...EMPTY, loading: false }; // ما في شي ينطلب
const FRESH = 3000; // مكوّن ثاني انفتح بعد لحظة: نفس البيانات تكفي
const MAX_KEPT = 80;

const cache = new Map<string, Entry>();

function update(entry: Entry, changes: Partial<Query<unknown>>) {
  entry.value = { ...entry.value, ...changes };
  for (const listener of entry.listeners) listener();
}

async function load(key: string, entry: Entry) {
  entry.stale = true;
  if (entry.busy) return; // الطلب الشغال يعيد نفسه لما يخلص
  entry.busy = true;
  if (!entry.value.loading) update(entry, { loading: true });
  while (entry.stale) {
    entry.stale = false;
    try {
      const data = await call('GET', key);
      // تغيّر شي والطلب بالطريق: الجواب ممكن قديم، نطلب من جديد قبل ما نعرضه، إلا إذا ما عندنا شي معروض
      if (!entry.stale || entry.value.data === undefined) update(entry, { data, error: null });
    } catch (error) {
      update(entry, { error: error as Error });
    }
  }
  entry.at = Date.now();
  entry.busy = false;
  update(entry, { loading: false });
}

function entryOf(key: string) {
  let entry = cache.get(key);
  if (!entry) {
    entry = { value: EMPTY, listeners: new Set(), stale: true, busy: false, at: 0 };
    cache.set(key, entry);
    for (const [k, e] of cache) {
      if (cache.size <= MAX_KEPT) break;
      if (!e.listeners.size && !e.busy && k !== key) cache.delete(k);
    }
  }
  return entry;
}

// المعروض هسه ينطلب من جديد، والباقي ينطلب لما ينعرض
export function invalidate(match: (key: string) => boolean) {
  for (const [key, entry] of cache) {
    if (!match(key)) continue;
    entry.at = 0;
    if (entry.listeners.size) load(key, entry);
  }
}

// تعديل مباشر على بيانات محفوظة (مثل حالة محادثة وصلت من قناة التحديث)
export function patchData<T>(key: string, change: (data: T) => T) {
  const entry = cache.get(key);
  if (entry?.value.data === undefined) return;
  const data = change(entry.value.data as T);
  if (data !== entry.value.data) update(entry, { data });
}

export const readQuery = <T>(key: string) => (cache.get(key)?.value ?? EMPTY) as Query<T>;

export function watchQuery(key: string, listener: () => void) {
  const entry = entryOf(key);
  entry.listeners.add(listener);
  if (!entry.busy && Date.now() - entry.at > FRESH) load(key, entry);
  return () => { entry.listeners.delete(listener); };
}

export function useQuery<T>(key: string | null): Query<T> & { reload: () => void } {
  const subscribe = useCallback((listener: () => void) => (key === null ? () => {} : watchQuery(key, listener)), [key]);
  const read = () => (key === null ? IDLE : readQuery<T>(key));
  const value = useSyncExternalStore(subscribe, read, read);
  const reload = useCallback(() => {
    if (key !== null) load(key, entryOf(key));
  }, [key]);
  return { ...value, reload };
}
