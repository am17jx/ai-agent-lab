// تفضيلات بسيطة محفوظة بالمتصفح (عرض اللوحة، مسودات الرسائل). إذا المتصفح مانعها، الواجهة تشتغل بدونها
import { useCallback, useState } from 'react';

const PREFIX = 'agent-lab:';

export function readStored<T>(key: string, fallback: T): T {
  try {
    const text = localStorage.getItem(PREFIX + key);
    return text === null ? fallback : (JSON.parse(text) as T);
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown) {
  try {
    if (value === undefined || value === '') localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // ممتلي أو ممنوع: التفضيل يبقى لحد ما تنسد الصفحة
  }
}

export function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readStored(key, fallback));
  const set = useCallback((next: T) => {
    setValue(next);
    writeStored(key, next);
  }, [key]);
  return [value, set] as const;
}
