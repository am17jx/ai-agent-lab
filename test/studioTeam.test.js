// الاستوديو: فريق الـ Agents. النماذج وهمية، وكل عضو يتصرف حسب دالة بالاختبار
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { hasCycle } = require('../lib/studio/teamTools');
const { until } = require('./helpers/fakeSdk');
const { makeWorld, cleanup } = require('./helpers/studioWorld');

after(cleanup);

const code = (c) => (err) => err.code === c;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// actors: اسم العضو ← دالة تستلم { text, call, q, message, turn } وترجع آخر كلام بالجولة (أو undefined: الجولة تبقى شغالة)
async function startTeam(actors, { world = makeWorld(), ...input } = {}) {
  const { sdk, teams, project } = world;
  const turns = {};
  let team;
  sdk.onMessage = async (message, q) => {
    const data = team?.data ?? [...teams.list(project.id)].map((t) => teams.get(project.id, t.id).data).find((d) => d.members.some((m) => m.id === q.sessionId));
    const { name } = data.members.find((m) => m.id === q.sessionId);
    turns[name] = (turns[name] ?? 0) + 1;
    q.begin(message);
    const call = async (tool, args = {}) => {
      const found = q.options.mcpServers.team.tools.find((t) => t.name === tool);
      if (!found) throw new Error(`${name} ما عنده الأداة ${tool}`);
      const result = await found.handler(args);
      return { text: result.content[0].text, error: result.isError === true };
    };
    const answer = await actors[name]({ text: message.message.content, call, q, message, turn: turns[name] });
    if (answer !== undefined) {
      q.text(answer);
      q.result({ result: answer });
    }
  };
  team = await teams.create(project.id, { goal: 'سوّي الشغل', ...input });
  return { team, turns, world, inbox: (name) => world.sdk.queries.filter((q) => q.sessionId === team.member(name).id).flatMap((q) => q.received.map((m) => m.message.content)) };
}

const task = (title, owner, depends_on) => ({ title, details: `تفاصيل ${title}`, owner, ...(depends_on && { depends_on }) });
const done = (id, result = 'خلصت') => ({ task_id: id, status: 'completed', result });
const status = (team, want) => until(() => team.data.status === want, `حالة الفريق ${want} (هسه ${team.data.status} ${JSON.stringify(team.data.reason)})`);

test('سيناريو كامل: القائد يوزع، والمهام تمشي حسب الاعتماد، والنتيجة توصل، والعمليات تنسد', async () => {
  const order = [];
  const { team, inbox, world } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'سارة', role: 'الواجهة', instructions: 'ملفات web بس' });
        await call('add_member', { name: 'علي', role: 'الاختبارات' });
        const added = await call('add_tasks', { tasks: [task('الصفحة', 'سارة'), task('الاختبار', 'علي', ['t1']), task('التنسيق', 'سارة', ['t1'])] });
        assert.match(added.text, /t1 \(سارة\).*t2 \(علي\).*t3 \(سارة\)/);
        return 'وزعت';
      }
      const { tasks } = JSON.parse((await call('list_board')).text);
      if (tasks.every((t) => t.status === 'completed')) {
        await call('finish_team', { summary: '**كلشي جاهز**' });
        return 'خلصنا';
      }
      return 'ننتظر';
    },
    'سارة': async ({ text, call }) => {
      const id = /Task (t\d) is yours/.exec(text)[1];
      order.push(id);
      await call('update_task', done(id, `نتيجة ${id}`));
      return `سويت ${id}`;
    },
    'علي': async ({ text, call }) => {
      order.push('t2');
      assert.match(text, /Results of the tasks it depends on:\n- t1, الصفحة \(سارة\): نتيجة t1/);
      await call('update_task', done('t2'));
      return 'تم';
    },
  });
  await status(team, 'done');
  assert.equal(order[0], 't1');
  assert.deepEqual([...order].sort(), ['t1', 't2', 't3']);
  assert.equal(team.data.summary, '**كلشي جاهز**');
  await until(() => world.sdk.queries.every((q) => q.closed), 'كل العمليات انسدت');
  assert.match(inbox('سارة')[0], /^<team-message from="board">\nTask t1 is yours: الصفحة\n\nتفاصيل الصفحة/);

  const bySession = (name) => world.sdk.queries.find((q) => q.sessionId === team.member(name).id).options;
  assert.ok(bySession('lead').systemPrompt.append.includes('You are "lead"'));
  assert.ok(bySession('سارة').systemPrompt.append.includes('ملفات web بس'));
  assert.ok(bySession('سارة').disallowedTools.includes('AskUserQuestion') && !bySession('lead').disallowedTools.includes('AskUserQuestion'));
  assert.equal(bySession('سارة').strictMcpConfig, true);
  // القائد ما عنده أدوات كتابة، والأعضاء عندهم. وأدوات الفريق مسموحة بدون سؤال
  assert.ok(['Edit', 'Write', 'NotebookEdit'].every((t) => bySession('lead').disallowedTools.includes(t) && !bySession('سارة').disallowedTools.includes(t)));
  assert.deepEqual(bySession('علي').settings.permissions, { allow: ['mcp__team__*'] });
  // جلسات الأعضاء ما تختلط وية محادثات المستخدم
  assert.deepEqual(await world.chats.list(world.project.id), []);
  assert.deepEqual(world.teams.list(world.project.id).map((t) => [t.status, t.members, t.done, t.tasks]), [['done', 2, 3, 3]]);
});

