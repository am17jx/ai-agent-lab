import { describe, expect, it } from 'vitest';
import { initials, projectMarks, projectTones, TONES } from '../marks';

const project = (id: string, name: string, day: number) => ({ id, name, addedAt: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z` });

describe('initials', () => {
  it('أول حرف من أول كلمتين، أو أول حرفين من كلمة وحدة', () => {
    expect(initials('ai-agent-lab')).toBe('AA');
    expect(initials('shop_api')).toBe('SA');
    expect(initials('MyShop')).toBe('My');
    expect(initials('x')).toBe('X');
  });

  it('الاسم العربي ياخذ حرف واحد', () => {
    expect(initials('متجر الكتب')).toBe('م');
  });

  it('اسم ما بيه حروف ما يكسر شي', () => {
    expect(initials('...')).toBe('؟');
    expect(initials('2048')).toBe('20');
    expect(initials('🚀 launch')).toBe('🚀L');
  });
});

describe('projectTones', () => {
  it('لون المشروع ما يتغير لما ينضاف غيره، مهما كان ترتيب القائمة', () => {
    const [a, b, c] = [project('a', 'one', 1), project('b', 'two', 2), project('c', 'three', 3)];
    const before = projectTones([b, a]);
    const after = projectTones([c, a, b]);
    expect([after.get('a'), after.get('b')]).toEqual([before.get('a'), before.get('b')]);
    expect(new Set(after.values()).size).toBe(3);
  });

  it('بعد ما تخلص الألوان ترجع من أولها', () => {
    const tones = projectTones(Array.from({ length: TONES.length + 1 }, (_, i) => project(`p${i}`, 'web', i + 1)));
    expect(tones.get(`p${TONES.length}`)).toBe(TONES[0]);
  });
});

describe('projectMarks', () => {
  it('مشروعين بنفس الحروف ياخذون علامتين مختلفات، والأقدم يبقى على علامته', () => {
    const marks = projectMarks([project('b', 'risky-app', 2), project('a', 'Run-All', 1)]);
    expect(marks.get('a')).toBe('RA');
    expect(marks.get('b')).toBe('Ri');
  });

  it('الفرق بحجم الحرف بس ما يكفي', () => {
    const marks = projectMarks([project('a', 'Run-All', 1), project('b', 'rails', 2)]);
    expect(marks.get('b')).toBe('Ri');
  });

  it('مشاريع بنفس الاسم تتميز برقم، وعلى كثرتها ما يتكرر شي', () => {
    const marks = projectMarks(Array.from({ length: 12 }, (_, i) => project(`p${i}`, 'web', i + 1)));
    expect([...marks.values()].slice(0, 4)).toEqual(['We', 'Wb', 'W2', 'W3']);
    expect(new Set(marks.values()).size).toBe(12);
  });

  it('الأسماء العربية بنفس الحرف الأول', () => {
    const marks = projectMarks([project('a', 'متجر', 1), project('b', 'مطعم', 2)]);
    expect([marks.get('a'), marks.get('b')]).toEqual(['م', 'مط']);
  });
});
