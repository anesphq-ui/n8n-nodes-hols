'use strict';

// npm test  (builds, then runs the compiled nodes with a fake n8n context;
// the HTTP calls go to a recorder, no network)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { Hols } = require('../dist/nodes/Hols/Hols.node.js');
const { HolsTrigger } = require('../dist/nodes/Hols/HolsTrigger.node.js');
const { HolsApi } = require('../dist/credentials/HolsApi.credentials.js');
const { HOLS_EVENTS, svixProblem } = require('../dist/nodes/Hols/GenericFunctions.js');
const crypto = require('node:crypto');
const SECRET = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';

const W = '11111111-1111-4111-8111-111111111111';
const creds = { apiKey: 'k'.repeat(32), baseUrl: 'https://app.anesphq.org/' };

/** A fake n8n context: parameters, credentials, static data, and an HTTP recorder. */
const context = ({ params = {}, items = [{ json: {} }], replies = [], body, staticData = {}, webhookUrl, headers = {}, rawBody } = {}) => {
  const calls = [];
  const response = { code: null, body: null };
  const ctx = {
    calls,
    staticData,
    getInputData: () => items,
    getNodeParameter: (name, _i, fallback) => {
      const v = typeof params === 'function' ? params(name, _i) : params[name];
      return v === undefined ? (typeof _i === 'string' || typeof _i === 'object' ? _i : fallback) : v;
    },
    getCredentials: async (name) => {
      assert.equal(name, 'holsApi');
      return creds;
    },
    getNode: () => ({ name: 'Hols', type: 'n8n-nodes-hols.hols', typeVersion: 1, parameters: {} }),
    getWorkflow: () => ({ name: 'Support' }),
    getWorkflowStaticData: () => staticData,
    getNodeWebhookUrl: () => webhookUrl,
    getBodyData: () => body,
    getHeaderData: () => headers,
    getRequestObject: () => ({ rawBody: rawBody === undefined ? undefined : Buffer.from(rawBody) }),
    getResponseObject: () => ({ status: (c) => ({ json: (b) => { response.code = c; response.body = b; } }) }),
    response,
    continueOnFail: () => false,
    helpers: {
      returnJsonArray: (list) => list.map((json) => ({ json })),
      httpRequestWithAuthentication: async function (credName, req) {
        assert.equal(credName, 'holsApi');
        calls.push(req);
        const r = replies.shift();
        assert.ok(r, `unexpected call ${req.method} ${req.url}`);
        if (r.status >= 400) {
          throw Object.assign(new Error(`Request failed with status code ${r.status}`), {
            httpCode: String(r.status),
            response: { status: r.status, body: r.body },
          });
        }
        return r.body;
      },
    },
  };
  return ctx;
};

test('package.json declares the built files; the icon is shipped', () => {
  const pkg = require('../package.json');
  assert.ok(pkg.keywords.includes('n8n-community-node-package'));
  for (const f of [...pkg.n8n.credentials, ...pkg.n8n.nodes]) assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f);
  for (const f of ['dist/nodes/Hols/hols.svg', 'dist/credentials/hols.svg']) assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f);
});

test('events are the Hols event types', () => {
  // The event types of the Hols API (POST /api/v1/hooks accepts exactly these).
  const list = ['conversation.started', 'conversation.handoff', 'conversation.released', 'message.created', 'question.unanswered'];
  assert.deepEqual(HOLS_EVENTS.map((e) => e.value).sort(), [...list].sort());
});