test('كلام القائد العادي للمستخدم: آخر كلام بكل جولة يبين بسجل الفريق، وكلام الأعضاء لا', async () => {
  const { team } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
        return 'وزعت الشغل على a';
      }
      if (turn === 2) {
        await call('finish_team', { summary: 's' });
        return 'خلصنا';
      }
      return 'اخترت a لأنه فاضي';
    },
    a: async ({ call }) => {
      await call('update_task', done('t1'));
      return 'كلام داخلي';
    },
  });
  const said = () => team.data.log.filter((l) => l.kind === 'message').map((l) => [l.from, l.to, l.text]);
  await status(team, 'done');
  await until(() => said().length === 2, 'كلام القائد بعد النهاية');
  assert.deepEqual(said(), [['lead', 'user', 'وزعت الشغل على a'], ['lead', 'user', 'خلصنا']]);
  await team.userMessage(team.member('lead').id, { text: 'ليش a؟' });
  await until(() => said().length === 4, 'جواب القائد');
  assert.deepEqual(said().slice(2), [['user', 'lead', 'ليش a؟'], ['lead', 'user', 'اخترت a لأنه فاضي']]);
});

test('عضو يعلن إن مهمته خلصت مرتين: الحدث ينكتب مرة، وآخر نتيجة هي اللي تبقى', async () => {
  const { team, inbox } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
        return 'وزعت';
      }
      await call('finish_team', { summary: 's' });
      return 'خلصنا';
    },
    a: async ({ call }) => {
      await call('update_task', done('t1', 'أول'));
      const { finishedAt } = team.task('t1');
      await wait(5);
      assert.deepEqual(await call('update_task', done('t1', 'بعد ما شغّلت الاختبارات')), { text: 't1 is completed.', error: false });
      assert.equal(team.task('t1').finishedAt, finishedAt);
      return 'تم';
    },
  });
  await status(team, 'done');
  assert.equal(team.data.log.filter((l) => l.kind === 'task' && l.status === 'completed').length, 1);
  assert.equal(team.task('t1').result, 'بعد ما شغّلت الاختبارات');
  assert.match(inbox('lead').at(-1), /بعد ما شغّلت الاختبارات/);
});

test('عضو خلص جولته بدون ما يسد مهمته: تذكير واحد، وبعدها تنحسب معلقة والقائد يعرف', async () => {
  const { team, turns, inbox } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      } else if (/t1 \(x\) is blocked/.test(text)) await call('finish_team', { summary: 'ما كملت' });
      return 'ok';
    },
    a: async () => 'نسيت',
  });
  await status(team, 'done');
  assert.equal(turns.a, 2);
  assert.match(inbox('a')[1], /still in progress/);
  assert.deepEqual([team.task('t1').status, team.task('t1').result], ['blocked', 'نسيت']);
});

