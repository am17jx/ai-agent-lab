import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { invalidate, patchData, readQuery, watchQuery } from '../query';

// جواب السيرفر بيدنا: كل طلب ينتظر لحد ما نجاوبه
let waiting: { url: string; reply: (body: unknown, status?: number) => void }[] = [];
let key = '';
let n = 0;

beforeEach(() => {
  waiting = [];
  key = `/x${++n}`; // الذاكرة مشتركة بين الاختبارات، فكل واحد إله مساره
  vi.stubGlobal('fetch', (url: string) => new Promise<Response>((resolve) => {
    waiting.push({ url, reply: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});
const tick = () => new Promise((r) => setTimeout(r, 0));

test('مكونين على نفس المسار: طلب واحد', async () => {
  const a = vi.fn();
  watchQuery(key, a);
  watchQuery(key, vi.fn());
  expect(waiting.map((w) => w.url)).toEqual([`/api/studio${key}`]);
  expect(readQuery(key)).toMatchObject({ data: undefined, loading: true });
  waiting[0].reply([1]);
  await tick();
  expect(readQuery(key)).toEqual({ data: [1], error: null, loading: false });
  expect(a).toHaveBeenCalled();
});

test('تغيّر شي والطلب بالطريق: ينطلب مرة ثانية، والأخير هو اللي يبقى', async () => {
  watchQuery(key, vi.fn());
  invalidate((k) => k === key);
  invalidate((k) => k === key);
  waiting[0].reply('قديم');
  await tick();
  expect(waiting).toHaveLength(2);
  waiting[1].reply('جديد');
  await tick();
  expect(readQuery(key)).toEqual({ data: 'جديد', error: null, loading: false });
  expect(waiting).toHaveLength(2);
});

test('مسار ما معروض ما ينطلب مع invalidate، وينطلب لما ينعرض', async () => {
  const stop = watchQuery(key, vi.fn());
  waiting[0].reply(1);
  await tick();
  stop();
  invalidate((k) => k === key);
  expect(waiting).toHaveLength(1);
  watchQuery(key, vi.fn());
  expect(waiting).toHaveLength(2);
  expect(readQuery(key).data).toBe(1); // القديم معروض لحد ما يوصل الجديد
});

test('خطأ: القديم يبقى، والكود يوصل', async () => {
  watchQuery(key, vi.fn());
  waiting[0].reply(1);
  await tick();
  invalidate((k) => k === key);
  waiting[1].reply({ error: 'راح', code: 'FILE_NOT_FOUND' }, 404);
  await tick();
  const { data, loading, error } = readQuery(key);
  expect({ data, loading, message: error?.message }).toEqual({ data: 1, loading: false, message: 'راح' });
  expect(error).toMatchObject({ code: 'FILE_NOT_FOUND', status: 404 });
});

test('السيرفر مطفي والـ proxy يرد بنص: خطأ مفهوم', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 500, headers: { 'content-type': 'text/plain' } }));
  watchQuery(key, vi.fn());
  await tick();
  expect(readQuery(key).error).toMatchObject({ code: 'OFFLINE' });
});

test('patchData يعدّل المحفوظ، وإذا ما في شي محفوظ ما يسوي شي', async () => {
  patchData<number>(key, (x) => x + 1);
  watchQuery(key, vi.fn());
  waiting[0].reply(1);
  await tick();
  patchData<number>(key, (x) => x + 1);
  expect(readQuery(key).data).toBe(2);
});
