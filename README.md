# n8n-nodes-hols

The Hols community node for [n8n](https://n8n.io): a trigger for Hols
conversation events and actions over the Hols API (`/api/v1`). Hols is
ANESP's AI customer support: [anesphq.org](https://anesphq.org). It talks to
`https://app.anesphq.org` with the team's API key.

| Node | What it does |
| --- | --- |
| **Hols Trigger** | Starts the workflow on the chosen events: conversation needs a person, unanswered question, new conversation, new message, given back to Hols. Optional widget filter. Activating the workflow registers n8n's URL with `POST /api/v1/hooks` (it shows in the dashboard under **Team → Webhooks**); deactivating it deletes the hook. Every delivery is verified with the hook's Svix signing secret; others get 401 and start nothing. |
| **Hols** | Conversation: Get Many, Reply (also on WhatsApp, Instagram ...), Give Back to Hols. FAQ: Create, Get Many. Unanswered Question: Get Many, Mark as Handled. Widget: Get Many. Usable as an AI agent tool. |

Credential **Hols API**: the team's API key (dashboard → team → **API Keys**),
sent as `Authorization: Bearer <key>`; tested with `GET /api/v1/me`. The
dashboard URL can be changed for a test dashboard.

Each event becomes one item: `{ id, event, widgetId, widgetName,
conversationId, channel, contactName, createdAt, ... }` with the fields of
that event (`reason`, `lastQuestion`, `question`, `answer`, `messageId` ...).

## Install

Self-hosted n8n: **Settings → Community Nodes → Install** → `n8n-nodes-hols`.

The Hols API (and so this node) needs a team on the Growth or Scale plan. The
trigger needs n8n reachable over `https://` (`WEBHOOK_URL`).

For development:

```bash
npm ci
npm run build
```
```bash
N8N_CUSTOM_EXTENSIONS="$PWD" n8n start
```

## Test

```bash
npm test     # build + the compiled nodes with a fake n8n context (no network)
npm run lint # n8n's own rules for community nodes
```

## Publish

Raise `version` in `package.json` and push to `main`: the **Publish** workflow
(`.github/workflows/publish.yml`) runs the lint and tests and publishes to npm
with [provenance](https://docs.npmjs.com/generating-provenance-statements),
which n8n requires for verified community nodes. It needs the repository
secret `NPM_TOKEN` (npm granular token, read and write, bypass 2FA).

## License

MIT, see [LICENSE](LICENSE).
