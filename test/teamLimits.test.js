// حدود الفريق مكتوبة بجهتين: السيرفر يقرر، والنموذج بالواجهة يفحص قبل الإرسال (web/src/teamLimits.ts).
// إذا تغيّرت بجهة وحدة، النموذج يرفض ملف صحيح أو يقبل ملف السيرفر يرفضه، فهذا الاختبار يفشل.
// Node يقرا ملف TypeScript مباشرة (بدون أنواع)
const { test } = require('node:test');
const assert = require('node:assert/strict');

const web = require('../web/src/teamLimits.ts');
const { TEAM_MIN_SIZE, TEAM_MAX_SIZE, TEAM_MAX_TURNS } = require('../lib/team');
const { MAX_FILES, MAX_FILE_CHARS, MAX_TOTAL_CHARS } = require('../lib/teamFiles');

test('حدود الفريق بالواجهة نفس السيرفر', () => {
  const sizes = Array.from({ length: TEAM_MAX_SIZE - TEAM_MIN_SIZE + 1 }, (_, i) => TEAM_MIN_SIZE + i);
  assert.deepEqual(
    { ...web },
    { TEAM_SIZES: sizes, MAX_TURNS: TEAM_MAX_TURNS, MAX_FILES, MAX_FILE_CHARS, MAX_TOTAL_CHARS },
  );
});
