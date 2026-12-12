```markdown
# ai-agent-lab

A small learning project for running AI agent workflows with Claude Code.

## What it does

Workflows are defined as JSON files. Each workflow is a chain of steps:

- **agent**: calls Claude through the Claude Code CLI.
- **tool**: runs normal JavaScript code.
- **human_approval**: waits for a person to approve or reject the result.

## Included workflows

- **complaint**: classifies a customer complaint, looks up the order, writes a reply, reviews it, and waits for approval.
- **code-helper**: plans a solution, writes code, reviews it, and waits for approval. The code is shown as text only and is never run.

## Requirements

- Node.js 18 or newer
- Claude Code CLI, logged in, with `claude` available in your PATH

## Run a workflow

```bash
npm install
node index.js complaint '{"complaint": "I was charged twice for order 10234"}'
```

You can approve in the terminal, or stop and decide later:

```bash
node index.js complaint '{"complaint": "..."}' --no-wait
node pending.js
node decide.js <runId> approve --hash <hash>
```

## Server and web UI

```bash
node server.js                      # API on http://127.0.0.1:3000

cd web
npm install
npm run dev                         # UI on http://localhost:5173
```

## Tests

```bash
npm test
```

## Notes

- Order data is fake (`data/orders.json`).
- Run logs are saved in `runs/` and should not be committed.
- This is a learning project. It has no login and no order ownership check, so do not use it with real customer data.
```
