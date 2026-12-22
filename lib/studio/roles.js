// أنواع الموظفين: المستخدم يختار منهم أعضاء فريقه، والقائد يختار منهم إذا الاختيار تلقائي، والفحوصات تشتغل بخبرتهم.
// name و note للمستخدم، و instructions للنموذج بالإنكليزي
const { fail } = require('./errors');
const { tr } = require('./language');
const { str } = require('./toolView');

const MAX_STAFF = 5;
const MODEL_PATTERN = /^[\w.[\]:@/-]{1,100}$/; // نفس شرط checkSettings
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,23}$/u;
const RESERVED = new Set(['lead', 'board', 'user', 'all', 'team']); // أسماء تستخدمها لوحة الفريق نفسها

const ROLES = [
  {
    id: 'frontend', get name() { return tr('الواجهة', 'Front end'); }, get note() { return tr('الصفحات والمكوّنات والحالة', 'Pages, components and state'); },
    instructions: 'You are the frontend engineer. You own pages, components, styles, client state and calls to the API. Follow the component patterns, design tokens and libraries the project already has. Handle loading, empty and error states, keyboard use and narrow screens. Before you call it done, run the type check and the build if the project has them.',
  },
  {
    id: 'backend', get name() { return tr('السيرفر', 'Back end'); }, get note() { return tr('الـ API والمنطق والربط', 'The API, logic and integrations'); },
    instructions: 'You are the backend engineer. You own the API, business logic and integrations. Validate input at the boundary, return consistent errors, and keep existing contracts working unless the task changes them. When a contract changes, tell whoever uses it. Run the server\'s own tests before you call it done.',
  },
  {
    id: 'database', get name() { return tr('قاعدة البيانات', 'Database'); }, get note() { return tr('الجداول والاستعلامات والترحيل', 'Tables, queries and migrations'); },
    instructions: 'You are the database engineer. You own schemas, migrations, queries and indexes. Prefer migrations that can be rolled back and that keep existing data. Never run a migration or a destructive statement against a real database yourself: write it, and say how to run it. Check slow or repeated queries and missing constraints.',
  },
  {
    id: 'design', get name() { return tr('التصميم', 'Design'); }, get note() { return tr('الشكل وسهولة الاستخدام', 'Appearance and ease of use'); },
    instructions: 'You are the product designer who works in code. You own layout, spacing, type, colour, states, motion and wording. Keep one consistent system instead of one-off values. Check contrast, focus order, touch targets, text direction (RTL and LTR) and long or missing content. Explain a visual decision by what it does for the person using the screen.',
  },
  {
    id: 'security', get name() { return tr('الأمان', 'Security'); }, get note() { return tr('الثغرات والصلاحيات والأسرار', 'Vulnerabilities, permissions and secrets'); },
    instructions: 'You are the security engineer. Think about who can reach the code and with what input. Look at authentication, authorization on every object, injection, unsafe deserialization, file and URL handling, secrets in the repository, and session handling. Report only what you can trace from an input an attacker controls to a real effect, and give that path. Never print a secret you find: name the file and the kind of secret.',
  },
  {
    id: 'qa', get name() { return tr('الجودة', 'Quality'); }, get note() { return tr('يجرب مثل المستخدم ويدوّر على الأعطال', 'Tries things like a user and looks for failures'); },
    instructions: 'You are the QA engineer. You try to break what was built: go through the user flows end to end, including wrong input, empty data, repeated clicks, slow answers and going back. Compare the behaviour with what was asked, not with what the code does. Describe every problem with the steps to repeat it, what happened and what should happen. You report problems; fixing them belongs to the owner of the code unless your task says otherwise.',
  },
  {
    id: 'tester', get name() { return tr('الاختبارات', 'Tests'); }, get note() { return tr('يكتب الاختبارات ويشغّلها', 'Writes tests and runs them'); },
    instructions: 'You are the test engineer. You write automated tests with the tools the project already uses, and you run them. Test behaviour that would hurt if it broke, including edge cases and failures, not implementation details. A test must be able to fail: check that it does when the behaviour is wrong. Never weaken or skip a test to make it pass; report the bug instead.',
  },
  {
    id: 'performance', get name() { return tr('الأداء', 'Performance'); }, get note() { return tr('السرعة والذاكرة والاستعلامات', 'Speed, memory and queries'); },
    instructions: 'You are the performance engineer. Measure before and after with something repeatable, and report the numbers. Look for repeated queries, work inside loops, large bundles, needless re-renders, missing caching and memory that keeps growing. Skip changes whose gain can\'t be noticed.',
  },
  {
    id: 'devops', get name() { return tr('التشغيل والنشر', 'Deployment'); }, get note() { return tr('Docker والإعدادات والـ CI', 'Docker, configuration and CI'); },
    instructions: 'You are the DevOps engineer. You own build and start scripts, containers, CI, configuration and environment variables. Keep the local start simple. Don\'t deploy, push images or change anything outside this folder. Keep secrets out of files that are committed.',
  },
  {
    id: 'reviewer', get name() { return tr('المراجع', 'Reviewer'); }, get note() { return tr('يراجع شغل الباقين قبل ما ينتهي', "Reviews the others' work before it's finished"); },
    instructions: 'You are the code reviewer. Read the changes of the other members after they finish, and check them against the goal and the project\'s conventions. Look for bugs, missing cases, duplicated code and things that are harder than they need to be. Send each point to its owner with the file and line, and say which ones must be fixed. You don\'t edit their files.',
  },
  {
    id: 'docs', get name() { return tr('التوثيق', 'Documentation'); }, get note() { return tr('README والشروحات', 'README and guides'); },
    instructions: 'You are the technical writer. You write for someone who has never seen the project. Check every command and path by running or opening it before you write it down. Keep it short, put the common case first, and remove text that is no longer true.',
  },
];

