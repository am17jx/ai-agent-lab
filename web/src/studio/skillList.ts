// قائمة المهارات: أسماء المصادر، والاسم المعروض، والبحث
import { tr } from './lang';
import type { Skill, SkillSource } from './types';

export const SOURCES: Record<SkillSource, { name: string; note: string }> = {
  project: { name: tr('المشروع', 'Project'), note: tr('محفوظة بملفات المشروع، وتروح وياه.', "Saved with the project's files, and travels with them.") },
  user: { name: tr('مهاراتي', 'My skills'), note: tr('على هذا الجهاز، وتشتغل بكل مشاريعك.', 'On this computer, and work in all your projects.') },
  claude: { name: 'claude.ai', note: tr('جاية من حسابك بـ claude.ai.', 'From your claude.ai account.') },
  plugin: { name: tr('الإضافات', 'Plugins'), note: tr('جاية وية إضافات Claude المنصبة، وتنطفي وية إضافتها مو وحدها.', 'Installed with Claude plugins. They turn off with their plugin, not on their own.') },
};

// مهارات إضافتين ممكن نفس الاسم، فاسم الإضافة يبقى وياه
export const skillName = (skill: Pick<Skill, 'name' | 'plugin'>) => (skill.plugin ? `${skill.plugin}:${skill.name}` : skill.name);

// كل كلمات البحث لازم تكون موجودة. اللي اسمها يطابق أول
export function findSkills<T extends Pick<Skill, 'name' | 'plugin' | 'description'>>(skills: T[], query: string): T[] {
  const words = query.toLowerCase().replace(/^\//, '').split(/\s+/).filter(Boolean);
  if (!words.length) return skills;
  const has = (text: string) => words.every((w) => text.includes(w));
  const named = (s: T) => has(skillName(s).toLowerCase());
  return skills
    .filter((s) => has(`${skillName(s)} ${s.description}`.toLowerCase()))
    .sort((a, b) => Number(named(b)) - Number(named(a)));
}
