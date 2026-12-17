// أدوات المشاكل لكل الـ Agents: يشوف المفتوح، ويسجل اللي يلكاه، ويسد اللي صلّحه. تشتغل داخل السيرفر نفسه (in-process MCP)
const { z } = require('zod');
const { isOpen, KINDS, SEVERITIES } = require('./issues');

const ok = (text) => ({ content: [{ type: 'text', text }] });
const bad = (text) => ({ content: [{ type: 'text', text }], isError: true });

const ISSUES_PROMPT = `This project has an issue list that the user sees in the app. Use mcp__issues__resolve_issue when you have fixed an issue from the list and checked the fix. Use mcp__issues__report_issue only for a real problem that you noticed and are not fixing now.`;

const line = (i) => `#${i.id} [${i.status}] ${i.severity} ${i.kind}: ${i.title}${i.file ? ` (${i.file}${i.line ? `:${i.line}` : ''})` : ''}`;

// الموديلات الصغيرة أحيانًا تدمج «الحل المقترح» داخل التفاصيل بوسومه الخام: نرجّع كل واحد لمكانه
function untangle(input) {
  const m = /^([\s\S]*?)<\/details>\s*(?:<parameter name="suggestion">([\s\S]*?)(?:<\/(?:parameter|suggestion)>\s*)?)?$/.exec(input.details);
  return m ? { ...input, details: m[1].trim(), suggestion: input.suggestion || m[2]?.trim() } : input;
}

// source: منو يسجل. onReport({ issue, result }): للفحص، حتى يعد نتائجه
// claim(id, note): true إذا المشكلة راح تنفحص قبل ما تنسد
function createIssueServer(sdk, { issues, projectId, source, onReport = () => {}, claim = () => false }) {
  const run = (work) => async (args) => {
    try {
      return work(args);
    } catch (err) {
      return bad(err.message);
    }
  };
  return sdk.createSdkMcpServer({
    name: 'issues',
    version: '1.0.0',
    alwaysLoad: true,
    tools: [
      sdk.tool('list_issues', 'List the project\'s known issues: open ones, or all of them including resolved and ignored.', { all: z.boolean().optional() }, run(({ all }) => {
        const list = issues.list(projectId).filter((i) => all || isOpen(i)).slice(0, 200);
        return ok(list.length ? list.map(line).join('\n') : 'No issues.');
      })),
      sdk.tool('report_issue', 'Put one problem on the project\'s issue list. One call per problem. Write title, details and suggestion in the language the user writes in.', {
        kind: z.enum(KINDS),
        severity: z.enum(SEVERITIES).describe('critical: data loss, or an attacker gets in. high: a main flow breaks, or a real security hole. medium: breaks in some cases. low: small'),
        title: z.string().describe('What is wrong, in one short sentence'),
        details: z.string().describe('Why it is a real problem: how it happens, the evidence in the code or output, and the effect'),
        suggestion: z.string().optional().describe('How to fix it'),
        file: z.string().optional().describe('Path relative to the project root'),
        line: z.number().int().optional(),
      }, run((input) => {
        const made = issues.report(projectId, untangle(input), source);
        onReport(made);
        const { issue, result } = made;
        if (result === 'new') return ok(`Recorded as #${issue.id}.`);
        if (result === 'ignored') return ok(`This is #${issue.id}, which the user chose to ignore. Leave it.`);
        return ok(result === 'reopened' ? `This is #${issue.id}, which was resolved before. It is open again.` : `Already on the list as #${issue.id}.`);
      })),
      sdk.tool('resolve_issue', 'Mark an issue as fixed, after you fixed it and checked the fix.', { id: z.number().int(), note: z.string().describe('What you changed and how you checked it, in one or two sentences, in the user\'s language') }, run(({ id, note }) => {
        if (claim(id, note)) return ok(`#${id} is marked as fixed. When you finish, the app repeats the check that found it and closes it only if it passes.`);
        const issue = issues.update(projectId, id, { status: 'resolved', note });
        return ok(`#${issue.id} is resolved.`);
      })),
    ],
  });
}

module.exports = { createIssueServer, untangle, ISSUES_PROMPT };