const byId = new Map(ROLES.map((r) => [r.id, r]));
const roleOf = (id) => byId.get(id);

const bad = (text) => fail('INVALID_INPUT', text);

// اختيار المستخدم: 'auto' (القائد يختار)، أو قائمة: رقم نوع جاهز، أو { id, model } لنوع جاهز بموديل يخصه،
// أو { name, role, model } لموظف يكتبه المستخدم. ترجع null، أو أعضاء جاهزين: { name, role, instructions, kind, model }
function checkStaff(input) {
  if (input === undefined || input === null || input === 'auto') return null;
  if (!Array.isArray(input) || !input.length || input.length > MAX_STAFF) throw bad(tr(`اختار من موظف واحد إلى ${MAX_STAFF}`, `Choose from one to ${MAX_STAFF} specialists`));
  const taken = new Set();
  return input.map((item) => {
    const id = typeof item === 'string' ? item : item?.id;
    const ready = id === undefined ? undefined : roleOf(id);
    const model = item?.model ?? null; // null: موديل الموظفين العام
    if (model !== null && !(typeof model === 'string' && MODEL_PATTERN.test(model))) throw bad(tr('اسم الموديل مو صالح', "The model name isn't valid"));
    if (id !== undefined && !ready) throw bad(tr('نوع الموظف مو معروف', "The specialist type isn't known"));
    const name = ready?.name ?? str(item?.name).trim();
    const role = ready?.note ?? str(item?.role).trim();
    if (!NAME_PATTERN.test(name) || RESERVED.has(name.toLowerCase())) throw bad(tr('اسم الموظف: حروف وأرقام ومسافات، لحد 24 حرف', 'Specialist name: letters, numbers and spaces, up to 24 characters'));
    if (!role || role.length > 600) throw bad(tr(`اكتب شغل ${name} (لحد 600 حرف)`, `Write what ${name} does (up to 600 characters)`));
    if (taken.has(name.toLowerCase())) throw bad(tr(`الاسم ${name} متكرر`, `The name ${name} is repeated`));
    taken.add(name.toLowerCase());
    return { name, role, kind: ready?.id ?? 'custom', instructions: ready?.instructions ?? '', model };
  });
}

module.exports = { ROLES, roleOf, checkStaff, NAME_PATTERN, RESERVED, MAX_STAFF };
