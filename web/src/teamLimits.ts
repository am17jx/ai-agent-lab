// حدود الفريق بالنموذج: نفس حدود السيرفر (lib/team.js و lib/teamFiles.js)، والسيرفر هو اللي يقرر بالنهاية.
// test/teamLimits.test.js يتأكد إنها متطابقة، حتى إذا تغيّرت بجهة وحدة يفشل الاختبار
export const TEAM_SIZES = [1, 2, 3, 4, 5];
export const MAX_TURNS = 10;
export const MAX_FILES = 20;
export const MAX_FILE_CHARS = 50_000;
export const MAX_TOTAL_CHARS = 150_000;