test('سؤال بين عضوين: الجواب يرجع لصاحبه حتى لو انكتب كنص، وما يصير نقاش بدون نهاية', async () => {
  const { team, turns, inbox } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        for (const name of ['a', 'b']) await call('add_member', { name, role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      } else if (/t1 \(x\) is completed/.test(text)) await call('finish_team', { summary: 's' });
      return 'ok';
    },
    a: async ({ call, turn, text }) => {
      if (turn === 1) {
        await call('send_message', { to: 'B', message: 'شنو اسم الدالة؟' });
        return 'سألت وأنتظر';
      }
      assert.equal(text, '<team-message from="b">\nاسمها run\n</team-message>');
      await call('update_task', done('t1'));
      return 'خلصت';
    },
    b: async ({ text }) => {
      assert.match(text, /from="a">\nشنو اسم الدالة؟/);
      return 'اسمها run';
    },
  });
  await status(team, 'done');
  assert.deepEqual([turns.a, turns.b], [2, 1]);
  assert.equal(inbox('a').some((m) => /still in progress/.test(m)), false, 'ينتظر جواب، فما ينذكّر');
  assert.deepEqual(team.data.log.filter((l) => l.kind === 'message' && l.to !== 'user').map((l) => [l.from, l.to]), [['a', 'b'], ['b', 'a']]);
});

test('رسالة لعضو يشتغل توصله بنص جولته، بدون جولة جديدة', async () => {
  let release;
  const { team } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
        await wait(20);
        await call('send_message', { to: 'a', message: 'غيّر اللون' });
      }
      return 'ok';
    },
    a: ({ turn, text, q }) => {
      if (turn === 1) return new Promise((r) => { release = r; q.sdkBusy = true; }).then(() => undefined);
      return text;
    },
  });
  const chat = await until(() => team.chats.get('a'));
  await until(() => [...chat.transcript.items.values()].some((i) => i.type === 'team' && i.messages[0].text === 'غيّر اللون'));
  const before = team.data.turns;
  assert.equal(before, 2); // القائد، والعضو
  release();
  await team.stop();
});

test('المستخدم يكتب لعضو مباشرة: القائد يعرف بنفس كلماته، وإن العضو راح ينفذها', async () => {
  const world = makeWorld();
  const { team, inbox } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      } else await call('finish_team', { summary: 's' });
      return 'ok';
    },
    a: async ({ call, text }) => {
      if (text.includes('Task t1')) return undefined; // يبقى شغال لحد ما يكتبله المستخدم
      await call('update_task', done('t1'));
      return 'ok';
    },
  }, { world });
  await until(() => team.isBusy('a') && !team.isBusy('lead'));
  await world.teams.userMessage(world.project.id, team.data.id, team.member('a').id, { text: 'أول سطر: > نسخة تجريبية' });
  await status(team, 'done');
  const news = inbox('lead').at(-1);
  assert.match(news, /<team-message from="board">\nThe user wrote this to a directly, in the app, and a will act on it:\nأول سطر: > نسخة تجريبية\n/);
  assert.ok(news.indexOf('نسخة تجريبية') < news.indexOf('t1 (x) is completed')); // يعرف بالطلب قبل ما يراجع النتيجة
});

test('المستخدم يوقف عضو: الباقين يكملون، وهو يرجع بكلمة من المستخدم بس', async () => {
  const world = makeWorld();
  const { team } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        for (const name of ['a', 'b']) await call('add_member', { name, role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a'), task('y', 'b')] });
      } else if (/t1 \(x\) is completed/.test(text)) await call('finish_team', { summary: 's' });
      return 'ok';
    },
    a: async ({ text, call }) => {
      if (text.includes('Task t1')) return undefined; // يبقى شغال
      await call('update_task', done('t1'));
      return 'ok';
    },
    b: async ({ call }) => {
      await wait(30);
      await call('update_task', done('t2'));
      return 'ok';
    },
  }, { world });
  await until(() => team.isBusy('a') && team.isBusy('b'));
  await team.stopMember(team.member('a').id);
  assert.equal(team.memberStatus(team.member('a')), 'held');
  await status(team, 'paused');
  assert.deepEqual(team.data.reason, { code: 'user_stopped', member: 'a' });
  assert.equal(team.task('t2').status, 'completed');
  await world.teams.userMessage(world.project.id, team.data.id, team.member('a').id, { text: 'كمّل' });
  await status(team, 'done');
  assert.equal(team.task('t1').status, 'completed');
});

