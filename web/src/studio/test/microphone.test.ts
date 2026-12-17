import { describe, expect, it } from 'vitest';
import { clock, insertSpoken, toPcm } from '../microphone';

describe('insertSpoken', () => {
  it('مربع فاضي: الكلام كما هو، والمؤشر بآخره', () => {
    expect(insertSpoken('', 0, 0, 'ضيف زر')).toEqual({ text: 'ضيف زر', caret: 6 });
  });

  it('مسافة وحدة بينه وبين اللي قبله وبعده', () => {
    expect(insertSpoken('أريد بالصفحة', 4, 4, 'زر بحث').text).toBe('أريد زر بحث بالصفحة');
    expect(insertSpoken('أريد ', 5, 5, 'زر').text).toBe('أريد زر');
    expect(insertSpoken('أريد.', 4, 4, 'زر').text).toBe('أريد زر.');
  });

  it('المحدد ينبدل بالكلام', () => {
    const { text, caret } = insertSpoken('غيّر اللون الأحمر هنا', 11, 17, 'الأزرق');
    expect(text).toBe('غيّر اللون الأزرق هنا');
    expect(text.slice(0, caret)).toBe('غيّر اللون الأزرق');
  });
});

it('العينات تتحول لـ Int16، والعالي ينقص للحد', () => {
  expect([...new Int16Array(toPcm(Float32Array.of(0, 1, -1, 2, 0.5)))]).toEqual([0, 32767, -32767, 32767, 16384]);
});

it('الوقت', () => {
  expect([clock(0), clock(9.8), clock(75), clock(300)]).toEqual(['0:00', '0:09', '1:15', '5:00']);
});
