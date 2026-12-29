/* ==========================================================================
   Agent Lab — Upgraded Interactive Landing Page Logic
   - Ambient starfield canvas, scroll progress, active nav spy, card spotlight
   - Interactive Hero mini-composer & live approval flow with Nawa reactions
   - Responsive Team Orbit Simulator with live Spending Cap pause/continue
   - Offline Voice Dictation waveform simulator
   - Isolated Diff & Permission Modes sandbox, 15 Reports Explorer, Quickstart
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_LANG_KEY = 'agent-lab-landing-lang';
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lang = localStorage.getItem(STORAGE_LANG_KEY) === 'en' ? 'en' : 'ar';

  /* ------------------------------------------------------------------------
     1. Translations Dictionary
     ------------------------------------------------------------------------ */
  const I18N = {
    ar: {
      pageTitle: 'Agent Lab — مساحة عمل محلية لمشاريعك مع Claude و Codex',
      pageDesc: 'مساحة عمل محلية على جهازك للاشتغال على مشاريعك مع Claude و OpenAI Codex: Agent واحد أو فريق كامل بنسخ Git معزولة، مراجعة قبل الدمج، فحوصات، 15 تقريراً بمخططات Mermaid، إدخال صوتي وسقف صرف.',
      brandSub: 'فريقك على مشاريعك',
      navShowcase: 'الواجهة',
      navTeams: 'مدار الفريق',
      navReview: 'المراجعة والنسخ',
      navReports: 'التقارير والمزايا',
      navStart: 'التشغيل',
      langSwitch: 'EN',

      heroEyebrow: 'LOCAL-FIRST · CLAUDE CODE + OPENAI CODEX',
      heroTitle: 'فريق Agents كامل على مشاريعك، وملفاتك تبقى بأمان',
      heroLead: 'افتح مجلد مشروعك على جهازك واكتب ما تريده — يعمل عليه Agent واحد أو فريق حتى 5 متخصصين من Claude و Codex داخل نسخة Git معزولة، وتراجع أنت كل سطر قبل أن يلمس ملفاتك.',
      heroCtaStart: 'شغّله على جهازك',
      heroCtaDemo: 'جرّب محاكي الفريق',
      heroCtaRepo: 'الكود على GitHub',
      factLocal: 'محلي على جهازك بدون مفتاح API إضافي',
      factTeam: 'من Agent واحد إلى فريق متخصصين متعاون',
      factReports: 'تقارير معمارية وأمنية بمخططات Mermaid',

      nawaInteractiveLabel: 'جرّب «نواة» والموافقة المباشرة',
      stateIdle: 'جاهزة',
      stateThinking: 'تشتغل',
      stateWaiting: 'تنتظر موافقتك',
      stateDone: 'خلّصت',
      stateError: 'خطأ',
      chipCoupons: '+ أضف كوبونات خصم',
      chipTests: 'شغّل وأصلح الاختبارات',
      chipSecurity: '/فحص الأمان',
      heroInputPlaceholder: 'جرّب تكتب مهمة لـ نواة واضغط Enter...',
      approvalTitle: 'طلب موافقة قبل التنفيذ',
      approveBtn: 'موافقة وتنفيذ',
      rejectBtn: 'رفض',

      showcaseLabel: '01 / الواجهة الحقيقية',
      showcaseTitle: 'كل أقسام مشروعك في مساحة واحدة، بالعربية والإنكليزية',
      showcaseDesc: 'تصفّح لقطات حقيقية من Agent Lab — بدّل اللغة من الأعلى وستتغيّر الواجهة واللقطات معها تلقائياً، واضغط على أي لقطة لتكبيرها.',
      shotOverview: 'نظرة عامة',
      shotTeam: 'مدار الفريق',
      shotReview: 'المراجعة والدمج',
      shotIssues: 'المشاكل والتحقق',
      shotNotes: 'الملاحظات والمهام',
      shotReport: 'التقارير والمخططات',
      zoomLabel: 'تكبير',

      teamsLabel: '02 / محاكي مدار الفريق التفاعلي',
      teamsTitle: 'شكّل فريقك من Claude و Codex وشاهدهم يعملون معاً',
      teamsDesc: 'القائد يدرس المشروع ويوزّع المهام على ما يصل إلى 5 متخصصين يعملون بالتوازي ويتراسلون مباشرة. جرّب ضبط سقف الصرف أدناه وشاهد الفريق يتوقف بانتظارك عند الوصول إليه.',
      orbitLeadTitle: 'القائد',
      capSliderLabel: 'سقف الصرف التفاعلي:',
      capContinueBtn: 'استمر (+30K)',
      spendTokens: 'التوكنز المستهلكة',
      spendCached: 'قراءات من الكاش',
      spendCap: 'نسبة السقف',
      goalSelectTitle: '1. اختر هدفاً للفريق',
      goalCoupons: 'أضف كوبونات خصم مع اختبارات',
      goalSecurity: 'افحص الثغرات الأمنية وأصلحها',
      goalApi: 'أعد هيكلة الـ API ووثّقه',
      specSelectTitle: '2. اختر المتخصصين ومحرك كل عضو (اضغط Claude / Codex للتبديل)',
      runSimBtn: 'شغّل المحاكاة',
      runningSimBtn: 'الفريق يعمل...',
      pausedSimBtn: 'متوقف عند السقف',
      resetSimBtn: 'إعادة ضبط',

      reviewLabel: '03 / نسخة معزولة + تحكّم كامل',
      reviewTitle: 'جرّب المراجعة قبل الدمج وأوضاع الصلاحيات الخمسة',
      reviewDesc: 'كل مهمة جديدة تبدأ افتراضياً في نسخة Git معزولة. اضغط على أي رقم سطر أدناه لتضيف ملاحظة وتعيدها للـ Agent، أو اختر الملفات وادمجها بأمان مع إمكانية التراجع عن آخر دمج.',
      modesHeading: 'أوضاع العمل الخمسة',
      modesSub: 'اختر مستوى الحرية المناسب لكل مهمة من أسفل مربع الكتابة.',
      matReads: 'قراءة الملفات',
      matEdits: 'تعديل الكود',
      matCmds: 'تشغيل الأوامر',
      isolatedBadge: 'نسخة معزولة',
      saveNoteBtn: 'حفظ',
      cancelNoteBtn: 'إلغاء',
      diffHint: 'اضغط على أي رقم سطر لكتابة ملاحظة للـ Agent',
      diffPlaceholder: 'اكتب ملاحظتك على السطر...',
      sendNotesBtn: 'أرسل الملاحظات للـ Agent',
      mergeSelectedBtn: 'ادمج الملفات المختارة',
      undoMergeBtn: 'تراجع عن الدمج',

      reportsLabel: '04 / تقارير هندسية من الكود نفسه',
      reportsTitle: '15 تقريراً قياسياً بمخططات Mermaid، وأنواعك الخاصة',
      reportsDesc: 'اختر فئة التقرير: جلسة منفصلة للقراءة فقط تدرس كود مشروعك وتكتب لك وثيقة منظمة بالعربية أو الإنكليزية قابلة للحفظ PDF أو Markdown دون تعديل أي ملف.',
      readOnlyBadge: 'قراءة فقط · Read-only',
      reportExportNote: 'تُحفظ بصيغة PDF أو Markdown أو داخل docs/reports بموافقتك',

      p1Title: 'Claude و OpenAI Codex جنباً إلى جنب',
      p1Desc: 'يستخدم تسجيل دخول Claude Code و Codex CLI الموجودين على جهازك بلا مفاتيح API إضافية. شغّل مهمة بـ Codex، أو أضف متخصص Codex داخل فريق يقوده Claude أو العكس.',
      p2Title: 'فحوصات شاملة وتحقق تلقائي قبل إغلاق المشاكل',
      p2Desc: 'فحوصات للأمان والأخطاء والتصميم والأداء والاختبارات والمكتبات، مع التقاط أخطاء التشغيل والمتصفح. وعندما يقول الـ Agent أنه أصلح المشكلة، يعيد البرنامج الفحص قبل إغلاقها.',
      p3Title: 'تكلّم بدل الكتابة، بالعربية والإنكليزية محلياً',
      p3Desc: 'يعمل نموذج Whisper large-v3-turbo محلياً على جهازك بدعم WebGPU. صوتك لا يغادر حاسوبك أبداً — تتحدث، يظهر النص في المربع، وتراجعه قبل الإرسال.',
      voiceDemoBtn: 'جرّب الإملاء الصوتي',
      voiceListeningBtn: 'يستمع محلياً...',
      voiceIdleHint: 'اضغط لتجربة محاكاة تحويل الصوت إلى نص محلياً...',
      p4Title: 'سقف صرف وحماية محلية على 127.0.0.1',
      p4Desc: 'ضع حداً للتوكنز أو نسبة من سقف الـ 5 ساعات يتوقف عنده العمل وينتظر موافقتك. السيرفر يستمع على جهازك فقط، ويحذرك قبل فتح أي مجلد فيه hooks أو MCP تلقائية.',

      startLabel: '05 / ابدأ خلال دقيقتين',
      startTitle: 'شغّل Agent Lab على جهازك الآن',
      startDesc: 'لا يوجد تسجيل حساب ولا اشتراك جديد. كل ما تحتاجه هو أدواتك المحلية ونسخة من المستودع.',
      reqNode: 'Node.js إصدار 22.12 أو أحدث',
      reqClaude: 'Claude Code مسجّل الدخول عبر claude ثم /login',
      reqGit: 'Git للنسخ المعزولة وصفحة المراجعة والدمج',
      reqCodex: 'اختياري: Codex CLI مسجّل الدخول بـ codex login',
      instDirect: 'مباشر (Node.js)',
      instDocker: 'Docker Compose',
      instWin: 'Windows',
      copyBtn: 'نسخ الأوامر',
      copiedBtn: 'تم النسخ ✓',
      instNoteDirect: 'يفتح البرنامج تلقائياً على http://localhost:3000 ويبدأ باللغة العربية مع زر EN في أسفل الشريط الجانبي للتبديل للإنكليزية.',
      instNoteDocker: 'يعزل الـ Agents داخل كونتينر يرى فقط مجلد المشاريع الذي تحدده في .env (يعمل بـ Claude داخل الكونتينر).',
      instNoteWin: 'على Windows 11 يكفي الضغط مرتين على agent-lab.cmd — يثبت الحزم ويبني الواجهة في أول تشغيل ثم يفتح المتصفح تلقائياً.',

      footerTag: 'الكود متاح · للاستخدام غير التجاري',
      footRepo: 'المستودع',
      footArDocs: 'الدليل بالعربية',
      footEnDocs: 'English Docs',
      footIssues: 'المشاكل والاقتراحات',
      footerDisclaimer: 'مشروع مستقل، الكود متاح للاستخدام غير التجاري فقط ولا يجوز بيعه. ليس من Anthropic ولا من OpenAI ولا تابعاً لهما. Claude و Claude Code منتجان لـ Anthropic، و Codex منتج لـ OpenAI.',
      closeBtn: 'إغلاق',
    },
    en: {
      pageTitle: 'Agent Lab — Local Workspace for Your Projects with Claude & Codex',
      pageDesc: 'A local workspace on your machine for building with Claude and OpenAI Codex: single agent or a 5-specialist team in isolated git copies, line-by-line diff review, code checks, 15 Mermaid reports, offline voice, and spending caps.',
      brandSub: 'Your team, on your projects',
      navShowcase: 'Interface',
      navTeams: 'Team Orbit',
      navReview: 'Review & Copies',
      navReports: 'Reports & Features',
      navStart: 'Get Started',
      langSwitch: 'ع',

      heroEyebrow: 'LOCAL-FIRST · CLAUDE CODE + OPENAI CODEX',
      heroTitle: 'A full AI agent team on your codebase — safely isolated',
      heroLead: 'Open any local folder and describe what you want. One agent or a 5-specialist Claude + Codex team works in an isolated git copy, and you review every diff before it touches your files.',
      heroCtaStart: 'Run Locally',
      heroCtaDemo: 'Try Team Simulator',
      heroCtaRepo: 'View on GitHub',
      factLocal: 'Runs on your machine using your existing login',
      factTeam: 'From one agent to a 5-specialist coordinated team',
      factReports: 'Architecture & security reports with Mermaid diagrams',

      nawaInteractiveLabel: 'Try live "Nawa" & approval flow',
      stateIdle: 'Ready',
      stateThinking: 'Working',
      stateWaiting: 'Needs approval',
      stateDone: 'Finished',
      stateError: 'Error',
      chipCoupons: '+ Add discount coupons',
      chipTests: 'Run & fix failing tests',
      chipSecurity: '/security-check',
      heroInputPlaceholder: 'Type a sample task for Nawa and press Enter...',
      approvalTitle: 'Approval required before running',
      approveBtn: 'Approve & run',
      rejectBtn: 'Reject',

      showcaseLabel: '01 / REAL INTERFACE',
      showcaseTitle: 'Every section of your project, natively in Arabic & English',
      showcaseDesc: 'Explore real Agent Lab screens — toggle the language button above and the entire page and screenshots flip with it. Click any screen to inspect full-size.',
      shotOverview: 'Overview',
      shotTeam: 'Team Orbit',
      shotReview: 'Review & Merge',
      shotIssues: 'Issues & Verify',
      shotNotes: 'Notes & Tasks',
      shotReport: 'Reports & Diagrams',
      zoomLabel: 'Expand',

      teamsLabel: '02 / INTERACTIVE TEAM ORBIT',
      teamsTitle: 'Assemble a Claude + Codex team and watch them collaborate',
      teamsDesc: 'The Lead studies your codebase and delegates to up to 5 specialists working in parallel and messaging each other. Drag the spending cap slider below to watch the team pause cleanly at your limit.',
      orbitLeadTitle: 'Lead',
      capSliderLabel: 'Interactive spending cap:',
      capContinueBtn: 'Continue (+30K)',
      spendTokens: 'Tokens used',
      spendCached: 'Cached re-reads',
      spendCap: 'Cap usage',
      goalSelectTitle: '1. Choose a sample goal',
      goalCoupons: 'Add discount coupons with tests',
      goalSecurity: 'Audit & fix security issues',
      goalApi: 'Refactor & document the API',
      specSelectTitle: '2. Pick specialists & toggle each engine (Claude / Codex)',
      runSimBtn: 'Run Simulation',
      runningSimBtn: 'Team working...',
      pausedSimBtn: 'Paused at cap',
      resetSimBtn: 'Reset',

      reviewLabel: '03 / ISOLATED COPIES + FULL CONTROL',
      reviewTitle: 'Test diff review before merging & all 5 permission modes',
      reviewDesc: 'Every task starts in an isolated git copy by default. Click any line number below to leave a review note for the agent, or pick specific files to merge safely with one-click undo.',
      modesHeading: 'Five Permission Modes',
      modesSub: 'Pick the autonomy level right below the message box for each task.',
      matReads: 'Reading files',
      matEdits: 'Editing code',
      matCmds: 'Shell commands',
      isolatedBadge: 'Isolated copy',
      saveNoteBtn: 'Save',
      cancelNoteBtn: 'Cancel',
      diffHint: 'Click any line number to attach an inline review note',
      diffPlaceholder: 'Write a review note for this line...',
      sendNotesBtn: 'Send notes back to agent',
      mergeSelectedBtn: 'Merge selected files',
      undoMergeBtn: 'Undo merge',

      reportsLabel: '04 / WRITTEN FROM YOUR CODE',
      reportsTitle: '15 standard engineering reports with Mermaid diagrams — plus yours',
      reportsDesc: 'Pick a report group: a dedicated read-only session studies your repository and writes structured Arabic or English documentation exportable to PDF or Markdown without touching your code.',
      readOnlyBadge: 'Read-only session',
      reportExportNote: 'Print or save as PDF, download Markdown, or save to docs/reports on click',

      p1Title: 'Claude and OpenAI Codex side by side',
      p1Desc: 'Uses your existing Claude Code and Codex CLI logins with zero extra API keys. Run a solo Codex task, or put a Codex specialist inside a Claude-led team — or the reverse.',
      p2Title: '7 code checks & auto-verification before closing issues',
      p2Desc: 'Security, bugs, design, performance, tests, dependencies, and maintainability checks plus live runtime & browser error capture. Agent Lab re-verifies fixes before closing an issue.',
      p3Title: 'Offline speech-to-text in Arabic & English',
      p3Desc: 'Whisper large-v3-turbo runs locally on your machine via WebGPU. Your voice never leaves your computer — dictate, review the transcription, and send when ready.',
      voiceDemoBtn: 'Try Voice Demo',
      voiceListeningBtn: 'Listening locally...',
      voiceIdleHint: 'Click to preview offline Whisper transcription...',
      p4Title: 'Spending caps & localhost-only safety',
      p4Desc: 'Set a token cap or a percentage of your 5-hour window that pauses work until you approve continuing. Binds strictly to 127.0.0.1 and warns before opening repos with auto-run hooks or MCP servers.',

      startLabel: '05 / READY IN TWO MINUTES',
      startTitle: 'Launch Agent Lab on your machine',
      startDesc: 'No hosted account and no extra API key required. Bring your local tools and clone the repo.',
      reqNode: 'Node.js 22.12 or newer',
      reqClaude: 'Claude Code logged in via claude then /login',
      reqGit: 'Git for isolated copies and the review page',
      reqCodex: 'Optional: Codex CLI logged in via codex login',
      instDirect: 'Direct (Node.js)',
      instDocker: 'Docker Compose',
      instWin: 'Windows',
      copyBtn: 'Copy commands',
      copiedBtn: 'Copied ✓',
      instNoteDirect: 'Opens automatically at http://localhost:3000. Starts in Arabic — press EN at the bottom of the side rail to switch to English.',
      instNoteDocker: 'Keeps agents inside a container that only sees the projects folder set in .env (runs Claude inside Docker).',
      instNoteWin: 'On Windows 11 you can simply double-click agent-lab.cmd — first run installs packages, builds the UI, and opens your browser.',

      footerTag: 'Source available · Noncommercial use',
      footRepo: 'Repository',
      footArDocs: 'Arabic Guide',
      footEnDocs: 'English Docs',
      footIssues: 'Issues & Feedback',
      footerDisclaimer: 'An independent project, free for noncommercial use only and not for sale. Not made by or affiliated with Anthropic or OpenAI. Claude and Claude Code are products of Anthropic; Codex is a product of OpenAI.',
      closeBtn: 'Close',
    },
  };

  const t = (key) => (I18N[lang] && I18N[lang][key]) || I18N.ar[key] || key;

  /* ------------------------------------------------------------------------
     2. Ambient Starfield Canvas + Scroll Progress + Active Nav + Spotlight
     ------------------------------------------------------------------------ */
  const starCanvas = document.getElementById('starfield-canvas');
  if (starCanvas && !prefersReducedMotion) {
    const ctx = starCanvas.getContext('2d');
    let stars = [];
    let rafId = 0;

    const resizeStars = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      starCanvas.width = Math.floor(w * dpr);
      starCanvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(72, Math.max(28, Math.floor((w * h) / 22000)));
      stars = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.25 + 0.4,
        base: Math.random() * 0.45 + 0.18,
        speed: Math.random() * 0.0014 + 0.0005,
        phase: Math.random() * Math.PI * 2,
        tint: i % 9 === 0 ? '255, 163, 200' : i % 3 === 0 ? '149, 223, 247' : '233, 240, 245',
      }));
    };

    const drawStars = (now) => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (const s of stars) {
        const alpha = s.base + Math.sin(now * s.speed + s.phase) * 0.22;
        ctx.fillStyle = `rgba(${s.tint}, ${Math.max(0.06, alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      rafId = requestAnimationFrame(drawStars);
    };

    resizeStars();
    rafId = requestAnimationFrame(drawStars);
    window.addEventListener('resize', resizeStars, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) cancelAnimationFrame(rafId);
      else rafId = requestAnimationFrame(drawStars);
    });
  }

  // Scroll progress bar & active navbar link spy
  const scrollBar = document.getElementById('scroll-progress');
  const navTargets = ['showcase', 'teams', 'review', 'reports', 'quickstart'];
  const navLinksAll = document.querySelectorAll('[data-nav-target]');

  const onScroll = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const pct = max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0;
    if (scrollBar) scrollBar.style.width = `${pct}%`;

    let current = '';
    const offset = window.scrollY + 150;
    for (const id of navTargets) {
      const el = document.getElementById(id);
      if (el && el.offsetTop <= offset) current = id;
    }
    navLinksAll.forEach((a) => a.classList.toggle('is-current', a.dataset.navTarget === current));
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Interactive cursor spotlight on .surface cards (desktop pointer devices)
  if (!prefersReducedMotion && window.matchMedia('(pointer: fine)').matches) {
    document.querySelectorAll('.surface').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      });
    });
  }

  // Subtle counter animation on Hero facts
  if (!prefersReducedMotion) {
    document.querySelectorAll('[data-count-to]').forEach((el) => {
      const target = Number(el.dataset.countTo);
      const suffix = el.dataset.countSuffix || '';
      const start = performance.now();
      const duration = 900;
      const tick = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = `${Math.round(target * eased)}${suffix}`;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  /* ------------------------------------------------------------------------
     3. Hero Nawa Core 5-State Controller + Live Mini-Composer & Approval
     ------------------------------------------------------------------------ */
  const NAWA_STATES = {
    idle: {
      dur: 4.2,
      chip: { ar: 'نواة جاهزة', en: 'Nawa ready' },
      caption: {
        ar: 'تنتظر مهمتك القادمة — اكتب طلبك بالأسفل أو اختر مهمة سريعة لتجربة دورة الموافقة.',
        en: 'Standing by for your next task — type a prompt below or click a quick chip to test the live approval flow.',
      },
    },
    thinking: {
      dur: 1.35,
      chip: { ar: 'نواة تشتغل', en: 'Nawa working' },
      caption: {
        ar: 'تقوم بقراءة الملفات وتعديلها في نسخة Git معزولة دون لمس مشروعك الأصلي.',
        en: 'Reading your codebase and editing files inside an isolated git copy without touching your working tree.',
      },
    },
    waiting: {
      dur: 7.5,
      chip: { ar: 'تنتظر موافقتك', en: 'Waiting for approval' },
      caption: {
        ar: 'توقفت عند أمر أو تعديل مهم — الحلقة الوردية تنبّهك لاتخاذ القرار بالموافقة أو الرفض.',
        en: 'Paused before a sensitive edit or shell command — the rose pulse signals it is waiting for your decision.',
      },
    },
    done: {
      dur: 3.0,
      chip: { ar: 'نواة خلّصت ✓', en: 'Task finished ✓' },
      caption: {
        ar: 'أنهت المهمة وشغّلت الاختبارات في النسخة المعزولة — التغييرات جاهزة الآن في صفحة المراجعة.',
        en: 'Completed the task and ran tests inside the isolated copy — diffs are ready on your Review page.',
      },
    },
    error: {
      dur: 0,
      chip: { ar: 'توقف بسبب خطأ', en: 'Stopped on error' },
      caption: {
        ar: 'رُصد خطأ أثناء التنفيذ وتم تسجيله في صفحة المشاكل لتفحصه أو تطلب إصلاحه فوراً.',
        en: 'Caught an error during execution and logged it into Issues so you can inspect or hand it straight to a fix agent.',
      },
    },
  };

  let currentBotState = 'thinking';
  let heroFlowTimer = null;
  const heroBot = document.getElementById('hero-nawa-bot');
  const nawaChip = document.getElementById('nawa-status-chip');
  const nawaCaption = document.getElementById('nawa-caption');
  const stateBtns = document.querySelectorAll('.state-btn[data-bot-state]');
  const heroPromptInput = document.getElementById('hero-prompt-input');
  const heroPromptSend = document.getElementById('hero-prompt-send');
  const heroApprovalBox = document.getElementById('hero-approval-box');
  const heroApprovalCmd = document.getElementById('hero-approval-cmd');

  function setHeroBotState(state, customCaption = null) {
    currentBotState = state;
    const info = NAWA_STATES[state] || NAWA_STATES.idle;
    heroBot.setAttribute('class', `agent-bot agent-bot--${state}`);
    nawaChip.dataset.state = state;
    nawaChip.textContent = info.chip[lang];
    nawaCaption.textContent = customCaption || info.caption[lang];

    stateBtns.forEach((btn) => {
      const active = btn.dataset.botState === state;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const anims = heroBot.querySelectorAll('.nawa-orbit-anim');
    anims.forEach((anim, idx) => {
      if (info.dur > 0) {
        anim.setAttribute('dur', `${info.dur}s`);
        anim.setAttribute('begin', `${(-info.dur * idx) / 3}s`);
      } else {
        anim.setAttribute('dur', '99999s');
      }
    });
  }

  stateBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      clearTimeout(heroFlowTimer);
      heroApprovalBox.classList.remove('is-open');
      setHeroBotState(btn.dataset.botState);
    });
  });

  const QUICK_PROMPTS = {
    coupons: {
      ar: 'أضف كوبونات خصم SAVE10 و FREESHIP مع اختبارات',
      en: 'Add SAVE10 & FREESHIP discount coupons with tests',
      cmd: '$ edit src/coupons.js && npm test -- test/coupons.test.js',
    },
    tests: {
      ar: 'شغّل الاختبارات وأصلح أي فشل في النسخة المعزولة',
      en: 'Run tests and fix any failing cases in isolated copy',
      cmd: '$ npm test -- --reporter=spec',
    },
    security: {
      ar: '/فحص الأمان على نقاط POST /orders',
      en: '/security-check on POST /orders endpoints',
      cmd: '$ read-only audit: OWASP + input validation scan',
    },
  };

  function runHeroPromptDemo(text, cmdPreview) {
    clearTimeout(heroFlowTimer);
    heroApprovalBox.classList.remove('is-open');
    setHeroBotState(
      'thinking',
      lang === 'ar'
        ? `تدرس الطلب: «${text}» وتجهّز الخطوات في نسخة معزولة...`
        : `Analyzing "${text}" and preparing steps in an isolated copy...`
    );
    heroFlowTimer = setTimeout(() => {
      heroApprovalCmd.textContent = cmdPreview || `$ apply edits for "${text.slice(0, 34)}" && npm test`;
      heroApprovalBox.classList.add('is-open');
      setHeroBotState(
        'waiting',
        lang === 'ar'
          ? 'نواة جهّزت الأمر وتنتظر موافقتك قبل التشغيل — جرّب «موافقة وتنفيذ»!'
          : 'Nawa prepared the step and paused for your approval — try "Approve & run"!'
      );
    }, 900);
  }

  document.querySelectorAll('[data-quick-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = QUICK_PROMPTS[btn.dataset.quickPrompt];
      if (!p) return;
      heroPromptInput.value = p[lang];
      runHeroPromptDemo(p[lang], p.cmd);
    });
  });

  const submitHeroInput = () => {
    const val = heroPromptInput.value.trim();
    if (!val) {
      const p = QUICK_PROMPTS.coupons;
      heroPromptInput.value = p[lang];
      runHeroPromptDemo(p[lang], p.cmd);
      return;
    }
    runHeroPromptDemo(val);
  };

  heroPromptSend.addEventListener('click', submitHeroInput);
  heroPromptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitHeroInput();
  });

  document.getElementById('hero-approve-btn').addEventListener('click', () => {
    heroApprovalBox.classList.remove('is-open');
    setHeroBotState(
      'thinking',
      lang === 'ar' ? 'جاري التنفيذ وتشغيل الاختبارات داخل النسخة المعزولة...' : 'Executing approved command inside the isolated copy...'
    );
    heroFlowTimer = setTimeout(() => {
      setHeroBotState(
        'done',
        lang === 'ar'
          ? 'تم التنفيذ بنجاح! 9/9 اختبارات ناجحة والتغييرات جاهزة في صفحة المراجعة.'
          : 'Done! 9/9 tests passed and the diff is waiting on your Review page.'
      );
    }, 750);
  });

  document.getElementById('hero-reject-btn').addEventListener('click', () => {
    heroApprovalBox.classList.remove('is-open');
    setHeroBotState(
      'idle',
      lang === 'ar'
        ? 'تم رفض الخطوة بأمان — لم يتغيّر أي ملف في مشروعك.'
        : 'Step rejected safely — zero files were changed in your project.'
    );
  });

  // Gentle interactive parallax on hero astrolabe
  const heroStage = document.getElementById('hero-nawa-stage');
  const heroAstrolabe = document.getElementById('hero-astrolabe-wrap');
  if (heroStage && heroAstrolabe && !prefersReducedMotion && window.matchMedia('(pointer: fine)').matches) {
    heroStage.addEventListener('pointermove', (e) => {
      const rect = heroStage.getBoundingClientRect();
      const dx = (e.clientX - rect.left) / rect.width - 0.5;
      const dy = (e.clientY - rect.top) / rect.height - 0.5;
      heroAstrolabe.style.transform = `translate3d(${dx * 10}px, ${dy * 8}px, 0) rotate(${dx * 3.5}deg)`;
    });
    heroStage.addEventListener('pointerleave', () => {
      heroAstrolabe.style.transform = 'translate3d(0, 0, 0) rotate(0deg)';
    });
  }

  /* ------------------------------------------------------------------------
     4. Real App Showcase + Lightbox
     ------------------------------------------------------------------------ */
  const SHOTS = {
    overview: {
      img: { ar: 'images/ar-overview.png', en: 'images/en-overview.png' },
      url: 'http://localhost:3000/shop-api/overview',
      title: { ar: 'نظرة عامة حيّة على مشروعك', en: 'Live overview of your project' },
      text: {
        ar: 'المشاكل المفتوحة، آخر فحص أمني، صرف التوكنز خلال 7 أيام، مهام جاهزة، ومربع كتابة يدعم الأوامر بـ / وذكر الملفات بـ @ والصوت والصور.',
        en: 'Open issues, latest security check, 7-day token spend, ready-made prompts, and a composer supporting / commands, @ files, pasted images, and voice.',
      },
      meta: 'Overview · Live Project Hub',
    },
    team: {
      img: { ar: 'images/ar-team.png', en: 'images/en-team.png' },
      url: 'http://localhost:3000/shop-api/team/coupons',
      title: { ar: 'فريق متخصصين يعمل بالتوازي ويتراسل مباشرة', en: 'Coordinated team of specialists working in parallel' },
      text: {
        ar: 'القائد يوزّع العمل بين متخصصين في نفس النسخة المعزولة — تشاهد المدار والرسائل المتبادلة بين الأعضاء ويمكنك مخاطبة أي عضو أو إيقافه.',
        en: 'The lead splits a goal across specialists in the same isolated copy — follow the orbit, inspect direct messages between members, and steer any member live.',
      },
      meta: 'Teams · Up to 5 Specialists',
    },
    review: {
      img: { ar: 'images/en-review.png', en: 'images/en-review.png' },
      url: 'http://localhost:3000/shop-api/review',
      title: { ar: 'مراجعة النسخ المعزولة، ملاحظات على الأسطر، ودمج انتقائي', en: 'Review isolated copies, leave line notes, and selectively merge' },
      text: {
        ar: 'تظهر كل نسخة معزولة وما تغيّر فيها. اكتب ملاحظاتك على أي سطر وأعدها للـ Agent، شغّل الاختبارات داخل النسخة، ثم ادمج الملفات التي تختارها فقط.',
        en: 'Every isolated copy lists its changed files. Leave notes on specific lines and send them back to the agent, run tests inside the copy, and merge only the files you approve.',
      },
      meta: 'Review · Isolated Git Copies',
    },
    issues: {
      img: { ar: 'images/en-issues.png', en: 'images/en-issues.png' },
      url: 'http://localhost:3000/shop-api/issues',
      title: { ar: 'المشاكل المكتشفة من الفحوصات والتشغيل في قائمة واحدة', en: 'Check findings & runtime errors unified in one inbox' },
      text: {
        ar: 'ما تجده فحوصات الأمان والأخطاء، وأخطاء التشغيل الفعلي أو المتصفح، تجتمع هنا. اختر أي مشكلة واضغط إصلاح، ولن تُغلق إلا بعد إعادة التحقق.',
        en: 'Findings from security/bug checks and errors captured while running your app land here. Select issues to fix and Agent Lab re-verifies before closing them.',
      },
      meta: 'Issues · Auto-Verification',
    },
    notes: {
      img: { ar: 'images/ar-notes.png', en: 'images/en-notes.png' },
      url: 'http://localhost:3000/shop-api/notes',
      title: { ar: 'ملاحظاتك ومهامك محفوظة مع كل مشروع', en: 'Your notes and tasks, kept with each project' },
      text: {
        ar: 'اكتب ما تريد إضافته أو إنجازه لاحقاً، وأشّر على المهمة عندما تنتهي. زر «نفّذها» يفتح محادثة جديدة بنص المهمة، تراجعه ثم ترسله للـ Agent.',
        en: 'Write down what you want to add or do later, and tick tasks off when they are done. “Do it” opens a new chat with the task’s text, ready for you to review and send to the agent.',
      },
      meta: 'Notes & Tasks · Per Project',
    },
    report: {
      img: { ar: 'images/ar-report.png', en: 'images/en-report.png' },
      url: 'http://localhost:3000/shop-api/reports/threat-model',
      title: { ar: 'تقارير هندسية مكتوبة من الكود مع مخططات Mermaid', en: 'Code-grounded engineering reports with Mermaid diagrams' },
      text: {
        ar: 'نموذج تهديدات STRIDE، وثيقة هيكلية arc42، مخططات C4 و ERD ومرجع API وغيرها — كلها مرسومة داخل التطبيق وقابلة للحفظ PDF أو Markdown.',
        en: 'STRIDE threat models, arc42 architecture docs, C4 & ERD diagrams, API references, and more — rendered inside the app and exportable to PDF or Markdown.',
      },
      meta: 'Reports · 15 Built-in + Custom',
    },
  };

  let activeShot = 'overview';
  const showcaseTabs = document.querySelectorAll('.showcase-tabs .tab-btn');
  const showcaseImg = document.getElementById('showcase-img');
  const showcaseUrl = document.getElementById('showcase-url');
  const showcaseTitle = document.getElementById('showcase-title');
  const showcaseText = document.getElementById('showcase-text');
  const showcaseMeta = document.getElementById('showcase-meta');

  function renderShowcase(key, animate = true) {
    activeShot = key;
    const item = SHOTS[key];
    showcaseTabs.forEach((b) => {
      const isAct = b.dataset.shot === key;
      b.classList.toggle('is-active', isAct);
      b.setAttribute('aria-selected', String(isAct));
    });

    const src = item.img[lang];
    const apply = () => {
      showcaseImg.src = src;
      showcaseImg.alt = item.title[lang];
      showcaseUrl.textContent = item.url;
      showcaseTitle.textContent = item.title[lang];
      showcaseText.textContent = item.text[lang];
      showcaseMeta.textContent = item.meta;
      showcaseImg.classList.remove('is-switching');
    };

    if (animate && showcaseImg.getAttribute('src') !== src) {
      showcaseImg.classList.add('is-switching');
      setTimeout(apply, 140);
    } else {
      apply();
    }
  }

  showcaseTabs.forEach((btn) => btn.addEventListener('click', () => renderShowcase(btn.dataset.shot, true)));

  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const openLightbox = () => {
    const item = SHOTS[activeShot];
    lightboxImg.src = item.img[lang];
    lightboxImg.alt = item.title[lang];
    lightboxCaption.textContent = item.title[lang];
    lightbox.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  };
  const closeLightbox = () => {
    lightbox.classList.remove('is-open');
    document.body.style.overflow = '';
  };
  document.getElementById('showcase-viewport').addEventListener('click', openLightbox);
  document.getElementById('showcase-zoom-btn').addEventListener('click', openLightbox);
  document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLightbox(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && lightbox.classList.contains('is-open')) closeLightbox(); });

  /* ------------------------------------------------------------------------
     5. Responsive Team Orbit Simulator + Interactive Spending Cap Pause
     ------------------------------------------------------------------------ */
  let leadEngine = 'claude';
  let activeGoal = 'coupons';
  let simRunning = false;
  let simPaused = false;
  let simStepIdx = 0;
  let simTokens = 0;
  let simCached = 0;
  let simCapLimit = 50000;
  let simTimer = null;

  const SPECIALISTS = [
    { id: 'backend', name: { ar: 'مطور الخادم', en: 'backend-dev' }, enabled: true, engine: 'claude', status: { ar: 'جاهز', en: 'Ready' } },
    { id: 'tests', name: { ar: 'اختبارات', en: 'qa-tests' }, enabled: true, engine: 'codex', status: { ar: 'جاهز', en: 'Ready' } },
    { id: 'security', name: { ar: 'أمان', en: 'security' }, enabled: true, engine: 'claude', status: { ar: 'جاهز', en: 'Ready' } },
    { id: 'frontend', name: { ar: 'واجهة', en: 'frontend' }, enabled: false, engine: 'codex', status: { ar: 'جاهز', en: 'Ready' } },
    { id: 'docs', name: { ar: 'توثيق', en: 'docs-arch' }, enabled: false, engine: 'claude', status: { ar: 'جاهز', en: 'Ready' } },
  ];

  const GOAL_SCRIPTS = {
    coupons: {
      ar: [
        { from: 'lead', to: 'first', text: 'فتحت نسخة معزولة جديدة. قسّمت مهمة الكوبونات: دالة الخصم في src/coupons.js والاختبارات في test/coupons.test.js.' },
        { from: 'first', to: 'second', text: 'أؤكد العقد: applyCoupon(amount, code) يدعم SAVE10 و FREESHIP ويرمي InvalidCouponError للأكواد غير الصالحة.' },
        { from: 'second', to: 'first', text: 'ممتاز، كتبت 6 حالات اختبار تشمل التقريب والقيم الفارغة و constructor.' },
        { from: 'third', to: 'lead', text: 'راجعت التحقق من المدخلات — لا توجد ثغرة prototype pollution أو تجاوز خصم سالب.' },
        { from: 'lead', to: 'all', text: 'اكتمل العمل واجتازت الاختبارات 9/9 داخل النسخة المعزولة. جاهز للمراجعة والدمج.' },
      ],
      en: [
        { from: 'lead', to: 'first', text: 'Created isolated git copy. Splitting coupons work: src/coupons.js logic + test/coupons.test.js coverage.' },
        { from: 'first', to: 'second', text: 'Confirming contract: applyCoupon(amount, code) supports SAVE10, FREESHIP, and throws InvalidCouponError on bad input.' },
        { from: 'second', to: 'first', text: 'Got it — added 6 unit tests covering rounding edge cases, empty strings, and prototype keys.' },
        { from: 'third', to: 'lead', text: 'Input validation audit passed — no prototype pollution or negative subtotal bypass.' },
        { from: 'lead', to: 'all', text: 'All tasks completed and 9/9 tests passed inside the isolated copy. Ready for review.' },
      ],
    },
    security: {
      ar: [
        { from: 'lead', to: 'first', text: 'بدأت فحصاً أمنياً شاملاً للمشروع. رُصدت مشكلتان: تحقق ناقص في POST /orders وتهيئة CORS.' },
        { from: 'first', to: 'second', text: 'أضفت التحقق الصارم من JSON schema وحدّدت حجم الطلب في src/server.js.' },
        { from: 'second', to: 'lead', text: 'شغّلت اختبارات الأمان وحالات الحمولة الخبيثة — جميعها محجوبة بـ 400.' },
        { from: 'third', to: 'lead', text: 'حدّثت تقرير نموذج التهديدات STRIDE بالمخرجات الجديدة.' },
        { from: 'lead', to: 'all', text: 'تم إصلاح الثغرتين وإعادة التحقق منهما تلقائياً. التعديلات جاهزة للمراجعة.' },
      ],
      en: [
        { from: 'lead', to: 'first', text: 'Security sweep complete. Found 2 high-priority issues: missing payload validation on POST /orders and loose CORS.' },
        { from: 'first', to: 'second', text: 'Added strict schema validation and request size limits in src/server.js.' },
        { from: 'second', to: 'lead', text: 'Ran regression & malformed-payload tests — all malicious inputs cleanly return 400.' },
        { from: 'third', to: 'lead', text: 'Updated the STRIDE threat model notes with the mitigated entry points.' },
        { from: 'lead', to: 'all', text: 'Both security issues fixed and auto-verified. Isolated copy is ready for merge.' },
      ],
    },
    api: {
      ar: [
        { from: 'lead', to: 'first', text: 'نعيد تنظيم مسارات src/routes/ إلى وحدات مستقلة مع توثيق مرجع API كامل.' },
        { from: 'first', to: 'second', text: 'فصلت routes/orders.js و routes/pricing.js وحافظت على نفس الاستجابات بدون كسر.' },
        { from: 'second', to: 'first', text: 'تأكّدت من التوافق العكسي عبر 14 اختبار تكامل — كلها ناجحة.' },
        { from: 'third', to: 'lead', text: 'أنشأت مرجع API مع مخطط تسلسل Mermaid في docs/api.md.' },
        { from: 'lead', to: 'all', text: 'إعادة الهيكلة والتوثيق اكتملت بنجاح داخل النسخة المعزولة.' },
      ],
      en: [
        { from: 'lead', to: 'first', text: 'Refactoring src/routes/ into modular handlers and generating a fresh API reference.' },
        { from: 'first', to: 'second', text: 'Split routes/orders.js and routes/pricing.js while keeping exact response shapes intact.' },
        { from: 'second', to: 'first', text: 'Verified backwards compatibility across 14 integration tests — all green.' },
        { from: 'third', to: 'lead', text: 'Generated the API reference and Mermaid sequence flow in docs/api.md.' },
        { from: 'lead', to: 'all', text: 'Refactor and documentation finished in the isolated copy. Ready to inspect.' },
      ],
    },
  };

  const leadEngineBtn = document.getElementById('lead-engine-btn');
  const orbitLeadBot = document.getElementById('orbit-lead-bot');
  const orbitSatellitesEl = document.getElementById('orbit-satellites');
  const orbitLinksGroup = document.getElementById('orbit-links-group');
  const orbitCanvasBox = document.getElementById('orbit-canvas-box');
  const specListEl = document.getElementById('specialist-list');
  const teamFeedEl = document.getElementById('team-feed');
  const runSimBtn = document.getElementById('run-team-sim-btn');
  const resetSimBtn = document.getElementById('reset-team-sim-btn');
  const simTokensEl = document.getElementById('sim-tokens');
  const simCachedEl = document.getElementById('sim-cached');
  const simCapPctEl = document.getElementById('sim-cap-pct');
  const simCapFillEl = document.getElementById('sim-cap-fill');
  const capSliderEl = document.getElementById('sim-cap-slider');
  const capSliderValEl = document.getElementById('sim-cap-slider-val');
  const capPauseBanner = document.getElementById('cap-pause-banner');
  const capPauseText = document.getElementById('cap-pause-text');
  const capContinueBtn = document.getElementById('cap-continue-btn');

  let satCoords = {};
  let lastWorkingIds = new Set();
  let lastDoneIds = new Set();

  const getActiveSpecs = () => SPECIALISTS.filter((s) => s.enabled);

  function renderSpecialistControls() {
    specListEl.innerHTML = '';
    const activeCount = getActiveSpecs().length;
    SPECIALISTS.forEach((spec) => {
      const row = document.createElement('div');
      row.className = 'specialist-row';

      const label = document.createElement('label');
      label.className = 'spec-toggle';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = spec.enabled;
      cb.id = `spec-cb-${spec.id}`;
      cb.disabled = simRunning || simPaused || (spec.enabled && activeCount <= 1);
      cb.addEventListener('change', () => {
        spec.enabled = cb.checked;
        renderSpecialistControls();
        renderOrbitStage(lastWorkingIds, lastDoneIds);
      });

      const txt = document.createElement('span');
      txt.textContent = spec.name[lang];
      label.append(cb, txt);

      const engBtn = document.createElement('button');
      engBtn.type = 'button';
      engBtn.id = `spec-eng-${spec.id}`;
      engBtn.className = `engine-toggle-btn ${spec.engine === 'codex' ? 'is-codex' : ''}`;
      engBtn.textContent = spec.engine === 'codex' ? 'Codex' : 'Claude';
      engBtn.disabled = simRunning || simPaused;
      engBtn.addEventListener('click', () => {
        spec.engine = spec.engine === 'claude' ? 'codex' : 'claude';
        renderSpecialistControls();
        renderOrbitStage(lastWorkingIds, lastDoneIds);
      });

      row.append(label, engBtn);
      specListEl.appendChild(row);
    });
  }

  function renderOrbitStage(workingIds = new Set(), doneIds = new Set()) {
    lastWorkingIds = workingIds;
    lastDoneIds = doneIds;
    const active = getActiveSpecs();
    orbitSatellitesEl.innerHTML = '';
    orbitLinksGroup.innerHTML = '';
    satCoords = {};

    const compact = orbitCanvasBox.clientWidth > 0 && orbitCanvasBox.clientWidth < 430;
    const cx = 250;
    const cy = 180;
    const rx = compact ? 166 : 176;
    const ry = compact ? 142 : 128;

    active.forEach((spec, idx) => {
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / active.length;
      const vx = cx + rx * Math.cos(angle);
      const vy = cy + ry * Math.sin(angle);
      // Clamp percentage softly inside box edges so cards never clip on narrow screens
      const px = Math.min(82, Math.max(18, (vx / 500) * 100));
      const py = Math.min(87, Math.max(13, (vy / 360) * 100));
      satCoords[spec.id] = { px, py, vx, vy };

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(cx));
      line.setAttribute('y1', String(cy));
      line.setAttribute('x2', (px * 5).toFixed(1));
      line.setAttribute('y2', (py * 3.6).toFixed(1));
      line.setAttribute('class', `orbit-link ${workingIds.has(spec.id) ? 'is-active' : ''}`);
      orbitLinksGroup.appendChild(line);

      const card = document.createElement('div');
      card.className = `sat-card ${workingIds.has(spec.id) ? 'is-working' : ''} ${simPaused ? 'is-paused' : ''} ${doneIds.has(spec.id) ? 'is-done' : ''}`;
      card.style.left = `${px}%`;
      card.style.top = `${py}%`;
      card.id = `sat-card-${spec.id}`;

      const top = document.createElement('div');
      top.className = 'sat-top';
      const name = document.createElement('span');
      name.className = 'sat-name';
      name.textContent = spec.name[lang];
      const tag = document.createElement('span');
      tag.className = `engine-tag ${spec.engine}`;
      tag.textContent = spec.engine === 'codex' ? 'Codex' : 'Claude';
      top.append(name, tag);

      const st = document.createElement('div');
      st.className = 'sat-status';
      st.textContent = spec.status[lang];

      card.append(top, st);
      orbitSatellitesEl.appendChild(card);
    });
  }

  window.addEventListener('resize', () => renderOrbitStage(lastWorkingIds, lastDoneIds), { passive: true });

  function launchSignal(fromPos, toPos, isRose = false) {
    if (prefersReducedMotion) return;
    const dot = document.createElement('div');
    dot.className = `signal-dot ${isRose ? 'is-rose' : ''}`;
    dot.style.left = `${fromPos.px}%`;
    dot.style.top = `${fromPos.py}%`;
    orbitCanvasBox.appendChild(dot);

    const anim = dot.animate(
      [
        { left: `${fromPos.px}%`, top: `${fromPos.py}%`, opacity: 0.95, transform: 'scale(0.8)' },
        { left: `${toPos.px}%`, top: `${toPos.py}%`, opacity: 1, transform: 'scale(1.15)' },
      ],
      { duration: 650, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    anim.onfinish = () => dot.remove();
  }

  function appendFeed(who, msg, whoClass = '') {
    const line = document.createElement('div');
    line.className = 'feed-line';
    const w = document.createElement('span');
    w.className = `feed-who ${whoClass}`;
    w.textContent = who;
    const m = document.createElement('span');
    m.className = 'feed-msg';
    m.textContent = msg;
    line.append(w, m);
    teamFeedEl.appendChild(line);
    teamFeedEl.scrollTop = teamFeedEl.scrollHeight;
  }

  function updateSpend() {
    simTokensEl.textContent = simTokens.toLocaleString('en-US');
    simCachedEl.textContent = simCached.toLocaleString('en-US');
    const pct = Math.min(100, Math.round((simTokens / simCapLimit) * 100));
    simCapPctEl.textContent = `${pct}%`;
    simCapFillEl.style.width = `${pct}%`;
    simCapFillEl.classList.toggle('is-warn', pct >= 65);
  }

  function resetTeamSim() {
    clearTimeout(simTimer);
    simRunning = false;
    simPaused = false;
    simStepIdx = 0;
    simTokens = 0;
    simCached = 0;
    simCapLimit = Number(capSliderEl.value) * 1000;
    capSliderValEl.textContent = `${capSliderEl.value}K`;
    capPauseBanner.classList.remove('is-open');
    orbitLeadBot.setAttribute('class', 'agent-bot agent-bot--idle');
    SPECIALISTS.forEach((s) => { s.status = { ar: 'جاهز', en: 'Ready' }; });
    updateSpend();
    runSimBtn.disabled = false;
    runSimBtn.textContent = t('runSimBtn');
    renderSpecialistControls();
    renderOrbitStage(new Set(), new Set());
    teamFeedEl.innerHTML = '';
    appendFeed(
      lang === 'ar' ? 'النظام' : 'system',
      lang === 'ar'
        ? 'اختر الأعضاء ومحركاتهم وسقف الصرف (جرّب خفضه إلى 25K)، ثم اضغط «شغّل المحاكاة».'
        : 'Pick specialists, engines, and a spending cap (try lowering it to 25K), then press "Run Simulation".'
    );
  }

  function runNextTeamStep() {
    const active = getActiveSpecs();
    const steps = GOAL_SCRIPTS[activeGoal][lang];
    const centerPos = { px: 50, py: 50 };
    const workingIds = new Set();
    const doneIds = new Set();

    const pickSpec = (slot) => {
      if (slot === 'first') return active[0];
      if (slot === 'second') return active[1] || active[0];
      if (slot === 'third') return active[2] || active[active.length - 1];
      return active[0];
    };

    const step = steps[simStepIdx];
    const isFinal = simStepIdx === steps.length - 1;
    simTokens += 6600 + active.length * 900;
    simCached += simStepIdx > 0 ? 4100 + simStepIdx * 1300 : 0;
    updateSpend();

    if (step.from === 'lead' && !isFinal) {
      active.forEach((s) => {
        workingIds.add(s.id);
        s.status = { ar: 'يعمل...', en: 'Working...' };
        if (satCoords[s.id]) launchSignal(centerPos, satCoords[s.id], true);
      });
      appendFeed(`${lang === 'ar' ? 'القائد' : 'Lead'} (${leadEngine === 'codex' ? 'Codex' : 'Claude'})`, step.text, 'is-lead');
    } else if (isFinal) {
      active.forEach((s) => {
        doneIds.add(s.id);
        s.status = { ar: 'أنهى ✓', en: 'Done ✓' };
        if (satCoords[s.id]) launchSignal(satCoords[s.id], centerPos, false);
      });
      orbitLeadBot.setAttribute('class', 'agent-bot agent-bot--done');
      appendFeed(`${lang === 'ar' ? 'القائد' : 'Lead'} (${leadEngine === 'codex' ? 'Codex' : 'Claude'})`, step.text, 'is-lead');
      simRunning = false;
      runSimBtn.disabled = false;
      runSimBtn.textContent = t('runSimBtn');
      renderSpecialistControls();
      renderOrbitStage(workingIds, doneIds);
      return;
    } else {
      const fromSpec = pickSpec(step.from);
      const toPos = step.to === 'lead' ? centerPos : (satCoords[pickSpec(step.to).id] || centerPos);
      const fromPos = satCoords[fromSpec.id] || centerPos;
      active.forEach((s) => workingIds.add(s.id));
      launchSignal(fromPos, toPos, fromSpec.engine === 'codex');
      fromSpec.status = { ar: 'يُرسل...', en: 'Messaging...' };
      appendFeed(
        `${fromSpec.name[lang]} (${fromSpec.engine === 'codex' ? 'Codex' : 'Claude'})`,
        step.text,
        fromSpec.engine === 'codex' ? 'is-codex' : ''
      );
    }

    simStepIdx += 1;

    // Check Spending Cap — pause cleanly just like real Agent Lab!
    if (!isFinal && simTokens >= simCapLimit) {
      simRunning = false;
      simPaused = true;
      orbitLeadBot.setAttribute('class', 'agent-bot agent-bot--waiting');
      active.forEach((s) => { s.status = { ar: 'متوقف (السقف)', en: 'Paused (cap)' }; });
      runSimBtn.disabled = true;
      runSimBtn.textContent = t('pausedSimBtn');
      capPauseText.textContent =
        lang === 'ar'
          ? `وصل الفريق إلى سقف الصرف (${Math.round(simCapLimit / 1000)}K) وتوقف بانتظار موافقتك.`
          : `Team reached your ${Math.round(simCapLimit / 1000)}K spending cap and paused for approval.`;
      capPauseBanner.classList.add('is-open');
      appendFeed(
        lang === 'ar' ? 'سقف الصرف' : 'spending-cap',
        lang === 'ar'
          ? 'توقف الفريق تلقائياً عند السقف المحدد. اضغط «استمر (+30K)» لإكمال المهمة.'
          : 'Team automatically paused at your cap. Click "Continue (+30K)" to resume.',
        'is-lead'
      );
      renderOrbitStage(new Set(), new Set());
      return;
    }

    renderOrbitStage(workingIds, doneIds);
    simTimer = setTimeout(runNextTeamStep, 1200);
  }

  function startTeamSim() {
    if (simRunning || simPaused) return;
    resetTeamSim();
    simRunning = true;
    runSimBtn.disabled = true;
    runSimBtn.textContent = t('runningSimBtn');
    orbitLeadBot.setAttribute('class', 'agent-bot agent-bot--thinking');
    renderSpecialistControls();
    teamFeedEl.innerHTML = '';
    simTimer = setTimeout(runNextTeamStep, 220);
  }

  capContinueBtn.addEventListener('click', () => {
    if (!simPaused) return;
    simCapLimit += 30000;
    capSliderValEl.textContent = `${Math.round(simCapLimit / 1000)}K`;
    simPaused = false;
    simRunning = true;
    capPauseBanner.classList.remove('is-open');
    orbitLeadBot.setAttribute('class', 'agent-bot agent-bot--thinking');
    runSimBtn.textContent = t('runningSimBtn');
    updateSpend();
    simTimer = setTimeout(runNextTeamStep, 350);
  });

  capSliderEl.addEventListener('input', () => {
    simCapLimit = Number(capSliderEl.value) * 1000;
    capSliderValEl.textContent = `${capSliderEl.value}K`;
    updateSpend();
  });

  leadEngineBtn.addEventListener('click', () => {
    if (simRunning || simPaused) return;
    leadEngine = leadEngine === 'claude' ? 'codex' : 'claude';
    leadEngineBtn.textContent = leadEngine === 'codex' ? 'Codex' : 'Claude';
    leadEngineBtn.className = `engine-tag ${leadEngine}`;
  });

  document.querySelectorAll('#goal-pills .goal-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeGoal = btn.dataset.goal;
      document.querySelectorAll('#goal-pills .goal-pill').forEach((p) => p.classList.toggle('is-active', p === btn));
      if (!simRunning && !simPaused) resetTeamSim();
    });
  });

  runSimBtn.addEventListener('click', startTeamSim);
  resetSimBtn.addEventListener('click', resetTeamSim);

  /* ------------------------------------------------------------------------
     6. Five Permission Modes + Interactive Isolated Diff Review Sandbox
     ------------------------------------------------------------------------ */
  const MODES = [
    {
      id: 'ask',
      title: { ar: 'يسألني', en: 'Ask me' },
      desc: { ar: 'يقرأ بحرية، ويسألك قبل كل تعديل وكل أمر.', en: 'Reads freely, asks before every edit and shell command.' },
      matrix: {
        reads: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        edits: { ar: 'يسألك أولاً', en: 'Asks first', cls: 'is-ask' },
        cmds: { ar: 'يسألك أولاً', en: 'Asks first', cls: 'is-ask' },
      },
    },
    {
      id: 'edit',
      title: { ar: 'يعدّل لوحده', en: 'Edit by itself' },
      desc: { ar: 'يعدّل ملفات النسخة المعزولة تلقائياً، ويسأل قبل الأوامر.', en: 'Edits project files directly, still asks before shell commands.' },
      matrix: {
        reads: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        edits: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        cmds: { ar: 'يسألك أولاً', en: 'Asks first', cls: 'is-ask' },
      },
    },
    {
      id: 'plan',
      title: { ar: 'يخطط أول', en: 'Plan first' },
      desc: { ar: 'يكتب خطة مفصلة أولاً ولا يغيّر أي ملف قبل موافقتك.', en: 'Writes a full plan first and changes nothing until you approve.' },
      matrix: {
        reads: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        edits: { ar: 'بعد الخطة', en: 'After plan', cls: 'is-guard' },
        cmds: { ar: 'بعد الخطة', en: 'After plan', cls: 'is-guard' },
      },
    },
    {
      id: 'auto',
      title: { ar: 'تلقائي ذكي', en: 'Automatic' },
      desc: { ar: 'تُقيّم كل خطوة أولاً: الآمنة تُنفَّذ والخطرة تتوقف.', en: 'Evaluates every step: safe actions run, risky ones stop for you.' },
      matrix: {
        reads: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        edits: { ar: 'تقييم أمان', en: 'Safety check', cls: 'is-guard' },
        cmds: { ar: 'تقييم أمان', en: 'Safety check', cls: 'is-guard' },
      },
    },
    {
      id: 'yolo',
      title: { ar: 'بدون أسئلة', en: 'No questions' },
      desc: { ar: 'ينفّذ كل شيء دون توقف. يُنصح به لمشروع لديك نسخة منه فقط.', en: 'Runs everything without prompting. Only for projects with backups.' },
      matrix: {
        reads: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        edits: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
        cmds: { ar: 'تلقائي', en: 'Automatic', cls: 'is-auto' },
      },
    },
  ];

  let activeModeId = 'ask';
  const modesListEl = document.getElementById('modes-list');
  const matReads = document.getElementById('mat-reads');
  const matEdits = document.getElementById('mat-edits');
  const matCmds = document.getElementById('mat-cmds');

  function renderModes() {
    modesListEl.innerHTML = '';
    MODES.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `mode-btn-${m.id}`;
      btn.className = `mode-card ${m.id === activeModeId ? 'is-active' : ''}`;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(m.id === activeModeId));
      btn.innerHTML = `
        <div class="mode-card-head"><span class="mode-card-title">${m.title[lang]}</span></div>
        <p class="mode-card-desc">${m.desc[lang]}</p>
      `;
      btn.addEventListener('click', () => {
        activeModeId = m.id;
        renderModes();
      });
      modesListEl.appendChild(btn);
    });

    const cur = MODES.find((m) => m.id === activeModeId) || MODES[0];
    matReads.textContent = cur.matrix.reads[lang];
    matReads.className = cur.matrix.reads.cls;
    matEdits.textContent = cur.matrix.edits[lang];
    matEdits.className = cur.matrix.edits.cls;
    matCmds.textContent = cur.matrix.cmds[lang];
    matCmds.className = cur.matrix.cmds.cls;
  }

  const DIFF_FILES = [
    {
      name: 'src/coupons.js',
      checked: true,
      add: 8,
      del: 0,
      lines: [
        { ln: 1, type: 'add', code: 'export function applyCoupon(amount, code) {' },
        { ln: 2, type: 'add', code: '  if (code === "SAVE10") return Math.round(amount * 0.9);' },
        { ln: 3, type: 'add', code: '  if (code === "FREESHIP") return amount;' },
        { ln: 4, type: 'add', code: '  const err = new Error(`Invalid coupon code: ${code}`);' },
        { ln: 5, type: 'add', code: '  err.name = "InvalidCouponError";' },
        { ln: 6, type: 'add', code: '  err.code = "INVALID_COUPON";' },
        { ln: 7, type: 'add', code: '  throw err;' },
        { ln: 8, type: 'add', code: '}' },
      ],
    },
    {
      name: 'src/server.js',
      checked: true,
      add: 4,
      del: 1,
      lines: [
        { ln: 14, type: 'ctx', code: 'import { calculateTotal } from "./pricing.js";' },
        { ln: 15, type: 'add', code: 'import { applyCoupon } from "./coupons.js";' },
        { ln: 28, type: 'del', code: '  const total = calculateTotal(body.items);' },
        { ln: 29, type: 'add', code: '  const subtotal = calculateTotal(body.items);' },
        { ln: 30, type: 'add', code: '  const total = body.coupon ? applyCoupon(subtotal, body.coupon) : subtotal;' },
        { ln: 31, type: 'add', code: '  return json(res, 201, { id, subtotal, total });' },
      ],
    },
    {
      name: 'test/coupons.test.js',
      checked: false,
      add: 6,
      del: 0,
      lines: [
        { ln: 1, type: 'add', code: 'import test from "node:test";' },
        { ln: 2, type: 'add', code: 'import assert from "node:assert/strict";' },
        { ln: 3, type: 'add', code: 'import { applyCoupon } from "../src/coupons.js";' },
        { ln: 5, type: 'add', code: 'test("SAVE10 rounds 999 to 899", () => {' },
        { ln: 6, type: 'add', code: '  assert.equal(applyCoupon(999, "SAVE10"), 899);' },
        { ln: 7, type: 'add', code: '});' },
      ],
    },
  ];

  let activeDiffIdx = 0;
  let editingLine = null;
  let isMerged = false;
  const lineNotes = new Map();

  const diffFilesEl = document.getElementById('diff-files');
  const diffBodyEl = document.getElementById('diff-body');
  const noteEditorEl = document.getElementById('diff-note-editor');
  const noteInputEl = document.getElementById('diff-note-input');
  const sendNotesBtn = document.getElementById('diff-send-notes-btn');
  const mergeBtn = document.getElementById('diff-merge-btn');
  const diffFeedbackEl = document.getElementById('diff-feedback');

  function updateNotesButton() {
    sendNotesBtn.innerHTML = `<span>${t('sendNotesBtn')}</span><span dir="ltr" style="font-family:var(--font-mono);opacity:0.85;">(${lineNotes.size})</span>`;
  }

  function showDiffFeedback(msg, isRose = false) {
    diffFeedbackEl.textContent = msg;
    diffFeedbackEl.className = `diff-feedback is-visible ${isRose ? 'is-rose' : ''}`;
  }

  function renderDiff() {
    diffFilesEl.innerHTML = '';
    DIFF_FILES.forEach((f, idx) => {
      const pill = document.createElement('div');
      pill.className = `diff-file-pill ${idx === activeDiffIdx ? 'is-selected' : ''}`;
      pill.style.cursor = 'pointer';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = f.checked;
      cb.setAttribute('aria-label', f.name);
      cb.addEventListener('click', (e) => {
        e.stopPropagation();
        f.checked = cb.checked;
      });

      const nm = document.createElement('span');
      nm.textContent = f.name;
      const stAdd = document.createElement('span');
      stAdd.className = 'diff-stat-add';
      stAdd.textContent = `+${f.add}`;

      pill.append(cb, nm, stAdd);
      if (f.del > 0) {
        const stDel = document.createElement('span');
        stDel.className = 'diff-stat-del';
        stDel.textContent = `-${f.del}`;
        pill.appendChild(stDel);
      }

      pill.addEventListener('click', () => {
        activeDiffIdx = idx;
        editingLine = null;
        noteEditorEl.style.display = 'none';
        renderDiff();
      });
      diffFilesEl.appendChild(pill);
    });

    const file = DIFF_FILES[activeDiffIdx];
    diffBodyEl.innerHTML = '';
    file.lines.forEach((row) => {
      const lineEl = document.createElement('div');
      lineEl.className = `diff-line ${row.type === 'add' ? 'is-add' : row.type === 'del' ? 'is-del' : ''}`;

      const lnBtn = document.createElement('button');
      lnBtn.type = 'button';
      lnBtn.className = 'diff-ln';
      lnBtn.textContent = String(row.ln);
      lnBtn.title = t('diffHint');
      lnBtn.addEventListener('click', () => {
        editingLine = `${file.name}:${row.ln}`;
        noteEditorEl.style.display = 'flex';
        noteInputEl.placeholder = `${t('diffPlaceholder')} (${file.name}:${row.ln})`;
        noteInputEl.value = lineNotes.get(editingLine) || '';
        noteInputEl.focus();
      });

      const sign = document.createElement('span');
      sign.className = 'diff-sign';
      sign.textContent = row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' ';

      const code = document.createElement('span');
      code.className = 'diff-code';
      code.textContent = row.code;

      lineEl.append(lnBtn, sign, code);
      diffBodyEl.appendChild(lineEl);

      const key = `${file.name}:${row.ln}`;
      if (lineNotes.has(key)) {
        const noteBox = document.createElement('div');
        noteBox.className = 'diff-inline-note';
        const txt = document.createElement('span');
        txt.textContent = `${key} — ${lineNotes.get(key)}`;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn btn-ghost btn-sm';
        del.style.minHeight = '26px';
        del.style.padding = '0 9px';
        del.style.fontSize = '12px';
        del.textContent = '×';
        del.addEventListener('click', () => {
          lineNotes.delete(key);
          renderDiff();
          updateNotesButton();
        });
        noteBox.append(txt, del);
        diffBodyEl.appendChild(noteBox);
      }
    });

    mergeBtn.textContent = isMerged ? t('undoMergeBtn') : t('mergeSelectedBtn');
    updateNotesButton();
  }

  document.getElementById('diff-note-save').addEventListener('click', () => {
    const val = noteInputEl.value.trim();
    if (editingLine && val) lineNotes.set(editingLine, val);
    editingLine = null;
    noteEditorEl.style.display = 'none';
    renderDiff();
  });

  document.getElementById('diff-note-cancel').addEventListener('click', () => {
    editingLine = null;
    noteEditorEl.style.display = 'none';
  });

  noteInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('diff-note-save').click();
  });

  sendNotesBtn.addEventListener('click', () => {
    if (lineNotes.size === 0) {
      lineNotes.set(
        'src/coupons.js:2',
        lang === 'ar' ? 'اجعل الكود غير حساس لحالة الأحرف (toUpperCase)' : 'Normalize coupon code with .trim().toUpperCase()'
      );
      activeDiffIdx = 0;
      renderDiff();
    }
    showDiffFeedback(
      lang === 'ar'
        ? `تم إرسال ${lineNotes.size} ملاحظة إلى الـ Agent في نفس النسخة المعزولة — قام بتحديث الكود وإعادة الاختبارات بنجاح.`
        : `Sent ${lineNotes.size} review note(s) back to the agent in the same isolated copy — agent updated the code and re-ran tests.`,
      true
    );
  });

  mergeBtn.addEventListener('click', () => {
    const selected = DIFF_FILES.filter((f) => f.checked).map((f) => f.name);
    if (!isMerged) {
      if (selected.length === 0) {
        showDiffFeedback(lang === 'ar' ? 'اختر ملفاً واحداً على الأقل للدمج.' : 'Select at least one file to merge.', true);
        return;
      }
      isMerged = true;
      showDiffFeedback(
        lang === 'ar'
          ? `تم دمج ${selected.length} ملف (${selected.join('، ')}) في مشروعك بأمان. يمكنك التراجع عن الدمج بضغطة واحدة.`
          : `Safely merged ${selected.length} file(s) (${selected.join(', ')}) into your working tree. One-click Undo is available.`
      );
    } else {
      isMerged = false;
      showDiffFeedback(
        lang === 'ar'
          ? 'تم التراجع عن آخر دمج — عادت ملفات مشروعك بالضبط كما كانت.'
          : 'Last merge undone — your project files are restored exactly as before.'
      );
    }
    renderDiff();
  });

  /* ------------------------------------------------------------------------
     7. Interactive 15 Reports Explorer + Offline Voice Dictation Visualizer
     ------------------------------------------------------------------------ */
  const REPORT_GROUPS = [
    {
      id: 'security',
      name: { ar: 'الأمان ونمذجة التهديدات', en: 'Security & Threat Modeling' },
      count: '3',
      desc: {
        ar: 'يفحص نقاط الدخول والمصادقة والمكتبات ويبني خريطة تدفق البيانات والثغرات المحتملة مباشرة من كودك.',
        en: 'Audits entry points, auth flows, and dependencies to produce structured security documentation straight from your repo.',
      },
      tags: {
        ar: ['تقرير الأمان (OWASP)', 'نموذج التهديدات (STRIDE)', 'المكتبات والرخص (SBOM)'],
        en: ['Security Report (OWASP)', 'Threat Model (STRIDE)', 'Dependencies & Licenses (SBOM)'],
      },
      svg: `<svg viewBox="0 0 520 175" xmlns="http://www.w3.org/2000/svg">
        <rect x="14" y="54" width="118" height="66" rx="10" fill="#172633" stroke="#FF4B93" stroke-width="1.3"/>
        <text x="73" y="83" fill="#FFA3C8" font-size="12" font-family="JetBrains Mono" text-anchor="middle">Untrusted</text>
        <text x="73" y="101" fill="#8FA3B2" font-size="11" font-family="JetBrains Mono" text-anchor="middle">HTTP Client</text>
        <line x1="132" y1="87" x2="188" y2="87" stroke="#52C0E6" stroke-width="1.5" stroke-dasharray="4 4"/>
        <rect x="190" y="24" width="316" height="128" rx="12" fill="#0F1A25" stroke="#263A4A" stroke-width="1.2"/>
        <text x="206" y="46" fill="#95DFF7" font-size="11" font-family="JetBrains Mono">Trust Boundary · Node Process</text>
        <rect x="208" y="64" width="118" height="58" rx="9" fill="#172633" stroke="#0E86B3" stroke-width="1.2"/>
        <text x="267" y="90" fill="#E9F0F5" font-size="11.5" font-family="JetBrains Mono" text-anchor="middle">server.js</text>
        <text x="267" y="107" fill="#8FA3B2" font-size="10.5" font-family="JetBrains Mono" text-anchor="middle">Validation</text>
        <line x1="326" y1="93" x2="366" y2="93" stroke="#52C0E6" stroke-width="1.5"/>
        <rect x="368" y="64" width="120" height="58" rx="9" fill="#172633" stroke="#0E86B3" stroke-width="1.2"/>
        <text x="428" y="90" fill="#E9F0F5" font-size="11.5" font-family="JetBrains Mono" text-anchor="middle">pricing.js</text>
        <text x="428" y="107" fill="#6EE7B7" font-size="10.5" font-family="JetBrains Mono" text-anchor="middle">Verified</text>
      </svg>`,
    },
    {
      id: 'architecture',
      name: { ar: 'الهيكلية والقرارات المعمارية', en: 'Architecture & Decisions' },
      count: '3',
      desc: {
        ar: 'يولّد وثائق معمارية قياسية ومخططات سياق ومكونات تشرح كيف تتصل طبقات نظامك ببعضها.',
        en: 'Generates standard architecture documentation and C4 component views showing how your system layers fit together.',
      },
      tags: {
        ar: ['وثيقة الهيكلية (arc42)', 'مخططات C4', 'قرارات المعمارية (ADR)'],
        en: ['Architecture Doc (arc42)', 'C4 Diagrams', 'Architecture Decisions (ADR)'],
      },
      svg: `<svg viewBox="0 0 520 175" xmlns="http://www.w3.org/2000/svg">
        <rect x="190" y="14" width="140" height="44" rx="9" fill="#0B2230" stroke="#52C0E6" stroke-width="1.3"/>
        <text x="260" y="40" fill="#95DFF7" font-size="12" font-family="JetBrains Mono" text-anchor="middle">Web UI (Studio)</text>
        <line x1="260" y1="58" x2="260" y2="82" stroke="#52C0E6" stroke-width="1.4"/>
        <line x1="95" y1="82" x2="425" y2="82" stroke="#3A5366" stroke-width="1.2"/>
        <line x1="95" y1="82" x2="95" y2="104" stroke="#3A5366" stroke-width="1.2"/>
        <line x1="260" y1="82" x2="260" y2="104" stroke="#3A5366" stroke-width="1.2"/>
        <line x1="425" y1="82" x2="425" y2="104" stroke="#3A5366" stroke-width="1.2"/>
        <rect x="26" y="104" width="138" height="52" rx="9" fill="#172633" stroke="#0E86B3"/>
        <text x="95" y="134" fill="#E9F0F5" font-size="11.5" font-family="JetBrains Mono" text-anchor="middle">Claude SDK</text>
        <rect x="191" y="104" width="138" height="52" rx="9" fill="#172633" stroke="#0E86B3"/>
        <text x="260" y="134" fill="#E9F0F5" font-size="11.5" font-family="JetBrains Mono" text-anchor="middle">Git Copy Manager</text>
        <rect x="356" y="104" width="138" height="52" rx="9" fill="#172633" stroke="#1F5143"/>
        <text x="425" y="134" fill="#6EE7B7" font-size="11.5" font-family="JetBrains Mono" text-anchor="middle">Codex Server</text>
      </svg>`,
    },
    {
      id: 'diagrams',
      name: { ar: 'المخططات الهندسية', en: 'Technical Diagrams' },
      count: '3',
      desc: {
        ar: 'مخططات قواعد بيانات ERD، وتسلسل العمليات Sequence، وبنية الوحدات والكلاسات مرسومة مباشرة بـ Mermaid.',
        en: 'Database ERDs, sequence flows, and module/class graphs rendered live inside the app via Mermaid.',
      },
      tags: {
        ar: ['مخطط قاعدة البيانات (ERD)', 'مخططات التسلسل (Sequence)', 'الوحدات والكلاسات'],
        en: ['Database Diagram (ERD)', 'Sequence Diagrams', 'Modules & Classes'],
      },
      svg: `<svg viewBox="0 0 520 175" xmlns="http://www.w3.org/2000/svg">
        <rect x="36" y="26" width="130" height="122" rx="10" fill="#172633" stroke="#0E86B3"/>
        <rect x="36" y="26" width="130" height="30" rx="10" fill="#0B2230"/>
        <text x="101" y="45" fill="#95DFF7" font-size="12" font-family="JetBrains Mono" text-anchor="middle">PROJECTS</text>
        <text x="50" y="78" fill="#E9F0F5" font-size="11" font-family="JetBrains Mono">PK id</text>
        <text x="50" y="100" fill="#B6C5D0" font-size="11" font-family="JetBrains Mono">   root_path</text>
        <text x="50" y="122" fill="#B6C5D0" font-size="11" font-family="JetBrains Mono">   default_branch</text>
        <line x1="166" y1="88" x2="354" y2="88" stroke="#52C0E6" stroke-width="1.5"/>
        <text x="260" y="78" fill="#8FA3B2" font-size="11" font-family="JetBrains Mono" text-anchor="middle">1 ──── has many ──── *</text>
        <rect x="354" y="26" width="130" height="122" rx="10" fill="#172633" stroke="#0E86B3"/>
        <rect x="354" y="26" width="130" height="30" rx="10" fill="#0B2230"/>
        <text x="419" y="45" fill="#95DFF7" font-size="12" font-family="JetBrains Mono" text-anchor="middle">COPIES</text>
        <text x="368" y="78" fill="#E9F0F5" font-size="11" font-family="JetBrains Mono">PK copy_id</text>
        <text x="368" y="100" fill="#B6C5D0" font-size="11" font-family="JetBrains Mono">FK project_id</text>
        <text x="368" y="122" fill="#6EE7B7" font-size="11" font-family="JetBrains Mono">   merge_state</text>
      </svg>`,
    },
    {
      id: 'quality',
      name: { ar: 'جودة الكود والاختبارات', en: 'Code Quality & Tests' },
      count: '3',
      desc: {
        ar: 'تقييم جودة البرمجيات وفق معيار ISO/IEC 25010 وحصر الديون التقنية وتغطية الاختبارات.',
        en: 'ISO/IEC 25010 quality audits, technical debt inventories, and real test coverage reports.',
      },
      tags: {
        ar: ['جودة الكود (ISO/IEC 25010)', 'الدين التقني', 'تقرير الاختبارات'],
        en: ['Code Quality (ISO/IEC 25010)', 'Technical Debt', 'Test Report'],
      },
      svg: `<svg viewBox="0 0 520 175" xmlns="http://www.w3.org/2000/svg">
        <text x="32" y="40" fill="#B6C5D0" font-size="12" font-family="JetBrains Mono">Maintainability</text>
        <rect x="165" y="28" width="315" height="14" rx="7" fill="#172633"/>
        <rect x="165" y="28" width="272" height="14" rx="7" fill="#52C0E6"/>
        <text x="32" y="84" fill="#B6C5D0" font-size="12" font-family="JetBrains Mono">Test Coverage</text>
        <rect x="165" y="72" width="315" height="14" rx="7" fill="#172633"/>
        <rect x="165" y="72" width="246" height="14" rx="7" fill="#6EE7B7"/>
        <text x="32" y="128" fill="#B6C5D0" font-size="12" font-family="JetBrains Mono">Tech Debt Risk</text>
        <rect x="165" y="116" width="315" height="14" rx="7" fill="#172633"/>
        <rect x="165" y="116" width="84" height="14" rx="7" fill="#E9C46A"/>
      </svg>`,
    },
    {
      id: 'documents',
      name: { ar: 'الوثائق والتشغيل', en: 'Specs, API & Runbooks' },
      count: '3',
      desc: {
        ar: 'مواصفات المتطلبات SRS، ومرجع كامل لنقاط الـ API، ودليل النشر والتشغيل Runbook.',
        en: 'Software requirements specifications (SRS), complete API references, and deployment & ops runbooks.',
      },
      tags: {
        ar: ['المتطلبات (SRS)', 'مرجع API', 'دليل النشر والتشغيل (Runbook)'],
        en: ['Requirements (SRS)', 'API Reference', 'Deployment & Ops Runbook'],
      },
      svg: `<svg viewBox="0 0 520 175" xmlns="http://www.w3.org/2000/svg">
        <rect x="28" y="22" width="464" height="38" rx="8" fill="#172633" stroke="#263A4A"/>
        <rect x="40" y="31" width="54" height="20" rx="5" fill="#0D2922"/>
        <text x="67" y="45" fill="#6EE7B7" font-size="11" font-family="JetBrains Mono" text-anchor="middle">POST</text>
        <text x="110" y="45" fill="#E9F0F5" font-size="12" font-family="JetBrains Mono">/api/orders  →  201 Created</text>
        <rect x="28" y="70" width="464" height="38" rx="8" fill="#172633" stroke="#263A4A"/>
        <rect x="40" y="79" width="54" height="20" rx="5" fill="#0B2230"/>
        <text x="67" y="93" fill="#95DFF7" font-size="11" font-family="JetBrains Mono" text-anchor="middle">GET</text>
        <text x="110" y="93" fill="#E9F0F5" font-size="12" font-family="JetBrains Mono">/api/orders/:id  →  200 OK</text>
        <rect x="28" y="118" width="464" height="38" rx="8" fill="#172633" stroke="#263A4A"/>
        <rect x="40" y="127" width="54" height="20" rx="5" fill="#1D1322"/>
        <text x="67" y="141" fill="#FFA3C8" font-size="11" font-family="JetBrains Mono" text-anchor="middle">DEL</text>
        <text x="110" y="141" fill="#E9F0F5" font-size="12" font-family="JetBrains Mono">/api/orders/:id  →  204 No Content</text>
      </svg>`,
    },
  ];

  let activeReportId = 'security';
  const reportCatsEl = document.getElementById('report-cats');
  const reportTitleEl = document.getElementById('report-preview-title');
  const reportDescEl = document.getElementById('report-preview-desc');
  const reportTagsEl = document.getElementById('report-preview-tags');
  const reportDiagramEl = document.getElementById('report-diagram-box');

  function renderReports() {
    reportCatsEl.innerHTML = '';
    REPORT_GROUPS.forEach((g) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `report-cat-${g.id}`;
      btn.className = `report-cat-btn ${g.id === activeReportId ? 'is-active' : ''}`;
      btn.innerHTML = `
        <div class="report-cat-top">
          <span class="report-cat-name">${g.name[lang]}</span>
          <span class="report-cat-count">${g.count} ${lang === 'ar' ? 'تقارير' : 'reports'}</span>
        </div>
        <p class="report-cat-items">${g.tags[lang].join(' · ')}</p>
      `;
      btn.addEventListener('click', () => {
        activeReportId = g.id;
        renderReports();
      });
      reportCatsEl.appendChild(btn);
    });

    const cur = REPORT_GROUPS.find((g) => g.id === activeReportId) || REPORT_GROUPS[0];
    reportTitleEl.textContent = cur.name[lang];
    reportDescEl.textContent = cur.desc[lang];
    reportTagsEl.innerHTML = cur.tags[lang].map((tag) => `<span class="report-tag">${tag}</span>`).join('');
    reportDiagramEl.innerHTML = cur.svg;
  }

  // Interactive Offline Voice Dictation Demo
  const voiceBtn = document.getElementById('voice-demo-btn');
  const voiceLabel = document.getElementById('voice-demo-label');
  const voiceBars = document.getElementById('voice-bars');
  const voiceTranscript = document.getElementById('voice-transcript');
  let voiceInterval = null;

  function stopVoiceDemo() {
    clearInterval(voiceInterval);
    voiceInterval = null;
    voiceBtn.classList.remove('is-recording');
    voiceBars.classList.remove('is-active');
    voiceLabel.textContent = t('voiceDemoBtn');
  }

  voiceBtn.addEventListener('click', () => {
    if (voiceInterval) {
      stopVoiceDemo();
      return;
    }
    const sample =
      lang === 'ar'
        ? '«شغّل فحص الأمان على مسار الطلبات واكتب لي تقرير STRIDE بالعربي مع مخطط»'
        : '"Run a security check on the orders routes and write a STRIDE threat model with a diagram."';
    const words = sample.split(' ');
    let idx = 0;
    voiceTranscript.textContent = '';
    voiceBtn.classList.add('is-recording');
    voiceBars.classList.add('is-active');
    voiceLabel.textContent = t('voiceListeningBtn');

    voiceInterval = setInterval(() => {
      voiceTranscript.textContent = words.slice(0, idx + 1).join(' ');
      idx += 1;
      if (idx >= words.length) {
        stopVoiceDemo();
      }
    }, 175);
  });

  /* ------------------------------------------------------------------------
     8. Quick Start Tabs & Copy-to-Clipboard
     ------------------------------------------------------------------------ */
  const INSTALL_SNIPPETS = {
    direct: {
      title: 'bash — Direct Install',
      raw: `git clone https://github.com/am17jx/ai-agent-lab.git\ncd ai-agent-lab\nnpm start`,
      html: `<span class="t-prompt">$</span> <span class="t-cmd">git clone</span> https://github.com/am17jx/ai-agent-lab.git\n<span class="t-prompt">$</span> <span class="t-cmd">cd</span> ai-agent-lab\n<span class="t-prompt">$</span> <span class="t-cmd">npm start</span>`,
      noteKey: 'instNoteDirect',
    },
    docker: {
      title: 'bash — Docker Compose',
      raw: `git clone https://github.com/am17jx/ai-agent-lab.git\ncd ai-agent-lab\necho "PROJECTS_DIR=/Users/you/code" > .env\ndocker compose build\ndocker compose run --rm app claude auth login\ndocker compose up`,
      html: `<span class="t-prompt">$</span> <span class="t-cmd">git clone</span> https://github.com/am17jx/ai-agent-lab.git && <span class="t-cmd">cd</span> ai-agent-lab\n<span class="t-prompt">$</span> <span class="t-cmd">echo</span> "PROJECTS_DIR=/Users/you/code" > .env\n<span class="t-prompt">$</span> <span class="t-cmd">docker compose build</span>\n<span class="t-prompt">$</span> <span class="t-cmd">docker compose run --rm app</span> claude auth login\n<span class="t-prompt">$</span> <span class="t-cmd">docker compose up</span>`,
      noteKey: 'instNoteDocker',
    },
    windows: {
      title: 'cmd — Windows 11',
      raw: `git clone https://github.com/am17jx/ai-agent-lab.git\ncd ai-agent-lab\nagent-lab.cmd`,
      html: `<span class="t-prompt">&gt;</span> <span class="t-cmd">git clone</span> https://github.com/am17jx/ai-agent-lab.git\n<span class="t-prompt">&gt;</span> <span class="t-cmd">cd</span> ai-agent-lab\n<span class="t-prompt">&gt;</span> <span class="t-cmd">agent-lab.cmd</span>  <span class="t-comment">REM or double-click in Explorer</span>`,
      noteKey: 'instNoteWin',
    },
  };

  let activeInstall = 'direct';
  const installTabs = document.querySelectorAll('.install-tabs .tab-btn');
  const terminalTitleEl = document.getElementById('terminal-title');
  const terminalCodeEl = document.getElementById('terminal-code');
  const installNoteEl = document.getElementById('install-note');
  const copyBtn = document.getElementById('copy-install-btn');
  const copyLabel = document.getElementById('copy-install-label');

  function renderInstall() {
    const item = INSTALL_SNIPPETS[activeInstall];
    installTabs.forEach((b) => b.classList.toggle('is-active', b.dataset.install === activeInstall));
    terminalTitleEl.textContent = item.title;
    terminalCodeEl.innerHTML = item.html;
    installNoteEl.textContent = t(item.noteKey);
  }

  installTabs.forEach((b) => b.addEventListener('click', () => { activeInstall = b.dataset.install; renderInstall(); }));

  copyBtn.addEventListener('click', async () => {
    const raw = INSTALL_SNIPPETS[activeInstall].raw;
    try {
      await navigator.clipboard.writeText(raw);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = raw;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    copyBtn.classList.add('is-copied');
    copyLabel.textContent = t('copiedBtn');
    setTimeout(() => {
      copyBtn.classList.remove('is-copied');
      copyLabel.textContent = t('copyBtn');
    }, 1800);
  });

  /* ------------------------------------------------------------------------
     9. Language Switcher (Arabic RTL <-> English LTR)
     ------------------------------------------------------------------------ */
  const langToggleBtn = document.getElementById('lang-toggle-btn');
  const langToggleLabel = document.getElementById('lang-toggle-label');

  function applyLanguage() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = t('pageTitle');
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', t('pageDesc'));

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (I18N[lang][key]) el.textContent = I18N[lang][key];
    });

    langToggleLabel.textContent = t('langSwitch');
    heroPromptInput.placeholder = t('heroInputPlaceholder');
    diffFeedbackEl.className = 'diff-feedback';
    stopVoiceDemo();
    voiceTranscript.textContent = t('voiceIdleHint');
    heroApprovalBox.classList.remove('is-open');
    setHeroBotState(currentBotState);
    renderShowcase(activeShot, false);
    renderModes();
    renderDiff();
    renderReports();
    renderInstall();
    resetTeamSim();
  }

  langToggleBtn.addEventListener('click', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    localStorage.setItem(STORAGE_LANG_KEY, lang);
    applyLanguage();
  });

  /* ------------------------------------------------------------------------
     10. Mobile Drawer & Scroll Reveal
     ------------------------------------------------------------------------ */
  const menuBtn = document.getElementById('mobile-menu-btn');
  const mobileDrawer = document.getElementById('mobile-drawer');
  menuBtn.addEventListener('click', () => {
    const open = mobileDrawer.classList.toggle('is-open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  mobileDrawer.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => {
      mobileDrawer.classList.remove('is-open');
      menuBtn.setAttribute('aria-expanded', 'false');
    });
  });

  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  applyLanguage();
})();