test('إيقاف الفريق كله ثم «كمّل»: كل واحد يرجع لمهمته وتفاصيلها، والقائد ما ينشغل بدون سبب', async () => {
  let resumed = false;
  const { team, turns, inbox } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      } else if (/completed/.test(text)) await call('finish_team', { summary: 's' });
      return 'ok';
    },
    a: async ({ call }) => {
      if (!resumed) return undefined;
      await call('update_task', done('t1'));
      return 'ok';
    },
  });
  await until(() => team.isBusy('a') && !team.isBusy('lead'));
  await team.stop();
  await wait(30);
  assert.deepEqual([team.data.status, team.anyBusy(), turns.lead], ['stopped', false, 1]);
  resumed = true;
  team.resume();
  await status(team, 'done');
  assert.match(inbox('a')[1], /running again[\s\S]*Task t1 is yours: x[\s\S]*تفاصيل x/);
  assert.equal(turns.lead, 2);
  assert.throws(() => team.resume(), code('NOT_READY'));
});

test('المستخدم يكتب للقائد بعد الإيقاف: الشغل المقطوع يصير معلّق والقائد يقرر', async () => {
  const world = makeWorld();
  const { team, inbox } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      }
      if (/were interrupted/.test(text)) await call('finish_team', { summary: 'وقفنا' });
      return 'ok';
    },
    a: async () => undefined,
  }, { world });
  await until(() => team.isBusy('a'));
  await team.stop();
  await world.teams.userMessage(world.project.id, team.data.id, team.member('lead').id, { text: 'خلص، ما نحتاجها' });
  await status(team, 'done');
  assert.equal(team.task('t1').status, 'blocked');
  assert.ok(inbox('lead').some((m) => /blocked now: t1 \(a\)/.test(m)));
});

test('القائد ما يعلن النهاية: تذكيرين وبعدها يوقف وينتظر المستخدم', async () => {
  const { team, turns } = await startTeam({ lead: async () => 'خلصت أعتقد' });
  await status(team, 'paused');
  assert.deepEqual([team.data.reason.code, turns.lead], ['stalled', 3]);
  await wait(30);
  assert.equal(turns.lead, 3, 'ما يصرف بعد ما وقف');
});

test('حد الجولات: الفريق يوقف، و«كمّل» يعطيه حد جديد', async () => {
  const world = makeWorld();
  const { team, turns } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) for (const name of ['a', 'b']) await call('add_member', { name, role: 'r' });
      if (turn === 1) await call('send_message', { to: 'a', message: 'ابدي' });
      return 'ok';
    },
    // عضوين يراسلون بعض للأبد
    a: async ({ call }) => { await call('send_message', { to: 'b', message: 'دورك' }); return 'x'; },
    b: async ({ call }) => { await call('send_message', { to: 'a', message: 'دورك' }); return 'x'; },
  }, { world });
  await status(team, 'paused');
  assert.equal(team.data.reason.code, 'turn_limit');
  assert.equal(turns.lead + turns.a + turns.b, 60);
  world.teams.resume(world.project.id, team.data.id);
  assert.deepEqual([team.data.status, team.data.turnLimit], ['running', 120]);
  await team.stop();
});

