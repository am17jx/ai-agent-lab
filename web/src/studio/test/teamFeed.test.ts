import { describe, expect, test } from 'vitest';
import { feedOf, type FeedBlock } from '../teamFeed';
import type { TeamLog } from '../types';

let n = 0;
const entry = (fields: Partial<TeamLog> & Pick<TeamLog, 'kind'>): TeamLog => ({ id: `l${++n}`, at: n, ...fields });
const task = (id: string, status: TeamLog['status'], from: string, more: Partial<TeamLog> = {}) => entry({ kind: 'task', task: id, title: `عنوان ${id}`, status, from, ...more });
const events = (blocks: FeedBlock[]) => blocks.flatMap((b) => (b.type === 'events' ? b.list.map((e) => [e.who, e.text, e.target].filter(Boolean).join(' ')) : []));

describe('سجل الفريق', () => {
  test('الهدف هو أول رسالة، من المستخدم للقائد', () => {
    expect(feedOf('سوّوا موقع', 5, [])).toEqual([{ type: 'message', id: 'goal', at: 5, from: 'user', to: 'lead', text: 'سوّوا موقع' }]);
  });

  test('الأحداث المتتالية تنجمع، والرسالة تفصل بينها', () => {
    const blocks = feedOf('هدف', 0, [
      entry({ kind: 'joined', from: 'web', text: 'الواجهة' }),
      entry({ kind: 'joined', from: 'api', text: 'السيرفر' }),
      entry({ kind: 'message', from: 'web', to: 'api', text: 'شنو شكل الرد؟' }),
      entry({ kind: 'status', status: 'done', reason: null }),
    ]);
    expect(blocks.map((b) => (b.type === 'events' ? b.list.length : b.type))).toEqual(['message', 2, 'message', 1]);
  });

  test('مهام انوزّعت سوا تصير سطر واحد، والمهمة الوحدة تبين بعنوانها', () => {
    expect(events(feedOf('هدف', 0, [task('t1', 'pending', 'web'), task('t2', 'pending', 'api'), task('t3', 'pending', 'web')]))).toEqual(['القائد وزّع 3 مهام على web، api']);
    expect(events(feedOf('هدف', 0, [task('t1', 'pending', 'web')]))).toEqual(['القائد كلّف web بـ عنوان t1']);
  });

  test('مهمة رجعت للدور مو مهمة جديدة', () => {
    const list = events(feedOf('هدف', 0, [task('t1', 'pending', 'web'), task('t1', 'in_progress', 'web'), task('t1', 'blocked', 'web', { text: 'ناقص مفتاح' }), task('t1', 'pending', 'api')]));
    expect(list).toEqual(['القائد كلّف web بـ عنوان t1', 'web بدا بـ عنوان t1', 'web علّق عنوان t1', 'api رجعتله مهمة: عنوان t1']);
  });

  test('سبب التعليق يبين، ونتيجة المهمة الخالصة تبقى باللوحة', () => {
    const [, block] = feedOf('هدف', 0, [task('t1', 'blocked', 'web', { text: 'ناقص مفتاح' }), task('t1', 'completed', 'lead', { text: 'تم' })]);
    expect(block.type === 'events' && block.list.map((e) => [e.tone, e.detail])).toEqual([['warn', 'ناقص مفتاح'], ['good', '']]);
  });

  test('القائد وقّف عضو', () => {
    expect(events(feedOf('هدف', 0, [entry({ kind: 'stopped', from: 'web', text: 'غيّرنا الخطة' })]))).toEqual(['القائد وقّف web']);
  });
});
