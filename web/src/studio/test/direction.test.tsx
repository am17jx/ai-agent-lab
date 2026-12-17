import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dirOf, lineDirs } from '../direction';
import { Markdown } from '../Markdown';

describe('dirOf', () => {
  it('جملة عربية تبدي بكلمة إنجليزية تبقى عربية', () => {
    expect(dirOf('README صار جاهز')).toBe('rtl');
    expect(dirOf('Claude يقرا الملفات ويعدّلها')).toBe('rtl');
    expect(dirOf('README.md و package.json صاروا جاهزين')).toBe('rtl');
  });

  it('الإنجليزي من اليسار، حتى لو بيه كلمة عربية', () => {
    expect(dirOf('Fix the failing test')).toBe('ltr');
    expect(dirOf('The title "المشاريع" was changed to "مشاريعي"')).toBe('ltr');
    expect(dirOf('npm install')).toBe('ltr');
  });

  it('عربي يبدي بعربي وبيه إنجليزي هواي', () => {
    expect(dirOf('شغّل npm run build ثم npm test and check the output')).toBe('rtl');
  });

  it('بدون كلمات: اتجاه الواجهة', () => {
    expect(dirOf('')).toBe('rtl');
    expect(dirOf('12:30 — 100%')).toBe('rtl');
  });
});

describe('lineDirs', () => {
  it('كود ملصوق داخل رسالة عربية: كل سطر إله اتجاهه، والقوس لوحده يتبع اللي قبله', () => {
    expect(lineDirs('ليش هذا يفشل؟\nfunction total() {\n  return 1;\n}\n\nصلّحه')).toEqual(['rtl', 'ltr', 'ltr', 'ltr', 'ltr', 'rtl']);
  });

  it('أول سطر بدون كلمات ياخذ اتجاه الرسالة', () => {
    expect(lineDirs('{\n  name: value\n}')).toEqual(['ltr', 'ltr', 'ltr']);
  });
});

describe('اتجاه الـ Markdown', () => {
  const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);
  const dirs = (text: string) => [...html(text).matchAll(/<(p|h\d|ul|ol|li|table|td|th|blockquote)\b[^>]*?(?: dir="(\w+)")?[^>]*>/g)].map((m) => `${m[1]}:${/ dir="(\w+)"/.exec(m[0])?.[1] ?? '-'}`);

  it('القائمة والجدول العربيين من اليمين، والعناصر تتبعهم', () => {
    expect(dirs('- أول شي\n- README\n- ثاني شي')).toEqual(['ul:rtl', 'li:-', 'li:-', 'li:-']);
    expect(dirs('| المسار | شنو يسوي |\n| --- | --- |\n| `GET /` | كل شي |')[0]).toBe('table:rtl');
  });

  it('عنوان إنجليزي قصير داخل كلام عربي يبقى بمكانه', () => {
    expect(dirs('# shop-api\n\nسيرفر صغير لمتجر')).toEqual(['h3:rtl', 'p:rtl']);
  });

  it('فقرة إنجليزية كاملة داخل كلام عربي تنعرض من اليسار', () => {
    expect(dirs('الخطأ هو هذا وسببه واضح جدًا بالملف:\n\nCannot read properties of undefined')).toEqual(['p:rtl', 'p:ltr']);
  });

  it('جواب إنجليزي كله من اليسار', () => {
    expect(dirs('# Done\n\nAll tests pass now.\n\n- one\n- two')).toEqual(['h3:ltr', 'p:ltr', 'ul:ltr', 'li:-', 'li:-']);
  });

  it('الكود ما ينحسب باتجاه الكلام', () => {
    expect(dirs('`src/a-very-long-file-name.js` و `npm run build and test` تمام')).toEqual(['p:rtl']);
  });

  it('محاذاة أعمدة الجدول تبقى', () => {
    expect(html('| a | b |\n| :-: | --: |\n| 1 | 2 |')).toContain('text-align:center');
  });
});
