// المخططات: الأنواع اللي نطلبها بالتقارير تنرسم فعلًا، والنص العربي ترتيبه صحيح
import mermaid from 'mermaid';
import { expect, test } from 'vitest';
import { orderText } from '../diagramText';

test('سطر عربي بيه إنكليزي ينلف باتجاهه، والإنكليزي والوسوم ما يتغيرون', () => {
  expect(orderText('<text x="1">رمي Error</text>')).toBe('<text x="1">\u2067رمي Error\u2069</text>');
  expect(orderText('<text>POST /orders مع جسم JSON</text>')).toBe('<text>\u2067POST /orders مع جسم JSON\u2069</text>');
  expect(orderText('<text>total(items)</text>')).toBe('<text>total(items)</text>');
  expect(orderText('<g><text data-a="س"> </text></g>')).toBe('<g><text data-a="س"> </text></g>');
});

test.each([
  ['flowchart', 'flowchart LR\n  A["تطبيق الويب<br/>[React]"] -->|"يقرا"| B[("قاعدة البيانات")]\n  subgraph api["السيرفر"]\n    B\n  end'],
  ['sequence', 'sequenceDiagram\n  participant S as السيرفر\n  S->>S: يقرا JSON\n  alt فشل\n    S-->>S: خطأ 400\n  end'],
  ['er', 'erDiagram\n  USER ||--o{ ORDER : "يطلب"\n  USER {\n    int id PK\n  }'],
  ['class', 'classDiagram\n  class Cart {\n    +add(item)\n  }\n  Cart --> Item : "يحوي"'],
  ['state', 'stateDiagram-v2\n  [*] --> idle\n  idle --> run : بدا'],
])('%s ينرسم', async (_type, code) => {
  const { svg, width } = await mermaid.render('x', code);
  expect(svg).toMatch(/^<svg/);
  expect(width).toBeGreaterThan(0);
  expect(svg).not.toMatch(/<script|foreignObject| on\w+=/i);
});
