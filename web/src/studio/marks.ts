// علامة كل مشروع بالشريط: حرفين من اسمه، وما يتشابهون مشروعين
import { tr } from './lang';
import type { Project } from './types';

const ARABIC = /\p{Script=Arabic}/u;

// كل العلامات الممكنة لاسم، الأحسن أول: ai-agent-lab ← AA، وبعدها Ai، Aa، Ag...، وبالأخير رقم
// الحروف العربية تتصل ببعضها، فحرف واحد أوضح من اثنين
function options(name: string): string[] {
  const words = name.split(/[\s\-_.]+/).filter(Boolean).map((w) => [...w]);
  const letters = words.flat();
  const first = (letters[0] ?? tr('؟', '?')).toUpperCase();
  const second = ARABIC.test(first) ? '' : words.length > 1 ? words[1][0].toUpperCase() : (letters[1] ?? '').toLowerCase();
  return [
    first + second,
    ...letters.slice(1).map((letter) => first + letter.toLowerCase()),
    ...Array.from({ length: 98 }, (_, i) => `${first}${i + 2}`),
  ];
}

export const initials = (name: string) => options(name)[0];

// ألوان الكواكب. غامقة كفاية للحروف البيضاء، وما بيها وردي (ينتظر قرارك) ولا أحمر (خطأ)
export const TONES = ['#117a96', '#6656c4', '#1f7f60', '#9c5f28', '#3565be', '#8c4688', '#657327', '#4f6a7f'];

// الأقدم أول هنا هم، فلون المشروع ثابت لما ينضاف غيره
export function projectTones(projects: Pick<Project, 'id' | 'addedAt'>[]): Map<string, string> {
  return new Map([...projects].sort((a, b) => a.addedAt.localeCompare(b.addedAt)).map(({ id }, i) => [id, TONES[i % TONES.length]]));
}

// الأقدم بالقائمة ياخذ علامته أول، فعلامة المشروع ما تتغير لما ينضاف غيره
export function projectMarks(projects: Pick<Project, 'id' | 'name' | 'addedAt'>[]): Map<string, string> {
  const marks = new Map<string, string>();
  const used = new Set<string>();
  for (const { id, name } of [...projects].sort((a, b) => a.addedAt.localeCompare(b.addedAt))) {
    const all = options(name);
    const mark = all.find((m) => !used.has(m.toLowerCase())) ?? all[0];
    used.add(mark.toLowerCase());
    marks.set(id, mark);
  }
  return marks;
}
