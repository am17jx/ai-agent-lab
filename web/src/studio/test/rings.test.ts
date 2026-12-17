import { describe, expect, it } from 'vitest';
import { placed } from '../rings';

const list = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('placed', () => {
  it('الأقرب للنواة يمتلي أول، وما يطلع مدار فارغ', () => {
    expect(placed(list(0))).toEqual([]);
    expect(placed(list(2)).map((x) => x.items.length)).toEqual([2]);
    expect(placed(list(6)).map((x) => x.items.length)).toEqual([3, 3]);
  });

  it('الكواكب بنفس المدار متباعدة بالتساوي', () => {
    const [a, b, c] = placed(list(3))[0].items.map((x) => x.angle);
    expect([b - a, c - b]).toEqual([120, 120]);
  });

  it('الزايد عن المكان ما ينرسم', () => {
    expect(placed(list(40)).flatMap((x) => x.items.map((i) => i.item))).toEqual(list(13));
  });
});
