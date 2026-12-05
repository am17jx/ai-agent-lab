import { useCallback, useEffect, useState } from 'react';
import { getJson } from './api';

const INTERVAL_MS = 3000;

// لبيانات ما تتغير وقت التشغيل (مثل الـ workflows): تنجلب مرة وحدة، ويعيد المحاولة بس إذا فشل الجلب
export const loadedOnce = () => true;

// يجلب url الآن ثم كل 3 ثواني. إذا stopWhen(data) رجعت true يوقف (مثل تنفيذ انتهى).
// الطلب التالي يبدأ بعد ما يخلص اللي قبله، فما تتراكم الطلبات إذا السيرفر بطيء.
// stopWhen لازم تكون دالة ثابتة (معرّفة برا الـ component)، وإلا يعيد الجلب مع كل render
export function usePolling<T>(url: string, stopWhen?: (data: T) => boolean) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      try {
        const result = await getJson<T>(url);
        if (cancelled) return;
        setData(result);
        setError(null);
        if (stopWhen?.(result)) return;
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err)); // البيانات القديمة تبقى معروضة
      }
      timer = setTimeout(load, INTERVAL_MS);
    }

    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [url, stopWhen, reloadKey]);

  // يجلب فورًا بدل ما ينتظر الدورة الجاية (مثلًا بعد إرسال شكوى)
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return { data, error, reload };
}
