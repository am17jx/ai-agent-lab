// الرسالة اللي بعدها تنكتب، لكل محادثة: محفوظة بالمتصفح، فما تضيع إذا المستخدم فتح محادثة ثانية أو حدّث الصفحة.
// أي مكان بالواجهة يقدر يضيف إلها (مثل زر «ضيفه للرسالة» على ملف)
import { useCallback, useSyncExternalStore } from 'react';
import { readStored, writeStored } from './storage';

const texts = new Map<string, string>();
const listeners = new Set<() => void>();
const FOCUS = 'agent-lab:compose';

export function readDraft(key: string): string {
  let text = texts.get(key);
  if (text === undefined) {
    text = readStored(`draft:${key}`, '');
    texts.set(key, text);
  }
  return text;
}

export function writeDraft(key: string, text: string) {
  texts.set(key, text);
  writeStored(`draft:${key}`, text);
  for (const listener of listeners) listener();
}

// المؤشر يروح لمربع الكتابة
export const focusDraft = (key: string) => void window.dispatchEvent(new CustomEvent(FOCUS, { detail: key }));

export function addToDraft(key: string, text: string) {
  const now = readDraft(key);
  writeDraft(key, `${now}${now && !/\s$/.test(now) ? ' ' : ''}${text}`);
  focusDraft(key);
}

export function replaceDraft(key: string, text: string) {
  writeDraft(key, text);
  focusDraft(key);
}

export function onFocusRequest(key: string, listener: () => void) {
  const handle = (e: Event) => (e as CustomEvent<string>).detail === key && listener();
  window.addEventListener(FOCUS, handle);
  return () => window.removeEventListener(FOCUS, handle);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useDraft(key: string) {
  const text = useSyncExternalStore(subscribe, () => readDraft(key));
  const set = useCallback((next: string) => writeDraft(key, next), [key]);
  return [text, set] as const;
}

// مسار ملف بالرسالة: @src/app.ts. المسافات تحتاج علامات اقتباس
export const mention = (path: string) => (/\s/.test(path) ? `@"${path}" ` : `@${path} `);
