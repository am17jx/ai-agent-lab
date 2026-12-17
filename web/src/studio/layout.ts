// ترتيب شاشة المشروع: القائمة الجانبية ولوحة الملفات، واللي تحتاجه الشاشات اللي بداخلها منه
import { createContext, useContext } from 'react';

export interface Layout {
  sidebar: boolean;
  toggleSidebar: () => void;
  panel: boolean;
  togglePanel: () => void;
  showChanges: () => void;
  changes: number | null; // عدد الملفات المتغيّرة. null: ما نعرف (مو بـ git)
  askTrust: () => Promise<boolean>; // يفتح نافذة الثقة. true: المستخدم قرر والـ Agent يكدر يشتغل
}

export const LayoutContext = createContext<Layout | null>(null);
export const useLayout = () => useContext(LayoutContext)!;
