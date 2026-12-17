// التقارير الجاهزة: أنواع معروفة بهندسة البرمجيات، كل واحد ببنيته المتعارف عليها.
// sections تنعرض للمستخدم قبل ما يطلب التقرير. ask تعليمات الموظف اللي يكتبه. role من roles.js.
// shell: يحتاج أوامر قراءة (فحص المكتبات، أو تشغيل الاختبارات)، وكل أمر ينتظر موافقة. الباقي بدون أوامر أبدًا.
// issues: المشاكل المفتوحة بالمشروع تنعطى إله، حتى ما يناقضها
const { tr } = require('./language');
const GROUPS = [
  { id: 'security', get name() { return tr('الأمان', 'Security'); } },
  { id: 'architecture', get name() { return tr('الهيكلية', 'Architecture'); } },
  { id: 'diagrams', get name() { return tr('المخططات', 'Diagrams'); } },
  { id: 'quality', get name() { return tr('الجودة', 'Quality'); } },
  { id: 'docs', get name() { return tr('الوثائق', 'Documents'); } },
];

const TYPES = [
  // ---- الأمان ----
  {
    id: 'security-review', group: 'security', get name() { return tr('تقرير الأمان', 'Security report'); }, standard: 'OWASP', role: 'security', issues: true,
    get note() { return tr('الثغرات حسب خطورتها، ومكانها بالكود، وشلون تنحل', 'Vulnerabilities by severity, where they are in the code, and how to fix them'); },
    get sections() { return [tr('الخلاصة ومستوى الخطر', 'Summary and risk level'), tr('شنو انفحص وشنو لا', "What was examined and what wasn't"), tr('الثغرات: الخطورة، والدليل، والحل', 'Vulnerabilities: severity, evidence and fix'), tr('اللي مسوّى صح', 'What is done right'), tr('خطة التصليح بالأولوية', 'Fix plan by priority')]; },
    ask: `A security assessment report. Trace untrusted input to where it has an effect, and check authentication, per-object authorization, secrets, sessions, cookies, CORS, uploads and cryptography.
Sections: executive summary with the overall risk and a table counting findings by severity; scope and method; findings, each with severity, OWASP Top 10 category, location, evidence in the code, how it could be abused in one or two sentences, and the fix; controls that are already done well; a prioritised remediation plan. Report only what you confirmed in the code. Describe the weakness, don't write working exploits.`,
  },
  {
    id: 'threat-model', group: 'security', get name() { return tr('نموذج التهديدات', 'Threat model'); }, standard: 'STRIDE', role: 'security', issues: true,
    get note() { return tr('منو ممكن يهاجم، ومنين، وشنو يحميك', 'Who could attack, from where, and what protects you'); },
    get sections() { return [tr('الأصول اللي تستاهل الحماية', 'Assets worth protecting'), tr('مخطط تدفق البيانات وحدود الثقة', 'Data flow diagram and trust boundaries'), tr('التهديدات الستة لكل جزء', 'The six threats for every part'), tr('الحمايات الموجودة والناقصة', 'Existing and missing protections'), tr('شنو تسوي أول', 'What to do first')]; },
    ask: `A threat model using STRIDE. Sections: what the system does and which assets are worth protecting; a data flow diagram (Mermaid flowchart) with external actors, processes, data stores and trust boundaries drawn as subgraphs; entry points; a table of threats per element with the STRIDE category, the scenario, the existing mitigation with its location in the code, and the remaining risk (high, medium, low); the missing mitigations in priority order; assumptions you had to make.`,
  },
  {
    id: 'dependencies', group: 'security', get name() { return tr('المكتبات والتراخيص', 'Packages and licenses'); }, standard: 'SBOM', role: 'devops', shell: true,
    get note() { return tr('شنو يستخدم المشروع، وبيا ترخيص، ومنو بيه ثغرات', 'What the project uses, under which license, and which have vulnerabilities'); },
    get sections() { return [tr('جرد المكتبات والنسخ', 'Inventory of packages and versions'), tr('التراخيص وشنو تلزمك', 'Licenses and what they require of you'), tr('ثغرات معروفة', 'Known vulnerabilities'), tr('مكتبات قديمة أو ما تنستخدم', 'Outdated or unused packages'), tr('توصيات', 'Recommendations')]; },
    ask: `A dependency report in the spirit of a software bill of materials. Read the manifests and lock files. Run the package manager's own audit command if there is one; it only reads. Never install or upgrade anything. Sections: an inventory table of direct dependencies with the resolved version, what the project uses it for, and its licence (read it from the installed package; write "unknown" when you can't); licences that bring obligations, and what they are; known vulnerabilities from the audit output only, never from memory, and whether the affected code is used; dependencies that are unused, duplicated or abandoned; recommendations. Say how many transitive packages there are, don't list them.`,
  },
  // ---- الهيكلية ----
  {
    id: 'architecture', group: 'architecture', get name() { return tr('وثيقة الهيكلية', 'Architecture document'); }, standard: 'arc42', role: 'docs',
    get note() { return tr('شلون مبني النظام وليش، للي يستلم المشروع', 'How the system is built and why, for whoever takes over the project'); },
    get sections() { return [tr('الهدف والحدود', 'Goal and constraints'), tr('النظام وشنو حواليه', 'The system and what surrounds it'), tr('المكونات ومسؤولياتها', 'Components and their responsibilities'), tr('شلون تشتغل أهم العمليات', 'How the main operations work'), tr('النشر والتشغيل', 'Deployment and operation'), tr('القرارات والمخاطر', 'Decisions and risks')]; },
    ask: `An architecture document that follows arc42, with only the sections that have content: goals and constraints visible in the code; context and scope with a diagram; solution strategy; building block view with a diagram and a table of components, their responsibility and their folder; runtime view of the two or three most important flows as sequence diagrams; deployment view; cross-cutting concepts (errors, configuration, security, data, logging); the notable design decisions with the reason you can see; risks and technical debt; a short glossary.`,
  },
  {
    id: 'c4', group: 'architecture', get name() { return tr('مخططات C4', 'C4 diagrams'); }, standard: 'C4 Model', role: 'docs',
    get note() { return tr('نفس النظام بثلاث مستويات: من برا، ومن جوا، وبالتفصيل', 'The same system at three levels: from outside, from inside, and in detail'); },
    get sections() { return [tr('المستوى 1: النظام والمستخدمين', 'Level 1: the system and its users'), tr('المستوى 2: التطبيقات والمخازن', 'Level 2: applications and stores'), tr('المستوى 3: مكونات أهم تطبيق', 'Level 3: components of the main application'), tr('جدول يشرح كل عنصر', 'A table that explains every element')]; },
    ask: `The C4 model of this system: level 1 system context, level 2 containers, level 3 components of the most important container. Draw each level as a Mermaid flowchart, with the system boundary as a subgraph, not with Mermaid's C4 syntax. Every box has a name, its kind with the technology in square brackets, and a few words of what it does, on separate lines. Every arrow says what is exchanged and how. Below each diagram put a table that explains its elements and where they are in the code.`,
  },
  {
    id: 'decisions', group: 'architecture', get name() { return tr('القرارات المعمارية', 'Architecture decisions'); }, standard: 'ADR', role: 'docs',
    get note() { return tr('القرارات الكبيرة المبينة بالكود، وشنو ترتب عليها', 'The big decisions visible in the code, and their consequences'); },
    get sections() { return [tr('فهرس القرارات', 'Index of decisions'), tr('لكل قرار: السياق', 'For each decision: the context'), tr('القرار نفسه ودليله بالكود', 'The decision itself and its evidence in the code'), tr('النتائج والبدائل', 'Consequences and alternatives')]; },
    ask: `Architecture decision records for the decisions that shaped this project and that you can see in the code, its configuration, its documents or its comments: usually five to ten. Start with an index table. Each record has a number and title, status, context, the decision with its evidence in the code, the consequences (good and bad), and realistic alternatives. The reason behind a decision is often not written anywhere: when you infer it, say clearly that it is an inference the team should confirm.`,
  },
  // ---- المخططات ----
  {
    id: 'erd', group: 'diagrams', get name() { return tr('مخطط قاعدة البيانات', 'Database diagram'); }, standard: 'ERD', role: 'database',
    get note() { return tr('الجداول وحقولها وشلون مربوطة', 'The tables, their fields and how they connect'); },
    get sections() { return [tr('المخطط كامل', 'The full diagram'), tr('شرح كل جدول', 'An explanation of every table'), tr('العلاقات والقيود', 'Relations and constraints'), tr('الفهارس', 'Indexes'), tr('ملاحظات على التصميم', 'Notes on the design')]; },
    ask: `A data model document. Find the data structures in migrations, schema files, ORM models, or, when there is no database, in the files and objects the program stores. Sections: an entity relationship diagram (Mermaid erDiagram) with keys and the important attributes, split by area if there are more than about 12 entities; a table per entity with its fields, types and meaning; relations and constraints, including those enforced only in code; indexes; observations such as missing constraints. If the project stores no data, say so in a short report instead of inventing entities.`,
  },
  {
    id: 'sequence', group: 'diagrams', get name() { return tr('مخططات التسلسل', 'Sequence diagrams'); }, standard: 'UML Sequence', role: 'docs',
    get note() { return tr('أهم العمليات خطوة بخطوة: منو يكلم منو', 'The main operations step by step: who talks to whom'); },
    get sections() { return [tr('قائمة العمليات المهمة', 'List of the important operations'), tr('مخطط لكل عملية', 'A diagram for each operation'), tr('شنو يصير إذا فشلت خطوة', 'What happens if a step fails')]; },
    ask: `Sequence diagrams of the three to six flows that matter most in this project (for example sign-in, the main request, a background job). For each flow: one sentence of what starts it, a Mermaid sequenceDiagram with the real participants of the code, including the failure path with alt where it matters, and short notes with the location of each step. Follow the real calls in the code, don't draw how such a flow usually looks.`,
  },
  {
    id: 'modules', group: 'diagrams', get name() { return tr('مخطط الوحدات والأصناف', 'Module and class diagram'); }, standard: 'UML Class', role: 'docs',
    get note() { return tr('أجزاء الكود ومنو يعتمد على منو', 'The parts of the code and what depends on what'); },
    get sections() { return [tr('مخطط اعتماد الوحدات', 'Module dependency diagram'), tr('الأصناف والأنواع الرئيسية', 'Main classes and types'), tr('دورات أو ارتباط زايد', 'Cycles or excessive coupling')]; },
    ask: `A structure report with diagrams: a module dependency diagram (Mermaid flowchart, grouped by folder) based on the real imports; a class diagram (Mermaid classDiagram) of the main classes, interfaces or types with only their important members; a table of modules with their responsibility and who uses them; circular dependencies and modules that too much depends on. Group small files, a diagram with every file is unreadable.`,
  },
  // ---- الجودة ----
  {
    id: 'quality', group: 'quality', get name() { return tr('تقرير جودة الكود', 'Code quality report'); }, standard: 'ISO/IEC 25010', role: 'reviewer', issues: true,
    get note() { return tr('تقييم لكل جانب بالدليل: صيانة، وموثوقية، وأداء، وغيرها', 'A rating for every aspect with evidence: maintainability, reliability, performance and more'); },
    get sections() { return [tr('الخلاصة والتقييم العام', 'Summary and overall rating'), tr('تقييم كل خاصية بدليلها', 'A rating for every characteristic with its evidence'), tr('نقاط القوة', 'Strengths'), tr('نقاط الضعف', 'Weaknesses'), tr('التحسينات بالأولوية', 'Improvements by priority')]; },
    ask: `A quality assessment structured by the product quality characteristics of ISO/IEC 25010 that can be judged from code: functional suitability, performance efficiency, compatibility, interaction capability (usability), reliability, security, maintainability, flexibility (portability). Sections: summary; a table with a rating per characteristic (good, acceptable, weak, not assessed) and one line of evidence; details with locations for each; strengths; weaknesses; improvements in priority order with a rough size (small, medium, large). This is a reviewer's judgement, say so. Don't invent metrics you didn't measure.`,
  },
  {
    id: 'tech-debt', group: 'quality', get name() { return tr('الديون التقنية', 'Technical debt'); }, standard: 'Tech Debt', role: 'reviewer', issues: true,
    get note() { return tr('شنو يبطّئ الشغل الجاي، وشنو يستاهل ينحل أول', 'What slows down the next work, and what deserves fixing first'); },
    get sections() { return [tr('الخلاصة', 'Summary'), tr('سجل الديون: المكان، والأثر، والحجم', 'Debt register: location, impact and size'), tr('شنو ينحل أول وليش', 'What to fix first and why'), tr('شنو نخليه هسه', 'What to leave for now')]; },
    ask: `A technical debt register. Look for duplicated logic, modules doing too much, dead code, outdated patterns next to newer ones, missing tests around risky code, TODO and FIXME comments, and hard-coded configuration. Sections: summary; a register table with the item, location, what it costs today, the effort to fix (small, medium, large) and priority; the top five explained with a concrete first step; what is fine to leave for now and why.`,
  },
  {
    id: 'testing', group: 'quality', get name() { return tr('تقرير الاختبارات', 'Test report'); }, standard: 'Test Report', role: 'tester', shell: true,
    get note() { return tr('شنو مغطى، وشنو فشل، وشنو ناقص', 'What is covered, what failed and what is missing'); },
    get sections() { return [tr('نتيجة تشغيل الاختبارات', 'Results of the test run'), tr('شنو مغطى حسب الميزة', 'What is covered, by feature'), tr('الفجوات المهمة', 'Important gaps'), tr('حالات اختبار مقترحة', 'Suggested test cases')]; },
    ask: `A test report. Find out how the project is tested and run its existing tests once, with the project's own command. Sections: summary; result of the run with the command and the real numbers, or why it could not run; what is covered, as a table by feature with the kind of test; the important gaps and their risk; a table of proposed test cases with id, precondition, steps and expected result. Give a coverage percentage only if a tool printed it.`,
  },
  // ---- الوثائق ----
  {
    id: 'srs', group: 'docs', get name() { return tr('مواصفات المتطلبات', 'Requirements specification'); }, standard: 'SRS · ISO/IEC/IEEE 29148', role: 'docs',
    get note() { return tr('شنو يسوي النظام ولمنو، بمتطلبات مرقمة', 'What the system does and for whom, as numbered requirements'); },
    get sections() { return [tr('الغرض والنطاق', 'Purpose and scope'), tr('المستخدمين وحالات الاستخدام', 'Users and use cases'), tr('المتطلبات الوظيفية المرقمة', 'Numbered functional requirements'), tr('المتطلبات غير الوظيفية', 'Non-functional requirements'), tr('الواجهات والقيود', 'Interfaces and constraints'), tr('أسئلة تحتاج جواب', 'Questions that need an answer')]; },
    ask: `A software requirements specification, in the structure commonly used with ISO/IEC/IEEE 29148, recovered from what the code does today. Sections: purpose and scope; user classes; a use case diagram as a Mermaid flowchart; functional requirements, numbered FR-1 and so on, each one testable, with the place that implements it; non-functional requirements (NFR-1 and so on) only where the code or configuration shows them; external interfaces; data requirements; constraints and assumptions; open questions for the product owner. Make clear that it describes the current behaviour, not what was once asked for.`,
  },
  {
    id: 'api', group: 'docs', get name() { return tr('مرجع الـ API', 'API reference'); }, standard: 'API Reference', role: 'backend',
    get note() { return tr('كل مسار: شنو ياخذ، وشنو يرجع، وأخطاءه', 'Every route: what it takes, what it returns, and its errors'); },
    get sections() { return [tr('نظرة عامة والمصادقة', 'Overview and authentication'), tr('جدول المسارات', 'Table of routes'), tr('تفاصيل كل مسار ومثال', 'Details and an example for every route'), tr('الأخطاء', 'Errors')]; },
    ask: `An API reference for the interface this project offers (HTTP, GraphQL, RPC, command line or library functions, whichever it has). Sections: overview with the base address and authentication; a table of all endpoints; for each one its method and path, parameters and body with types and validation, the response, errors, and one example request and response with made-up values; the shared error format; limits. Take everything from the route handlers and their validation, not from existing documentation, and note where the two disagree.`,
  },
  {
    id: 'operations', group: 'docs', get name() { return tr('دليل النشر والتشغيل', 'Deployment and operations guide'); }, standard: 'Runbook', role: 'devops',
    get note() { return tr('شلون ينصب ويشتغل، وشنو تسوي إذا وقف', 'How to install and run it, and what to do if it stops'); },
    get sections() { return [tr('المتطلبات والإعدادات', 'Requirements and settings'), tr('خطوات النشر', 'Deployment steps'), tr('المراقبة والنسخ الاحتياطي', 'Monitoring and backups'), tr('أعطال متوقعة وحلها', 'Expected failures and their fixes'), tr('الرجوع لنسخة سابقة', 'Going back to an earlier version')]; },
    ask: `An operations runbook for someone who has never seen the project. Sections: a deployment diagram; prerequisites; a table of every configuration value and environment variable with its meaning, default and whether it is required (never its real value); install, start and stop, step by step with the real commands from the project; health checks and logs; backup and restore of the data it stores; a troubleshooting table with symptom, likely cause and fix, based on the errors the code raises; rolling back; what is missing for running it in production.`,
  },
];

const typeOf = (id) => TYPES.find((t) => t.id === id);

module.exports = { GROUPS, TYPES, typeOf };