test('credential: bearer header and a test call to /me', () => {
  const c = new HolsApi();
  assert.equal(c.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
  assert.equal(c.test.request.url, '/me');
  assert.ok(c.properties.find((p) => p.name === 'apiKey').typeOptions.password);
});

test('reply, with ids encoded and the base URL trimmed', async () => {
  const ctx = context({
    params: { resource: 'conversation', operation: 'reply', widgetId: W, conversationId: 'a/../b', text: 'Po.' },
    replies: [{ body: { data: { sent: true } } }],
  });
  const [[out]] = await new Hols().execute.call(ctx);
  assert.deepEqual(out.json, { sent: true, conversationId: 'a/../b' });
  assert.equal(ctx.calls[0].method, 'POST');
  assert.equal(ctx.calls[0].url, `https://app.anesphq.org/api/v1/widgets/${W}/conversations/a%2F..%2Fb/reply`);
  assert.deepEqual(ctx.calls[0].body, { text: 'Po.' });
});

test('get many conversations: one item each, status only when chosen', async () => {
  const ctx = context({
    params: { resource: 'conversation', operation: 'getAll', widgetId: W, status: '', limit: 5 },
    replies: [{ body: { data: [{ id: 'c1' }, { id: 'c2' }] } }],
  });
  const [out] = await new Hols().execute.call(ctx);
  assert.deepEqual(out.map((o) => o.json.id), ['c1', 'c2']);
  assert.deepEqual(ctx.calls[0].qs, { limit: 5 });
});

test('add FAQ: wordings split on commas', async () => {
  const ctx = context({
    params: { resource: 'faq', operation: 'create', widgetId: W, question: 'Parking?', answer: 'Po.', synonyms: 'parkim, parking , ' },
    replies: [{ body: { data: { question: 'Parking?' } } }],
  });
  await new Hols().execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { question: 'Parking?', answer: 'Po.', synonyms: ['parkim', 'parking'] });
});

test('mark handled: ids from text or an array; none is an error', async () => {
  const ctx = context({
    params: { resource: 'unansweredQuestion', operation: 'resolve', widgetId: W, ids: ['m1', ' m2 '] },
    replies: [{ body: { data: { resolved: 2 } } }],
  });
  const [[out]] = await new Hols().execute.call(ctx);
  assert.equal(out.json.resolved, 2);
  assert.deepEqual(ctx.calls[0].body, { ids: ['m1', 'm2'] });
  const empty = context({ params: { resource: 'unansweredQuestion', operation: 'resolve', widgetId: W, ids: ' , ' } });
  await assert.rejects(new Hols().execute.call(empty), /at least one message ID/);
});

test('API errors carry Hols’ message', async () => {
  const ctx = context({
    params: { resource: 'faq', operation: 'create', widgetId: W, question: 'Q', answer: 'A', synonyms: '' },
    replies: [{ status: 409, body: { error: { message: 'The widget already has 50 FAQs' } } }],
  });
  await assert.rejects(new Hols().execute.call(ctx), /already has 50 FAQs/);
});

test('widget dropdown', async () => {
  const ctx = context({ replies: [{ body: { data: [{ id: W, name: 'Furra' }] } }] });
  const opts = await new Hols().methods.loadOptions.getWidgets.call(ctx);
  assert.deepEqual(opts, [{ name: 'Furra', value: W }]);
});

test('trigger: create, check, delete the hook', async () => {
  const t = new HolsTrigger();
  const m = t.webhookMethods.default;
  const url = 'https://n8n.example.com/webhook/abc/webhook';
  const staticData = {};
  const params = { events: ['conversation.handoff', 'question.unanswered'] };

  let ctx = context({ params, staticData, webhookUrl: url, replies: [{ body: { data: { id: 'ep_1abc', secret: SECRET } } }] });
  assert.equal(await m.checkExists.call(ctx), false, 'no hook yet');
  assert.equal(await m.create.call(ctx), true);
  assert.equal(staticData.hookSecret, SECRET);
  assert.deepEqual(ctx.calls[0].body, { url, events: params.events, label: 'n8n: Support' });
  assert.equal(staticData.hookId, 'ep_1abc');

  ctx = context({
    params,
    staticData,
    webhookUrl: url,
    replies: [{ body: { data: [{ id: 'ep_1abc', url, events: ['question.unanswered', 'conversation.handoff'] }] } }],
  });
  assert.equal(await m.checkExists.call(ctx), true);

  // A hook kept from before secrets were stored: its secret is fetched once.
  delete staticData.hookSecret;
  ctx = context({
    params,
    staticData,
    webhookUrl: url,
    replies: [{ body: { data: [{ id: 'ep_1abc', url, events: params.events }] } }, { body: { data: { id: 'ep_1abc', secret: SECRET } } }],
  });
  assert.equal(await m.checkExists.call(ctx), true);
  assert.equal(ctx.calls[1].url, 'https://app.anesphq.org/api/v1/hooks/ep_1abc');
  assert.equal(staticData.hookSecret, SECRET);

  // Events changed: the old hook is removed and a new one will be made.
  ctx = context({
    params: { events: ['message.created'] },
    staticData,
    webhookUrl: url,
    replies: [{ body: { data: [{ id: 'ep_1abc', url, events: params.events }] } }, { body: { data: { deleted: true } } }],
  });
  assert.equal(await m.checkExists.call(ctx), false);
  assert.equal(ctx.calls[1].method, 'DELETE');
  assert.equal(staticData.hookId, undefined);

  staticData.hookId = 'ep_2abc';
  ctx = context({ staticData, replies: [{ status: 404, body: { error: { message: 'Hook not found' } } }] });
  assert.equal(await m.delete.call(ctx), true, 'already deleted in the dashboard');
  assert.equal(ctx.calls[0].url, 'https://app.anesphq.org/api/v1/hooks/ep_2abc');
  assert.equal(staticData.hookId, undefined);
  assert.equal(staticData.hookSecret, undefined);
});

