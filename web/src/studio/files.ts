// فتح ملف من أي مكان بالمشروع (جواب، أو خطوة، أو قائمة التغييرات): اللوحة الجانبية تسمع من هنا
import { createContext, useContext } from 'react';
import type { FileRef } from './paths';

export interface Files {
  pid: string;
  copy: string | null; // الشاشة المفتوحة تخص نسخة معزولة: الملفات والتغييرات والبحث كلها منها
  root: string; // مجلد المشروع (أو النسخة) كامل: المسارات الكاملة بكلام الـ Agent تصير نسبية
  open: (ref: FileRef) => void;
}

export const FilesContext = createContext<Files | null>(null);
export const useFiles = () => useContext(FilesContext);