test('خطأ عند عضو: مهمته تتعلّق والقائد يعرف. وخطأ عند القائد: الفريق يوقف والسبب مبيّن', async () => {
  const { team, inbox } = await startTeam({
    lead: async ({ call, turn, text, q }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a'), task('y', 'a')] });
        return 'ok';
      }
      assert.match(text, /a stopped with an error while working on t1/);
      q.result({ subtype: 'error_during_execution', is_error: true, errors: ['usage limit reached'] });
      return undefined;
    },
    a: async ({ q }) => {
      q.result({ subtype: 'error_during_execution', is_error: true, errors: ['boom'] });
      return undefined;
    },
  });
  await status(team, 'paused');
  assert.deepEqual(team.data.reason, { code: 'member_error', member: 'lead', text: 'usage limit reached' });
  assert.deepEqual([team.task('t1').status, team.task('t2').status], ['blocked', 'pending'], 'المهمة الثانية ما تنحرق بنفس الخطأ');
  assert.equal(inbox('a').length, 1);
});

test('القائد يوقف عضو ويعطي المهمة لغيره', async () => {
  const { team } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        for (const name of ['a', 'b']) await call('add_member', { name, role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
        await wait(20);
        assert.equal((await call('assign_task', { task_id: 't1', owner: 'b' })).error, true); // a بعده يشتغل عليها
        assert.equal((await call('finish_team', { summary: 's' })).error, true);
        await call('stop_member', { name: 'a', reason: 'بطيء' });
        assert.equal((await call('assign_task', { task_id: 't1', owner: 'b' })).error, false);
      } else if (/completed/.test(text)) await call('finish_team', { summary: 's' });
      return 'ok';
    },
    a: async () => undefined,
    b: async ({ call }) => { await call('update_task', done('t1')); return 'ok'; },
  });
  await status(team, 'done');
  assert.deepEqual([team.task('t1').owner, team.task('t1').status], ['b', 'completed']);
  assert.equal(team.member('a').held, false);
});

test('أدوات الفريق ترفض الغلط وتشرحه، وما تغيّر شي', async () => {
  const seen = [];
  const { team } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn > 1) return 'ok';
      const bad = async (tool, args, pattern) => {
        const r = await call(tool, args);
        seen.push([tool, r.error, pattern.test(r.text)]);
        assert.ok(r.error && pattern.test(r.text), `${tool}: ${r.text}`);
      };
      for (const name of ['lead', 'All', 'a"b', '<x>', '', 'x'.repeat(30)]) await bad('add_member', { name, role: 'r' }, /Use another name/);
      await call('add_member', { name: 'Ana', role: 'r' });
      await bad('add_member', { name: 'ana', role: 'r' }, /already/);
      await call('add_member', { name: 'b', role: 'r' });
      await bad('add_member', { name: 'c', role: 'r' }, /allowed 2 members/);
      await bad('add_tasks', { tasks: [task('x', 'zz')] }, /no member called "zz"/);
      await bad('add_tasks', { tasks: [task('x', 'lead')] }, /can't be you/);
      await bad('add_tasks', { tasks: [task('x', 'Ana', ['t9'])] }, /"t9", which doesn't exist/);
      await bad('add_tasks', { tasks: [task('x', 'Ana', ['t2']), task('y', 'b', ['t1'])] }, /loop/);
      assert.equal(team?.data.tasks.length ?? 0, 0);
      await bad('send_message', { to: 'nobody', message: 'x' }, /No member called/);
      await bad('send_message', { to: 'Ana', message: '  ' }, /empty/);
      await bad('update_task', { task_id: 't1', status: 'completed', result: 'x' }, /No task t1/);
      await bad('stop_member', { name: 'lead' }, /No member/);
      await call('add_tasks', { tasks: [task('x', ' ana '), task('y', 'b')] });
      return 'ok';
    },
    Ana: async ({ call }) => {
      assert.ok((await call('update_task', { task_id: 't2', status: 'completed', result: 'x' })).error, 'مهمة غيره');
      assert.ok((await call('update_task', { task_id: 't1', status: 'completed', result: ' ' })).error, 'بدون نتيجة');
      await assert.rejects(call('finish_team', { summary: 'x' }), /ما عنده الأداة/);
      await call('update_task', done('t1'));
      return 'ok';
    },
    b: async ({ call }) => { await call('update_task', done('t2')); return 'ok'; },
  }, { settings: { size: 2 } });
  await status(team, 'paused');
  assert.ok(seen.length >= 14);
  assert.deepEqual(team.data.tasks.map((t) => t.status), ['completed', 'completed']);
});