/** A delivery as Svix sends it. */
const signed = (body, { secret = SECRET, ts = Math.floor(Date.now() / 1000), tamper = false } = {}) => {
  const raw = JSON.stringify(body);
  const sig = crypto.createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`msg_1.${ts}.${raw}`).digest('base64');
  return {
    body,
    rawBody: tamper ? raw.replace('asked', 'askex') : raw,
    headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}` },
    staticData: { hookId: 'ep_1abc', hookSecret: SECRET },
  };
};

test('signature: Svix’s published test vector', () => {
  const headers = {
    'svix-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
    'svix-timestamp': '1614265330',
    'svix-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
  };
  assert.equal(svixProblem(SECRET, headers, '{"test": 2432232314}', 1614265330), null);
  assert.equal(svixProblem(SECRET, headers, '{"test": 2432232314} ', 1614265330), 'signature does not match');
  assert.equal(svixProblem(SECRET, headers, '{"test": 2432232314}', 1614265330 - 301), 'timestamp too old or in the future');
});

test('trigger: unsigned, tampered, old or foreign deliveries get 401 and start nothing', async () => {
  const t = new HolsTrigger();
  const body = { id: 'evt_1', event: 'conversation.handoff', data: { widgetId: W, reason: 'asked' } };
  const cases = [
    [{ body, rawBody: JSON.stringify(body), headers: {}, staticData: { hookSecret: SECRET } }, /missing Svix/],
    [signed(body, { tamper: true }), /does not match/],
    [signed(body, { ts: Math.floor(Date.now() / 1000) - 600 }), /too old/],
    [{ ...signed(body), staticData: {} }, /no signing secret/],
    [{ ...signed(body), rawBody: undefined }, /no raw body/],
  ];
  for (const [opts, re] of cases) {
    const ctx = context({ params: { widgetId: '' }, ...opts });
    const r = await t.webhook.call(ctx);
    assert.deepEqual(r, { noWebhookResponse: true });
    assert.equal(ctx.response.code, 401);
    assert.match(ctx.response.body.error.message, re);
  }
});

test('trigger: a delivery becomes one flat item; other widgets are ignored', async () => {
  const t = new HolsTrigger();
  const body = { id: 'evt_1', event: 'conversation.handoff', data: { widgetId: W, conversationId: 'c1', reason: 'asked' } };
  let r = await t.webhook.call(context({ params: { widgetId: '' }, ...signed(body) }));
  assert.deepEqual(r.workflowData[0][0].json, { id: 'evt_1', event: 'conversation.handoff', widgetId: W, conversationId: 'c1', reason: 'asked' });
  r = await t.webhook.call(context({ params: { widgetId: 'other' }, ...signed(body) }));
  assert.equal(r.workflowData, undefined);
});

test('API errors from n8n-core (NodeApiError with Hols’ message in the description)', async () => {
  const { NodeApiError } = require('n8n-workflow');
  const node = { name: 'Hols', type: 'n8n-nodes-hols.hols', typeVersion: 1, parameters: {} };
  const ctx = context({
    params: { resource: 'conversation', operation: 'reply', widgetId: W, conversationId: 'conv-nope-01', text: 'x' },
  });
  ctx.helpers.httpRequestWithAuthentication = async () => {
    throw new NodeApiError(node, { message: 'Request failed with status code 404' }, {
      httpCode: '404',
      description: 'Widget or conversation not found',
    });
  };
  await assert.rejects(new Hols().execute.call(ctx), (e) => {
    assert.equal(e.message, 'Widget or conversation not found');
    assert.equal(e.httpCode, '404');
    return true;
  });
});
