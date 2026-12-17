// تعديلات الـ Agent على الملفات، مجموعة ملف ملف، حتى تنعرض ككود بنهاية كل مهمة
import type { ChangedFile, EditView, Item, ToolItem } from './types';

export interface EditedFile {
  file: ChangedFile;
  inside: boolean; // داخل المشروع، فينفتح باللوحة
  edits: { id: string; view: EditView }[];
}

export const isEdit = (item: Item): item is ToolItem => item.type === 'tool' && item.kind === 'edit' && item.status === 'done';

export function editedFiles(items: Item[]): EditedFile[] {
  const files = new Map<string, EditedFile>();
  for (const item of items) {
    if (!isEdit(item)) continue;
    const view = (item.view ?? {}) as EditView;
    const path = view.path || view.fullPath || item.name;
    const entry = files.get(path) ?? { file: { path, status: view.change === 'create' ? 'added' : 'modified', added: 0, removed: 0 }, inside: Boolean(view.path), edits: [] };
    entry.file.added! += view.added ?? 0;
    entry.file.removed! += view.removed ?? 0;
    entry.edits.push({ id: item.id, view });
    files.set(path, entry);
  }
  return [...files.values()];
}

// نفس الملفات بنفس التعديلات؟ الكرت ما يحتاج يترسم من جديد وية كل حرف يوصل
export const sameEdits = (a: EditedFile[], b: EditedFile[]) =>
  a.length === b.length && a.every((f, i) => f.file.path === b[i].file.path && f.edits.length === b[i].edits.length && f.edits.every((e, j) => e.view === b[i].edits[j].view));
