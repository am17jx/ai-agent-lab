import { describe, expect, test } from 'vitest';
import { decodeUtf8 } from './fileHandles';

describe('decodeUtf8', () => {
  test('UTF-8: النص مثل ما هو، وعلامة BOM تبقى حتى الكتابة ترجعها', () => {
    const bom = String.fromCharCode(0xfeff);
    const bytes = new TextEncoder().encode(`${bom}مرحبا\n`);
    expect(decodeUtf8(bytes.buffer)).toBe(`${bom}مرحبا\n`);
  });

  test('ترميز ثاني (Windows-1256): null، مو نص بيه علامات �', () => {
    expect(decodeUtf8(new Uint8Array([0xc7, 0xe1, 0xcf, 0xe1, 0xc9]).buffer)).toBeNull();
  });
});
