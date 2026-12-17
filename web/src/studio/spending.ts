// حساب صرف الفريق من أرقام أعضائه
import { tr } from './lang';
import type { Member, TokenUsage } from './types';

const NONE: TokenUsage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

// الرقم اللي ينعرض: اللي انقرا جديد واللي انكتب. المقروء من الذاكرة المؤقتة رقمه ضخم وسعره قليل، فينعرض لوحده
export const spent = (u: TokenUsage | null | undefined) => (u ? u.input + u.cacheWrite + u.output : 0);

export function teamSpend(members: Member[]) {
  const total = members.reduce((sum, { usage }) => {
    const u = usage ?? NONE;
    return { input: sum.input + u.input, output: sum.output + u.output, cacheWrite: sum.cacheWrite + u.cacheWrite, cacheRead: sum.cacheRead + u.cacheRead };
  }, NONE);
  return {
    total: spent(total),
    read: total.input + total.cacheWrite,
    written: total.output,
    cached: total.cacheRead,
    cost: members.reduce((sum, m) => sum + m.cost, 0),
    members: members.map((m) => ({ id: m.id, name: m.name, tokens: spent(m.usage) })).sort((a, b) => b.tokens - a.tokens),
  };
}

export const risePercent = (rise: number) => (rise > 0 && rise < 0.01 ? tr('أقل من 1%', 'Less than 1%') : `${Math.round(rise * 100)}%`);
export const money = (usd: number) => (usd < 0.01 ? tr('أقل من $0.01', 'Less than $0.01') : `$${usd.toFixed(2)}`);
