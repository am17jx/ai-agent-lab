# Agent Lab

A local workspace for working on your own projects with Claude. Open a folder, see what is in it, and give it tasks: to one agent that reads the code, edits files and runs commands with your permission, or to a team whose members you choose. Each project also has its own checks, list of issues, run page and token usage. The interface is in Arabic or English.

Everything runs on your machine, with the Claude Code login that is already there.

> **بالعربي:** ضغطتين على `agent-lab.cmd` (أو `npm start`) تشغّل البرنامج وتفتحه بالمتصفح. أول مرة تاخذ وقت أطول، لأن المكتبات تتحمّل والواجهة تنبني. بعدها اضغط «افتح مجلد» واختار مشروعك. زر EN بالشريط الجانبي يقلب الواجهة للإنكليزي، وزر ع يرجّعها.

Started from [safa-thaaer/ai-agent-lab](https://github.com/safa-thaaer/ai-agent-lab) and rebuilt from there.

## Requirements

- Node.js 22.12 or newer
- Claude Code, logged in (run `claude` in a terminal once, then `/login`)

## Start

```bash
npm start
```

On Windows you can double-click `agent-lab.cmd` instead. The first start installs the packages and builds the interface, so it takes longer.

The app opens in your browser at `http://localhost:3000`, or at the next free port if another program uses that one. It keeps the same port next time. Set `PORT` to choose one yourself, and use `node start.js --no-open` to start without opening the browser.

Keep the window open while you work. Ctrl+C stops the app and every agent it runs.

## Language

The app starts in Arabic. The **EN** button at the bottom of the side rail, or **English** on the projects page, switches the whole interface to English, left to right; **ع** switches back. The page reloads, and what you were typing stays. The choice is kept in your browser.

Things already written keep their language: session titles, saved reports, issues found earlier. Claude answers in the language you write to it in. The messages in the terminal window are always in English. This page uses the English names of buttons and sections.

## Working on a project

1. Press **Open a folder** and choose a folder. Opening a project changes nothing in the folder.
2. Write what you want, or press the microphone and say it. `/` lists commands and skills, `@` adds a file of the project, and images can be pasted.
3. Approve or reject each edit and command, or pick another mode under the message box:

| Mode | What it does |
| --- | --- |
| Ask me | Reads freely, asks before every edit and every command |
| Edit by itself | Edits the project's files, asks before commands |
| Plan first | Writes a plan, and changes nothing until you approve it |
| Automatic | Claude judges each step: safe ones run, risky ones stop |
| No questions | Runs everything without asking. Only for a project you have a copy of |

When a task ends, a card shows every file the agent edited, with the added and removed lines. Files changed by a command are not in the card; **All changes** opens the full list. A team's summary has the same card for all its members.

The side panel shows the git changes and any file you open. Every message has a button that puts the files back as they were before it. That covers edits made with the agent's file tools, not what a command changed.

Conversations are the ones Claude Code keeps itself, so sessions you started in the terminal appear here and can be continued here.

## Voice input

The microphone button turns speech into text in the message box, in Arabic or English. You read the text and send it yourself.

The first press offers to download the speech model (Whisper large-v3-turbo): about 730 MB to download and 1.1 GB on disk, once. After that it works offline, and the recording never leaves your computer. It uses the graphics card through WebGPU when it can, and is slower on the processor. One recording can be up to 5 minutes. The model is kept in `~/.agent-lab/speech`; set `AGENT_LAB_SPEECH` to move it.

## Separate copies, review and merge

In a git project, a new task or team works in a separate copy by default. The copy starts from your files as they are now, including changes you have not committed. Your own files stay untouched until you merge. The button under the message box switches a task back to editing your files directly.

**Review** lists every copy and what changed in it:

- Pick files and merge them into your project, or reject them. If you edited the same file in the meantime, both edits are combined. If you both changed the same lines, your version stays and the page asks you.
- Press a line number, or the note button on a file, to write a note. The **Send … back to the agent** button sends all notes to the same agent or team, which fixes them in the same copy. Unsent notes are kept in your browser.
- Run the project's tests inside the copy before merging. Node packages are installed there from your lock file first, if they are missing. If tests fail, the output can go back to the agent.
- Undo the last merge.
- Commit the files you pick, with a message. Nothing is pushed.

Files that git ignores, such as `node_modules` and `.env`, are not in the copy at first. The test box installs the packages, and copies your `.env` files only if you tick that option: tests then run with your real settings, and the agent working in that copy can read them. The Run section always runs your own files. Copies live in `~/.agent-lab/copies`; set `AGENT_LAB_COPIES` to move them.

## Spending cap

The coin button under the message box sets a cap in tokens, as a percentage of your 5-hour limit, or both. When a task or a whole team reaches it, it stops and waits for you. Continuing gives it the same amount again. It can go a little over, because a response is counted only after it has started.

## Sections of a project

| Section | What it is for |
| --- | --- |
| Overview | The project's files, what is urgent, what is running, today's tokens, and the box for a new task |
| Issues | Everything that needs attention: what the checks found, errors captured while the project ran, what agents noticed, and what you add yourself. Select issues and press fix to start an agent on them. A fix is checked again before the issue closes (see below) |
| Checks | Security, bugs, design, performance, tests, dependencies and maintainability. Each check is a separate Claude session without the file-editing tools, and it records what it finds as issues. Commands still ask you first |
| Reports | Ready-made kinds of well-known software documents, and kinds you add yourself, written from your code on request (see below) |
| Run | Start the project's own commands and watch the output. Errors in the output become issues |
| Skills | The skills Claude can use in this project: the project's, yours, the ones synced from claude.ai and those of plugins. Read one, use it in a task, turn it off for this project, or write a new one. Skills of plugins can't be turned off one by one |
| Usage | Tokens per day, model, type of work, team role and session, including Claude Code sessions from the terminal in the same folder |

When an agent says an issue is fixed, the app repeats what found it. An error from a command runs the same command again, without asking you. A finding from a check starts a small read-only Claude session, which uses some tokens. The issue closes only if this passes. Issues from other sources close directly, and **Verify it's resolved** checks one on request. A switch at the top of the issues page turns this off for the project.

The run page can also open your project through a local preview that records browser errors and responses with status 500 or higher. The preview has its own address, so a login tied to a fixed address (Keycloak, Google) may refuse it: log in at the original address instead.

## Reports

Pick a report, in Arabic or English, and a separate Claude session reads the project and writes it:

| Group | Reports |
| --- | --- |
| Security | Security report (OWASP), threat model (STRIDE), dependencies and licences (SBOM) |
| Architecture | Architecture document (arc42), C4 diagrams, architecture decisions (ADR) |
| Diagrams | Database diagram (ERD), sequence diagrams, modules and classes |
| Quality | Code quality (ISO/IEC 25010), technical debt, test report |
| Documents | Requirements (SRS), API reference, deployment and operations runbook |

**New type** adds your own kind of report: a name, what you want in it, and if you like, the sections it must have. It shows up in all your projects under **Your types**, where you can edit or delete it. Deleting a type keeps the reports already written with it.

Diagrams are Mermaid, drawn in the app. You can print a report or save it as PDF, download the Markdown, put a copy in the project's `docs/reports` folder, or open its session and ask for changes. Nothing is written to the project unless you press that button.

The session has no tools to edit files. Only the dependencies and test reports, and your own types if you allow it, can run commands, and each command asks you first. A report follows the structure of the standard it names; it is not a certificate, and Claude can be wrong, so review it before you rely on it. Two sessions of checks and reports run at the same time, the rest wait.

## Teams

Choose **Team**, write the goal, and choose who works on it. Either let the lead decide, with a limit of 1 to 5 members, or pick them yourself: frontend, backend, database, design, security, QA, tests, performance, DevOps, reviewer, docs, or a role you write. The lead studies the project and hands out tasks. The members work at the same time in the same folder, each on its own files, and message each other when they need something. You see the board, the messages and every step, and you can write to any member or stop it. A team that runs 60 turns without hearing from you pauses and waits.

While a team works, a strip above it shows how many tokens it has used and how much of your 5-hour limit is gone. Click it to see who is using the most and how far each limit rose since the team started. Cached re-reads are listed separately because they cost much less.

Each member is a full Claude session, so a team uses your Claude limits faster than a single agent.

## Safety

- The server listens on `127.0.0.1` only and refuses requests that come from other sites. It has no login, so any program or user on this computer can reach it while it runs.
- Commands from the run page start when you press the button, with your own permissions and without another question.
- A command that stops programs by name (`taskkill /IM`, `killall`, `pkill`) closes every copy on the computer, not only this project's. The approval card warns about the usual forms of it and doesn't offer "always". It is a warning, not a block: read commands before you allow them.
- Some folders bring settings that run things by themselves: hooks, MCP servers, ready-made permissions, git programs. The app shows them and asks you before an agent starts there.
- Usage counts against the limits of the Claude account that is logged in. If you give the app to other people, each of them should use an API key: Anthropic doesn't allow products built on the Agent SDK to offer claude.ai login unless it approved that beforehand.

## Development

```bash
node server.js                   # API on http://localhost:3000
cd web && npm run dev            # interface with live reload, on http://localhost:5173
```

If port 3000 is taken, start the API with `PORT=3100` and the interface with `API_PORT=3100`.

```bash
npm test                         # server
cd web && npm test               # interface
```

The tests use a fake Claude, so they don't use your limits.

| Path | What is in it |
| --- | --- |
| `lib/studio/` | Projects, files, chats, teams, checks, reports, skills, issues, running and usage. Every text is written in both languages: `tr('عربي', 'English')`. Design notes (Arabic): `docs/studio-design.md` |
| `web/src/studio/` | The interface for them |
| `speech/` | The speech-to-text process and its own packages, installed when you first use the microphone |
| `.agent-lab/` | Your project list, saved teams, issues, reports, your own report types and check history. Not committed |
