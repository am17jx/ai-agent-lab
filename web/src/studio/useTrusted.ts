// أي شي يشغّل الـ Agent يمر من هنا: إذا المشروع يحتاج قرار الثقة نسأل المستخدم أول، وبعد قراره نكمل
import { useCallback } from 'react';
import { errorCode, errorText } from './client';
import { useLayout } from './layout';
import { toast } from './parts';
import { blocked } from './trust';
import type { Project } from './types';

export function useTrusted(project: Project) {
  const { askTrust } = useLayout();
  // undefined: ما صار، والسبب انعرض أو المستخدم سد النافذة
  return useCallback(async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    if (blocked(project) && !(await askTrust())) return undefined;
    for (;;) {
      try {
        return await work();
      } catch (err) {
        if (errorCode(err) !== 'NEEDS_TRUST') {
          toast(errorText(err));
          return undefined;
        }
        // إعدادات المشروع تغيّرت من آخر مرة انفحصت
        if (!(await askTrust())) return undefined;
      }
    }
  }, [project, askTrust]);
}
