# Agent Lab

**English** | [العربية](README.ar.md)

A local workspace for working on your own projects with Claude, and with OpenAI's Codex if you have it. Open a folder, write what you want, and one agent or a whole team works on it in a separate copy. You review every change before it reaches your files.

![The overview page of a project: open issues, last check, tokens used, ready-made tasks and the message box](docs/images/en-overview.png)

It runs on your machine and uses the Claude Code login you already have. There is no server to sign up for and no extra API key to create.

## What you can do with it

- **Give a task to one agent.** It reads the code, edits files and runs commands, and asks you before each step unless you choose otherwise.
- **Give a goal to a team.** A lead splits the work between up to 5 specialists, who work at the same time and message each other. You can write to any of them.
- **Use Codex next to Claude.** Give a task to Codex, or put a Codex specialist in a team led by Claude, or the other way round.
- **Review before merging.** Work happens in an isolated git copy. Read the diff, leave notes on lines, run the tests there, then merge only the files you want.
- **Find problems.** Run checks for security, bugs, performance, tests and more. What they find, and errors from running your project, land in one list you can hand to an agent.
- **Get written reports.** Threat model, architecture document, API reference and 12 others, with diagrams, written from your code. You can add your own kinds.
- **Keep an eye on spending.** See tokens per day, model and session, and set a cap that pauses the work.
- **Talk instead of typing.** Speech recognition runs on your computer, in Arabic and English.
- **Use it in Arabic or English.** One button switches the whole interface, including its direction.

| ![Starting a team: a lead and three specialists](docs/images/en-team.png) **Teams** | ![The review page with isolated copies and changed files](docs/images/en-review.png) **Review and merge** |
| --- | --- |
| ![The list of issues found by checks and at run time](docs/images/en-issues.png) **Issues** | ![A written report with a diagram](docs/images/en-report.png) **Reports** |

## Get started