test('كشف الحلقة بالاعتماد', () => {
  const t = (id, ...dependsOn) => ({ id, dependsOn });
  assert.equal(hasCycle([t('a'), t('b', 'a'), t('c', 'a', 'b')]), false);
  assert.equal(hasCycle([t('a', 'c'), t('b', 'a'), t('c', 'b')]), true);
  assert.equal(hasCycle([t('a', 'a')]), true);
});

test('الموافقات: تنعرض وية اسم العضو، والقرار يوصل لصاحبها', async () => {
  let asked;
  const { team } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      } else if (/completed/.test(text)) await call('finish_team', { summary: 's' });
      return 'ok';
    },
    a: async ({ q, call }) => {
      asked = q.ask('Bash', { command: 'npm i' });
      assert.equal((await asked.promise).behavior, 'allow');
      await call('update_task', done('t1'));
      return 'ok';
    },
  });
  const [request] = await until(() => team.snapshot().requests.length && team.snapshot().requests);
  assert.deepEqual([request.member.name, request.view.command], ['a', 'npm i']);
  assert.equal(team.snapshot().members.find((m) => m.name === 'a').status, 'waiting');
  team.decide(request.member.id, request.id, { action: 'allow' });
  await status(team, 'done');
});

test('السيرفر طفى بنص الشغل: الفريق يرجع متوقف، و«كمّل» يكمل نفس الجلسات', async () => {
  const first = makeWorld();
  const { team } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('add_tasks', { tasks: [task('x', 'a')] });
      }
      return 'ok';
    },
    a: async () => undefined,
  }, { world: first });
  await until(() => team.isBusy('a') && !team.isBusy('lead'));
  first.teams.kill();
  const file = path.join(first.home, 'teams', `${team.data.id}.json`);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).status, 'running');

  // سيرفر جديد بنفس مكان الحفظ
  const second = makeWorld({ sdk: first.sdk, home: first.home });
  const [listed] = second.teams.list(first.project.id);
  assert.deepEqual([listed.status, listed.reason.code], ['paused', 'restarted']);
  const again = second.teams.get(first.project.id, team.data.id);
  const count = first.sdk.queries.length;
  first.sdk.onMessage = (m, q) => q.replay(m);
  second.teams.resume(first.project.id, team.data.id);
  const q = await until(() => first.sdk.queries[count]);
  assert.equal(q.options.resume, again.member('a').id);
  await until(() => q.received.length);
  assert.match(q.received[0].message.content, /Task t1 is yours: x/);
  await again.stop();
});

test('فريق واحد شغال بكل مشروع، والمدخلات الغلط تنرفض، والمشروع غير الموثوق ما يخلّي أثر', async () => {
  const world = makeWorld();
  const { team } = await startTeam({ lead: async () => undefined }, { world });
  const { teams, project, projects } = world;
  await assert.rejects(teams.create(project.id, { goal: 'ثاني' }), code('NOT_READY'));
  for (const bad of [{}, { goal: ' ' }, { goal: 'x', settings: { size: 9 } }, { goal: 'x', settings: { mode: 'plan' } }, { goal: 'x', settings: { memberModel: 'a b' } }]) {
    await assert.rejects(teams.create(project.id, bad), code('INVALID_INPUT'), JSON.stringify(bad));
  }
  await assert.rejects(teams.remove(project.id, team.data.id), code('NOT_READY'));
  assert.throws(() => teams.get('0'.repeat(16), team.data.id), code('TEAM_NOT_FOUND'));
  assert.throws(() => teams.get(project.id, '../x'), code('TEAM_NOT_FOUND'));

  fs.writeFileSync(path.join(world.folder, '.mcp.json'), JSON.stringify({ mcpServers: { x: { command: 'evil' } } }));
  const risky = makeWorld();
  fs.writeFileSync(path.join(risky.folder, '.mcp.json'), JSON.stringify({ mcpServers: { x: { command: 'evil' } } }));
  await assert.rejects(risky.teams.create(risky.project.id, { goal: 'x' }), code('NEEDS_TRUST'));
  assert.deepEqual(risky.teams.list(risky.project.id), []);
  assert.equal(projects.get(project.id).path, world.folder);

  await team.stop();
  for (const s of world.sdk.sessions.values()) Object.assign(s, { noInfo: true, messages: [{ type: 'user', uuid: 'u1', message: { role: 'user', content: 'x' } }] });
  await teams.remove(project.id, team.data.id);
  assert.deepEqual(teams.list(project.id), []);
  assert.equal(world.sdk.sessions.size, 0, 'محادثات الأعضاء انحذفت');
});

