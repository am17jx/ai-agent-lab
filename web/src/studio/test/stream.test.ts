import { beforeEach, expect, test, vi } from 'vitest';
import { Stream, type Message } from '../stream';

// EventSource وهمي: نتحكم بمتى يوصل كل شي
class FakeSource {
  static all: FakeSource[] = [];
  readyState = 0;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  constructor(readonly url: string) {
    FakeSource.all.push(this);
  }
  close() {
    this.readyState = 2;
  }
  send(message: Message) {
    this.readyState = 1;
    this.onopen?.();
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  fail(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }
  topics = () => new URL(this.url, 'http://x').searchParams.getAll('topic');
}

type S = { n: number };
const add = (s: S, ops: number[]): S => ({ n: s.n + ops.reduce((a, b) => a + b, 0) });
const last = () => FakeSource.all.at(-1)!;
let stream: Stream;

beforeEach(() => {
  vi.useFakeTimers();
  FakeSource.all = [];
  stream = new Stream('/stream', (url) => new FakeSource(url) as unknown as EventSource);
});

test('لقطة وبعدها تغييرات، والمستمع ينستدعى كل مرة', () => {
  const heard = vi.fn();
  stream.watch('app', add, heard);
  vi.runAllTimers();
  last().send({ topic: 'app', snapshot: { n: 1 } });
  last().send({ topic: 'app', ops: [2, 3] });
  expect(stream.read('app')).toEqual({ state: { n: 6 }, error: null });
  expect(heard).toHaveBeenCalledTimes(2);
});

test('شاشة تنسد وثانية تنفتح بنفس اللحظة: اتصال جديد واحد', () => {
  stream.watch('app', add, () => {});
  const stop = stream.watch('chat:a', add, () => {});
  vi.runAllTimers();
  expect(FakeSource.all).toHaveLength(1);
  stop();
  stream.watch('chat:b', add, () => {});
  vi.runAllTimers();
  expect(FakeSource.all).toHaveLength(2);
  expect(last().topics()).toEqual(['app', 'chat:b']);
});

test('إلغاء الاشتراك والرجوع مباشرة (StrictMode) ما يفتح اتصال ثاني', () => {
  const stop = stream.watch('app', add, () => {});
  vi.runAllTimers();
  stop();
  stream.watch('app', add, () => {});
  vi.runAllTimers();
  expect(FakeSource.all).toHaveLength(1);
});

test('الاتصال القديم يبقى لحد ما توصل أول لقطة من الجديد، وبعدها ما ينسمع منه', () => {
  stream.watch('app', add, () => {});
  vi.runAllTimers();
  const first = last();
  first.send({ topic: 'app', snapshot: { n: 1 } });
  stream.watch('chat:a', add, () => {});
  vi.runAllTimers();
  expect(first.readyState).not.toBe(2);
  last().send({ topic: 'app', snapshot: { n: 5 } });
  expect(first.readyState).toBe(2);
  first.onmessage?.({ data: JSON.stringify({ topic: 'app', ops: [100] }) });
  expect(stream.read('app').state).toEqual({ n: 5 });
});

test('والاتصال الجديد بعده ما رد: تغييرات القديم تبقى توصل', () => {
  stream.watch('app', add, () => {});
  vi.runAllTimers();
  const first = last();
  first.send({ topic: 'app', snapshot: { n: 1 } });
  stream.watch('chat:a', add, () => {});
  vi.runAllTimers();
  first.send({ topic: 'app', ops: [4] });
  expect(stream.read('app').state).toEqual({ n: 5 });
});

test('موضوع انترك وانفتح من جديد: القديم يبين مباشرة لحد ما توصل لقطته', () => {
  stream.watch('app', add, () => {});
  const stop = stream.watch('chat:a', add, () => {});
  vi.runAllTimers();
  last().send({ topic: 'chat:a', snapshot: { n: 7 } });
  stop();
  vi.runAllTimers();
  stream.watch('chat:a', add, () => {});
  expect(stream.read('chat:a').state).toEqual({ n: 7 });
});

test('خطأ بموضوع واحد ينحفظ، والباقي يبقى', () => {
  stream.watch('app', add, () => {});
  stream.watch('chat:a', add, () => {});
  vi.runAllTimers();
  last().send({ topic: 'app', snapshot: { n: 1 } });
  last().send({ topic: 'chat:a', error: { code: 'CHAT_NOT_FOUND', text: 'راحت' } });
  expect(stream.read('chat:a')).toEqual({ state: null, error: { code: 'CHAT_NOT_FOUND', text: 'راحت' } });
  expect(stream.read('app').state).toEqual({ n: 1 });
});

test('السيرفر انسد: يبين بدون اتصال، ويعيد المحاولة بفترات تزيد، ويقول resync لما يرجع', () => {
  const messages: boolean[] = [];
  stream.onMessage = (_, resync) => messages.push(resync);
  stream.watch('app', add, () => {});
  vi.runAllTimers();
  last().send({ topic: 'app', snapshot: { n: 1 } });
  last().fail(2);
  expect(stream.online).toBe(false);
  expect(stream.read('app').state).toEqual({ n: 1 }); // اللي كان معروض يبقى
  vi.advanceTimersByTime(1000);
  expect(FakeSource.all).toHaveLength(2);
  last().fail(2);
  vi.advanceTimersByTime(1000);
  expect(FakeSource.all).toHaveLength(2); // الثانية بعد ثانيتين
  vi.advanceTimersByTime(1000);
  expect(FakeSource.all).toHaveLength(3);
  last().send({ topic: 'app', snapshot: { n: 9 } });
  expect(stream.online).toBe(true);
  expect(messages).toEqual([false, true]);
});

test('انقطاع قصير والمتصفح يرجع لوحده: نفس الاتصال، وresync مرة وحدة', () => {
  const messages: boolean[] = [];
  stream.onMessage = (_, resync) => messages.push(resync);
  stream.watch('app', add, () => {});
  vi.runAllTimers();
  last().send({ topic: 'app', snapshot: { n: 1 } });
  last().fail(0);
  vi.advanceTimersByTime(20_000);
  expect(FakeSource.all).toHaveLength(1);
  last().send({ topic: 'app', snapshot: { n: 2 } });
  last().send({ topic: 'app', ops: [1] });
  expect(messages).toEqual([false, true, false]);
});

test('ما بقى أحد يستخدم شي: الاتصال ينسد', () => {
  const stop = stream.watch('app', add, () => {});
  vi.runAllTimers();
  stop();
  vi.runAllTimers();
  expect(last().readyState).toBe(2);
});
