// مدارات المشاريع حول النواة، من الداخل للخارج: البعد عن النص (نسبة من العرض)، وكم كوكب يسع المدار، وقد تاخذ الدورة
export const RINGS = [
  { radius: 25, room: 3, seconds: 150 },
  { radius: 36, room: 4, seconds: 230 },
  { radius: 46.5, room: 6, seconds: 320 },
];

// كل مدار يوزع كواكبه بالتساوي. اللي ما يوسعه المكان يبقى ببطاقته بس
export function placed<T>(list: T[]): { ring: (typeof RINGS)[number]; items: { item: T; angle: number }[] }[] {
  let at = 0;
  return RINGS.map((ring, r) => {
    const own = list.slice(at, at + ring.room);
    at += ring.room;
    return { ring, items: own.map((item, i) => ({ item, angle: (360 / own.length) * i + 200 + r * 47 })) };
  }).filter((x) => x.items.length > 0);
}