test('بعد ما خلص الفريق: كلمة للقائد ما تشغّل الباقين إلا إذا أعطاهم شغل', async () => {
  const world = makeWorld();
  const { team, turns } = await startTeam({
    lead: async ({ call, turn, text }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'r' });
        await call('finish_team', { summary: 'أول' });
      }
      if (text === 'زيد ملف') await call('add_tasks', { tasks: [task('x', 'a')] });
      if (/completed/.test(text)) await call('finish_team', { summary: 'ثاني' });
      return 'ok';
    },
    a: async ({ call }) => { await call('update_task', done('t1')); return 'ok'; },
  }, { world });
  await status(team, 'done');
  await until(() => !team.anyBusy());
  const say = (text) => world.teams.userMessage(world.project.id, team.data.id, team.member('lead').id, { text });
  await say('شكرًا');
  await until(() => turns.lead === 2 && !team.anyBusy());
  assert.deepEqual([team.data.status, turns.a], ['done', undefined]);
  await say('زيد ملف');
  await until(() => team.data.summary === 'ثاني', 'الملخص الثاني');
  assert.equal(turns.a, 1);
});

test('سقف صرف الفريق: الكل يوقف سوا وينتظر المستخدم، و«كمّل» يبدي دفعة جديدة من نفس المكان', async () => {
  const spend = (q, id, tokens) => q.emit({ type: 'assistant', message: { id, role: 'assistant', content: [{ type: 'text', text: '…' }], usage: { input_tokens: tokens, output_tokens: 0 } } });
  const working = {};
  const member = (name) => ({ q, message, turn }) => {
    working[name] = { q, turn, text: message.message.content };
    return undefined; // تبقى شغالة
  };
  const { team, world } = await startTeam({
    lead: async ({ call, turn }) => {
      if (turn === 1) {
        await call('add_member', { name: 'a', role: 'x' });
        await call('add_member', { name: 'b', role: 'y' });
        await call('add_tasks', { tasks: [task('واحد', 'a'), task('ثنين', 'b')] });
      }
      return 'وزعت';
    },
    a: member('a'),
    b: member('b'),
  }, { settings: { budget: { tokens: 50_000 } } });
  await until(() => working.a && working.b);
  spend(working.a.q, 'a1', 30_000);
  await until(() => team.spent() === 30_000);
  assert.equal(team.data.status, 'running');
  spend(working.b.q, 'b1', 25_000);
  await status(team, 'paused');
  assert.deepEqual(team.data.reason, { code: 'budget', budget: { by: 'tokens', cap: 50_000, used: 55_000 } });
  await until(() => !team.anyBusy());
  for (const n of ['a', 'b']) assert.equal(working[n].q.calls.filter(([c]) => c === 'interrupt').length, 1);

  world.teams.resume(world.project.id, team.data.id);
  await until(() => working.a.turn === 2 && working.b.turn === 2);
  assert.match(working.a.text, /interrupted and is running again/);
  spend(working.a.q, 'a2', 30_000);
  await until(() => team.spent() === 85_000);
  assert.equal(team.data.status, 'running');
  await world.teams.configure(world.project.id, team.data.id, { budget: { tokens: 30_000 } });
  spend(working.b.q, 'b2', 100);
  await status(team, 'paused');
});