There are two ways to run it: directly on your computer, as described here, or in a container, described under [Docker](#docker).

To run it directly, you need:

- [Node.js](https://nodejs.org) 22.12 or newer
- [Claude Code](https://code.claude.com/docs), logged in: run `claude` in a terminal once, then `/login`
- [Git](https://git-scm.com), for the separate copies and the review page
- Optional: the [Codex CLI](https://developers.openai.com/codex/cli), logged in with `codex login`, if you want to turn on [Codex](#codex) too

```bash
git clone https://github.com/am17jx/ai-agent-lab.git
cd ai-agent-lab
npm start
```

The first start installs the packages and builds the interface, so it takes a few minutes. On Windows you can double-click `agent-lab.cmd` instead of running `npm start`.

The app opens in your browser at `http://localhost:3000`, or at the next free port if another program uses that one. It keeps the same port next time. Set `PORT` to choose one yourself, and use `node start.js --no-open` to start without opening the browser.

**Keep the terminal window open while you work.** Closing it, or pressing Ctrl+C, stops the app and every agent it runs.

The app starts in Arabic: press **EN** at the bottom of the side rail, or **English** on the projects page, to switch.

It is developed and tried on Windows 11, and has been run on macOS. Linux and the Docker setup have not been tried yet; if you use them, an issue telling how it went is welcome.

## Guide

- [Working on a project](#working-on-a-project)
- [Separate copies, review and merge](#separate-copies-review-and-merge)
- [Teams](#teams)
- [Codex](#codex)
- [Sections of a project](#sections-of-a-project)
- [Reports](#reports)
- [Spending cap](#spending-cap)
- [Voice input](#voice-input)
- [Language](#language)
- [Docker](#docker)
- [Safety](#safety)
- [Development](#development)

## Working on a project

1. Press **Open a folder** and choose a folder. Opening a project changes nothing in the folder.
2. Write what you want, or press the microphone and say it. `/` lists commands and skills, `@` adds a file of the project, and images can be pasted.
3. Approve or reject each edit and command, or pick another mode under the message box:

| Mode | What it does |
| --- | --- |
| Ask me | Reads freely, asks before every edit and every command |
| Edit by itself | Edits the project's files, asks before commands |
| Plan first | Writes a plan, and changes nothing until you approve it |
| Automatic | Each step is judged first: safe ones run, risky ones stop |
| No questions | Runs everything without asking. Only for a project you have a copy of |

When a task ends, a card shows every file the agent edited, with the added and removed lines. Files changed by a command are not in the card; **All changes** opens the full list. A team's summary has the same card for all its members.

The side panel shows the git changes and any file you open. Every message has a button that puts the files back as they were before it. That covers edits made with the agent's file tools, not what a command changed.

Conversations are the ones Claude Code keeps itself, so sessions you started in the terminal appear here and can be continued here.

## Separate copies, review and merge

In a git project, a new task or team works in a separate copy by default. The copy starts from your files as they are now, including changes you have not committed. Your own files stay untouched until you merge. The button under the message box switches a task back to editing your files directly.

**Review** lists every copy and what changed in it:

- Pick files and merge them into your project, or reject them. If you edited the same file in the meantime, both edits are combined. If you both changed the same lines, your version stays and the page asks you.
- Press a line number, or the note button on a file, to write a note. The **Send … back to the agent** button sends all notes to the same agent or team, which fixes them in the same copy. Unsent notes are kept in your browser.
- Run the project's tests inside the copy before merging. Node packages are installed there from your lock file first, if they are missing. If tests fail, the output can go back to the agent.
- Undo the last merge.
- Commit the files you pick, with a message. Nothing is pushed.

Files that git ignores, such as `node_modules` and `.env`, are not in the copy at first. The test box installs the packages, and copies your `.env` files only if you tick that option: tests then run with your real settings, and the agent working in that copy can read them. The Run section always runs your own files. Copies live in `~/.agent-lab/copies`; set `AGENT_LAB_COPIES` to move them.

## Teams

Choose **Team**, write the goal, and choose who works on it. Either let the lead decide, with a limit of 1 to 5 members, or pick them yourself: frontend, backend, database, design, security, QA, tests, performance, DevOps, reviewer, docs, or a role you write. The lead studies the project and hands out tasks. The members work at the same time in the same folder, each on its own files, and message each other when they need something. You see the board, the messages and every step, and you can write to any member or stop it. A team that runs 60 turns without hearing from you pauses and waits.

While a team works, a strip above it shows how many tokens it has used and how much of your 5-hour limit is gone. Click it to see who is using the most and how far each limit rose since the team started. Cached re-reads are listed separately because they cost much less.

Each member is a full Claude or Codex session, so a team uses your limits faster than a single agent.

## Codex

Codex is off until you turn it on, and while it is off the app runs on Claude only and never looks for Codex. To use it, install the Codex CLI, log in with `codex login`, then switch on **Connect Codex** on the projects page or in the usage panel at the bottom of the side rail. The switch tells you if something is missing.

Once connected, its models appear in every model menu, under **Codex**. The app uses the login of the CLI; you don't enter a key here. Turning the switch off closes Codex and sends your saved model choices back to Claude. Old Codex chats stay readable.

- **A task:** pick a Codex model under the message box. Approvals, modes, notes, separate copies and review work the same way.
- **A team:** pick a Codex model for the lead or for the members. When you choose the specialists yourself, press **Codex** to add one that runs on it, or give any specialist its own model. If the lead chooses the team, tell it in the goal that you want a Codex member.
- **Checks and reports:** pick a Codex model at the top of their pages.

What is different with Codex:

- A chat stays with the engine it started with. To switch between Claude and Codex, start a new chat.
- The button that puts files back as they were before a message works with Claude only. Use a separate copy and the review page instead.
- Chats you started in the Codex terminal don't appear here.
- Codex has its own limits, shown under Claude's. A percentage cap on a Codex chat follows the shortest limit of your Codex plan if it has no 5-hour one.
- The skills page lists the skills of Claude only.

The app talks to `codex app-server` and passes it the team and issue tools through a part of its protocol that OpenAI still marks as experimental, so a Codex update can break this. It was tried with Codex CLI 0.154.0.

## Sections of a project

| Section | What it is for |
| --- | --- |
| Overview | The project's files, what is urgent, what is running, today's tokens, and the box for a new task |
| Issues | Everything that needs attention: what the checks found, errors captured while the project ran, what agents noticed, and what you add yourself. Select issues and press fix to start an agent on them. A fix is checked again before the issue closes (see below) |
| Notes & tasks | Your own list for the project: tasks you want to add or do later, ticked off when done, and free notes. "Do it" opens a new chat with the task's text, ready for you to send. Saved per project in `.agent-lab/notes/` |
| Checks | Security, bugs, design, performance, tests, dependencies and maintainability. Each check is a separate Claude session without the file-editing tools, and it records what it finds as issues. Commands still ask you first |
| Reports | Ready-made kinds of well-known software documents, and kinds you add yourself, written from your code on request (see below) |
| Run | Start the project's own commands and watch the output. Errors in the output become issues |
| Skills | The skills Claude can use in this project: the project's, yours, the ones synced from claude.ai and those of plugins. Read one, use it in a task, turn it off for this project, or write a new one. Skills of plugins can't be turned off one by one |
| Usage | Tokens per day, model, type of work, team role and session, including Claude Code sessions from the terminal in the same folder |

When an agent says an issue is fixed, the app repeats what found it. An error from a command runs the same command again, without asking you. A finding from a check starts a small read-only Claude session, which uses some tokens. The issue closes only if this passes. Issues from other sources close directly, and **Verify it's resolved** checks one on request: it opens a read-only chat that reads the code and gives a verdict, and you approve there if it needs files outside the project. A switch at the top of the issues page turns this off for the project.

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

## Spending cap

The coin button under the message box sets a cap in tokens, as a percentage of your 5-hour limit, or both. When a task or a whole team reaches it, it stops and waits for you. Continuing gives it the same amount again. It can go a little over, because a response is counted only after it has started.

## Voice input

The microphone button turns speech into text in the message box, in Arabic or English. You read the text and send it yourself.

The first press offers to download the speech model (Whisper large-v3-turbo): about 730 MB to download and 1.1 GB on disk, once. After that it works offline, and the recording never leaves your computer. It uses the graphics card through WebGPU when it can, and is slower on the processor. One recording can be up to 5 minutes. The model is kept in `~/.agent-lab/speech`; set `AGENT_LAB_SPEECH` to move it.

## Language

The **EN** button at the bottom of the side rail, or **English** on the projects page, switches the whole interface to English, left to right; **ع** switches back. The page reloads, and what you were typing stays. The choice is kept in your browser.

Things already written keep their language: session titles, saved reports, issues found earlier. Claude answers in the language you write to it in. The messages in the terminal window are always in English. This page uses the English names of buttons and sections.

## Docker

The app can also run in a container. You then need only Docker with Compose, and the agents see the one folder you share with them instead of your whole computer. This setup is new and has not been tried yet.

1. Clone the repository, and in its folder create a file named `.env` with the folder that holds your projects:

   ```bash
   PROJECTS_DIR=/Users/you/code
   ```

2. Build the image and log in to Claude, once:

   ```bash
   docker compose build
   docker compose run --rm app claude auth login
   ```

3. Start it, and open `http://localhost:3000`:

   ```bash
   docker compose up
   ```

Press **Open a folder**: your projects are in the `projects` folder. Ctrl+C stops the app. Set `PORT` in `.env` to use another port. After an update, run `docker compose up --build`.

What is different in a container:

- It has its own Claude login, settings and sessions. The ones on your computer don't appear in it.
- The login, the sessions, the app's data and the separate copies live in a Docker volume. `docker compose down` keeps them. `docker compose down -v` deletes them, including changes you have not merged.
- Your browser can't reach a project's own address, such as `http://localhost:5173`. Open it from the Run page with **Open and capture errors**. If an agent started the project, write its address under **Is your project running somewhere else?**. Up to 10 previews can be open together, on ports 3900 to 3909.
- Codex is not in the image, so the container runs on Claude only.
- Commands run on Linux. Packages installed on macOS or Windows may not work there, so a project's `node_modules` may need to be installed again.
- The image has Node.js, Python, Git and a C compiler. Add anything else your projects need to the `Dockerfile`.
- To commit from the review page, set your name first: `docker compose exec app git config --global user.name "Your Name"`, and the same for `user.email`.
- On a Linux computer, the app writes files as user id 1000.

## Safety

- The server listens on `127.0.0.1` only and refuses requests that come from other sites. In Docker, `compose.yaml` opens its ports on `127.0.0.1` only, so don't remove that address. It has no login, so any program or user on this computer can reach it while it runs.
- Commands from the run page start when you press the button, with your own permissions and without another question.
- A command that stops programs by name (`taskkill /IM`, `killall`, `pkill`) closes every copy on the computer, not only this project's. The approval card warns about the usual forms of it and doesn't offer "always". It is a warning, not a block: read commands before you allow them.
- Some folders bring settings that run things by themselves: hooks, MCP servers, ready-made permissions, git programs. The app shows them and asks you before an agent starts there.
- Usage counts against the limits of the Claude account that is logged in, and of the Codex account for work done by Codex. If you give the app to other people, each of them should use an API key: Anthropic doesn't allow products built on the Agent SDK to offer claude.ai login unless it approved that beforehand.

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

The tests use a fake Claude and a fake Codex, so they don't use your limits.

| Path | What is in it |
| --- | --- |
| `lib/studio/` | Projects, files, chats, teams, checks, reports, skills, issues, running and usage. Every text is written in both languages: `tr('عربي', 'English')`. Design notes (Arabic): `docs/studio-design.md` |
| `web/src/studio/` | The interface for them |
| `speech/` | The speech-to-text process and its own packages, installed when you first use the microphone |
| `.agent-lab/` | Your project list, saved teams, issues, reports, your own report types and check history. Not committed |

## Contributing

Issues and pull requests are welcome, in Arabic or English. By sending a change, you agree that it is released under the [license](LICENSE) of this project and that am17jx may also license it commercially. Before you send it, run both test suites. Text shown to the user goes through `tr('عربي', 'English')`, and a test fails if one language is missing.

## Credits and license

Started from [safa-thaaer/ai-agent-lab](https://github.com/safa-thaaer/ai-agent-lab) and rebuilt from there; the original history is kept in this repository.

**Free for noncommercial use only**, under the [PolyForm Noncommercial License 1.0.0](LICENSE). You may use, change and share it for personal projects, study, research, and work in schools, charities and government bodies, if you keep the license and copyright notices. You may not sell it, offer it as a paid product or service, or use it in commercial work. For a commercial license, [open an issue](https://github.com/am17jx/ai-agent-lab/issues).

The parts that come from the original project, and versions up to commit `e2c3ed3`, remain under [ISC](LICENSE-ISC).

This is an independent project, not made by or affiliated with Anthropic or OpenAI. Claude and Claude Code are products of Anthropic, Codex is a product of OpenAI, and using them is subject to their terms.
