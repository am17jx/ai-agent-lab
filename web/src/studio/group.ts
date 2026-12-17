// عناصر المحادثة ← أقسام للعرض. الخطوات المتتالية (أدوات وملاحظات بين جواب وجواب) تنجمع بقسم واحد،
// والقراءات والبحوث المتتالية بيه تصير سطر واحد، لأن المهم منها العدد مو كل وحدة لوحدها
import { editedFiles, isEdit, type EditedFile } from './edits';
import type { CompactItem, Item, NoticeItem, TeamItem, TextItem, ToolItem, TurnItem, UserItem } from './types';

export type Step =
  | { type: 'tool'; id: string; item: ToolItem }
  | { type: 'quiet'; id: string; items: ToolItem[] }
  | { type: 'note'; id: string; item: TextItem };

export type Block =
  | { type: 'steps'; id: string; steps: Step[] }
  | { type: 'user'; id: string; item: UserItem }
  | { type: 'team'; id: string; item: TeamItem }
  | { type: 'text'; id: string; item: TextItem }
  | { type: 'notice'; id: string; item: NoticeItem }
  | { type: 'compact'; id: string; item: CompactItem }
  | { type: 'turn'; id: string; item: TurnItem; files: EditedFile[] }
  | { type: 'files'; id: string; files: EditedFile[] }; // جولة من التاريخ: ما بيها سطر نهاية

export interface Grouped {
  blocks: Block[];
  children: Map<string, Item[]>; // رقم أداة الـ agent الفرعي ← شغله
  rest: EditedFile[]; // ملفات آخر جولة إذا بعدها بدون سطر نهاية: يا إما تشتغل هسه، يا إما من التاريخ
}

// سطر صغير ما يحتاج المستخدم يشوفه لوحده. الفاشلة تبقى لوحدها، حتى تبين
const isQuiet = (item: ToolItem) => (item.kind === 'read' || item.kind === 'search') && item.status !== 'error' && item.status !== 'denied';

function addStep(steps: Step[], item: ToolItem | TextItem) {
  const last = steps.at(-1);
  if (item.type !== 'tool') steps.push({ type: 'note', id: item.id, item });
  else if (!isQuiet(item)) steps.push({ type: 'tool', id: item.id, item });
  else if (last?.type === 'quiet') last.items.push(item);
  else if (last?.type === 'tool' && isQuiet(last.item)) steps[steps.length - 1] = { type: 'quiet', id: last.id, items: [last.item, item] };
  else steps.push({ type: 'tool', id: item.id, item });
}

export function groupItems(items: Item[]): Grouped {
  const tools = new Set(items.filter((i) => i.type === 'tool').map((i) => i.id));
  const children = new Map<string, Item[]>();
  const blocks: Block[] = [];
  let steps: Step[] | null = null;
  let edited: Item[] = []; // تعديلات هاي الجولة

  for (const item of items) {
    if (item.parent && tools.has(item.parent)) {
      if (!children.has(item.parent)) children.set(item.parent, []);
      children.get(item.parent)!.push(item);
      if (isEdit(item)) edited.push(item);
      continue;
    }
    if (item.type === 'tool' || item.type === 'note') {
      if (!steps) {
        steps = [];
        blocks.push({ type: 'steps', id: `steps:${item.id}`, steps });
      }
      addStep(steps, item as ToolItem | TextItem);
      if (isEdit(item)) edited.push(item);
      continue;
    }
    steps = null;
    if (item.type === 'turn') {
      blocks.push({ type: 'turn', id: item.id, item, files: editedFiles(edited) });
      edited = [];
    } else {
      // رسالة تبدي جولة جديدة (مو وحدة تنتظر أو وصلت بنص الشغل): اللي قبلها خلص
      if ((item.type === 'user' || item.type === 'team') && !item.mid && !item.queued && !(item.type === 'user' && item.failed) && edited.length) {
        blocks.push({ type: 'files', id: `files:${edited[0].id}`, files: editedFiles(edited) });
        edited = [];
      }
      blocks.push({ type: item.type, id: item.id, item } as Block);
    }
  }
  return { blocks, children, rest: editedFiles(edited) };
}

// نفس الخطوات بنفس العناصر؟ المكوّن ما يحتاج يترسم من جديد
export function sameSteps(a: Step[], b: Step[]) {
  return a.length === b.length && a.every((s, i) => {
    const t = b[i];
    if (s.type === 'quiet') return t.type === 'quiet' && s.items.length === t.items.length && s.items.every((x, j) => x === t.items[j]);
    return t.type !== 'quiet' && s.item === t.item;
  });
}

// رقم رسالة المستخدم اللي بدت بيها آخر جولة، ومتى
export function lastPrompt(items: Item[]): UserItem | TeamItem | undefined {
  return items.findLast((i): i is UserItem | TeamItem => (i.type === 'user' || i.type === 'team') && !i.queued);
}
