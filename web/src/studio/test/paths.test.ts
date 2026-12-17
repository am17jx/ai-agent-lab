import { expect, test } from 'vitest';
import { baseName, crumbs, dirName, fileRef, isInProject, shortCommand, showPath } from '../paths';
import { languageOf, languageOfFence } from '../languages';

test('أسماء وأسطر: مسار نسبي، مع رقم سطر أو نطاق', () => {
  expect(fileRef('src/app.ts')).toEqual({ path: 'src/app.ts' });
  expect(fileRef('src/app.ts:42')).toEqual({ path: 'src/app.ts', line: 42 });
  expect(fileRef('src/app.ts:42:7')).toEqual({ path: 'src/app.ts', line: 42 });
  expect(fileRef('src/app.ts:42-51')).toEqual({ path: 'src/app.ts', line: 42 });
  expect(fileRef('src/app.ts#L42-L51')).toEqual({ path: 'src/app.ts', line: 42 });
  expect(fileRef('./lib/x.js')).toEqual({ path: 'lib/x.js' });
  expect(fileRef('package.json')).toEqual({ path: 'package.json' });
  expect(fileRef('.gitignore')).toEqual({ path: '.gitignore' });
  expect(fileRef('ملفات/خطة.md')).toEqual({ path: 'ملفات/خطة.md' });
});

test('المسار الكامل داخل المشروع يصير نسبي، وبراه ما ينفتح', () => {
  expect(fileRef('C:\\Work\\app\\src\\a.ts:3', 'c:\\work\\app')).toEqual({ path: 'src/a.ts', line: 3 });
  expect(fileRef('C:\\Work\\other\\a.ts', 'c:\\work\\app')).toBe(null);
  expect(fileRef('/etc/passwd.txt')).toBe(null);
  expect(fileRef('../secret.env')).toBe(null);
  expect(fileRef('~/.bashrc')).toBe(null);
});

test('كود عادي مو ملف', () => {
  for (const text of ['npm test', 'e.target', 'Math.max', 'foo()', 'https://a.com/x.js', 'src/', 'a b.ts', '', 'x', '--flag', 'const a = 1']) expect(fileRef(text)).toBe(null);
});

test('كلمات موجودة بكل كائن JS مثل constructor مو أسماء ملفات', () => {
  for (const text of ['constructor', 'this.constructor', '__proto__', 'a.__proto__']) expect(fileRef(text)).toBe(null);
  expect([languageOf('constructor'), languageOf('x.constructor'), languageOfFence('constructor')]).toEqual([undefined, undefined, 'constructor']);
});

test('داخل المشروع أو براه', () => {
  expect(['src/a.ts', '.env', 'a..b/c'].every(isInProject)).toBe(true);
  expect(['C:/x', '/x', '~/x', '../x', '..', '', '\\\\srv\\x'].some(isInProject)).toBe(false);
});

test('اسم الملف ومجلده', () => {
  expect([baseName('a/b/c.ts'), baseName('c.ts'), dirName('a/b/c.ts'), dirName('c.ts')]).toEqual(['c.ts', 'c.ts', 'a/b', '']);
});

test('لغة الملف', () => {
  expect(['a/App.tsx', 'Dockerfile', '.env.local', 'x.yml', 'README', 'x.unknown'].map(languageOf)).toEqual(['typescript', 'dockerfile', 'ini', 'yaml', undefined, undefined]);
  expect(['ts', 'JS', 'python', ''].map(languageOfFence)).toEqual(['typescript', 'javascript', 'python', undefined]);
});

test('أجزاء المسار: كل جزء وية المسار اللي يوصله', () => {
  expect(crumbs('c:\\Users\\me')).toEqual([{ name: 'C:', path: 'c:\\' }, { name: 'Users', path: 'c:\\Users' }, { name: 'me', path: 'c:\\Users\\me' }]);
  expect(crumbs('C:\\')).toEqual([{ name: 'C:', path: 'C:\\' }]);
  expect(crumbs('/home/me')).toEqual([{ name: '/', path: '/' }, { name: 'home', path: '/home' }, { name: 'me', path: '/home/me' }]);
  expect(showPath('c:\\Users')).toBe('C:\\Users');
});

test('سطر الأمر: cd لمجلد المشروع نفسه ينشال، ولغيره يبقى', () => {
  const root = 'C:\\Work\\my app';
  expect(shortCommand('cd "C:/Work/my app" && npm test', root)).toBe('npm test');
  expect(shortCommand("cd '/c/work/my app/' ; npm test", root)).toBe('npm test');
  expect(shortCommand('Set-Location "C:\\Work\\my app"; npm test', root)).toBe('npm test');
  expect(shortCommand('cd /c/Work/app && ls', 'c:\\Work\\app')).toBe('ls');
  expect(shortCommand('cd "C:/Work/my app/web" && npm test', root)).toBe('cd "C:/Work/my app/web" && npm test');
  expect(shortCommand('npm test', root)).toBe('npm test');
  expect(shortCommand('cd /c/Work/app && ls', '')).toBe('cd /c/Work/app && ls');
});
