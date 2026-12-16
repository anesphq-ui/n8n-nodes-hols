import { createHmac, timingSafeEqual } from 'crypto';
import type {
  IDataObject,
  IExecuteFunctions,
  IHookFunctions,
  IHttpRequestMethods,
  ILoadOptionsFunctions,
  INodePropertyOptions,
  IWebhookFunctions,
  JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

type Ctx = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions | IWebhookFunctions;

/** The Hols event types (same list as the dashboard's lib/integrations.ts). */
export const HOLS_EVENTS: INodePropertyOptions[] = [
  {
    name: 'Conversation Needs a Person',
    value: 'conversation.handoff',
    description: 'The visitor asked for a person, or Hols could not answer',
  },
  { name: 'Unanswered Question', value: 'question.unanswered', description: 'Hols could not answer a question' },
  { name: 'New Conversation', value: 'conversation.started', description: 'A visitor started a conversation' },
  {
    name: 'New Message',
    value: 'message.created',
    description: 'A visitor question with Hols’ answer, or a reply from the team',
  },
  {
    name: 'Conversation Given Back to Hols',
    value: 'conversation.released',
    description: 'The team gave the conversation back to Hols',
  },
];

/** A path segment from user input, encoded so it stays one segment. */
export const seg = (v: unknown): string => encodeURIComponent(String(v ?? ''));

/**
 * One call to the Hols API (/api/v1) with the credential; returns its
 * "data". Errors carry Hols' own message.
 */
export async function holsApiRequest(
  this: Ctx,
  method: IHttpRequestMethods,
  path: string,
  body?: IDataObject,
  qs?: IDataObject,
): Promise<any> {
  const credentials = await this.getCredentials('holsApi');
  const root = String(credentials.baseUrl || 'https://app.anesphq.org').replace(/\/+$/, '');
  try {
    const response = (await this.helpers.httpRequestWithAuthentication.call(this, 'holsApi', {
      method,
      url: `${root}/api/v1${path}`,
      body,
      qs,
      json: true,
    })) as IDataObject;
    return response?.data;
  } catch (error) {
    const e = error as JsonObject;
    const err = new NodeApiError(this.getNode(), e);
    // Hols answers { error: { message } }; n8n puts that in the description
    // and a generic text in the message. Show Hols' message first.
    const fromBody = holsMessageOf(e);
    const message = fromBody ?? (typeof err.description === 'string' ? err.description : undefined);
    if (message) err.message = message;
    throw err;
  }
}

const holsMessageOf = (e: JsonObject): string | undefined => {
  const candidates = [
    (e.response as IDataObject | undefined)?.body,
    (e.response as IDataObject | undefined)?.data,
    ((e.cause as IDataObject | undefined)?.response as IDataObject | undefined)?.data,
    e.error,
  ];
  for (const c of candidates) {
    const msg = ((c as IDataObject | undefined)?.error as IDataObject | undefined)?.message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return undefined;
};

/** The "Widget" dropdown. */
export async function getWidgets(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
  const widgets = (await holsApiRequest.call(this, 'GET', '/widgets')) as IDataObject[];
  return (widgets || []).map((w) => ({ name: String(w.name), value: String(w.id) }));
}

// ---------------------------------------------------------------------------
// Svix's webhook signature (https://docs.svix.com/receiving/verifying-payloads/how-manual):
// base64 HMAC-SHA256 of "<svix-id>.<svix-timestamp>.<raw body>" with the
// secret after "whsec_", in "svix-signature" as "v1,<sig>" (several may be
// listed, space-separated). Deliveries more than 5 minutes off are refused,
// so a captured delivery cannot be replayed later.
// ---------------------------------------------------------------------------
const TOLERANCE_SECONDS = 5 * 60;

/** Why a delivery is refused, or null when it is genuine. */
export const svixProblem = (
  secret: unknown,
  headers: Record<string, unknown>,
  rawBody: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): string | null => {
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) return 'no signing secret for this hook';
  const h: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers || {})) h[k.toLowerCase()] = String(Array.isArray(v) ? v[0] : v);
  const id = h['svix-id'];
  const ts = h['svix-timestamp'];
  const sigs = h['svix-signature'];
  if (!id || !ts || !sigs) return 'missing Svix signature headers';
  if (!/^\d+$/.test(ts) || Math.abs(nowSeconds - Number(ts)) > TOLERANCE_SECONDS) {
    return 'timestamp too old or in the future';
  }
  if (typeof rawBody !== 'string') return 'no raw body';
  const expected = createHmac('sha256', Buffer.from(secret.slice('whsec_'.length), 'base64'))
    .update(`${id}.${ts}.${rawBody}`)
    .digest();
  for (const part of sigs.split(' ')) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    const given = Buffer.from(sig, 'base64');
    if (given.length === expected.length && timingSafeEqual(given, expected)) return null;
  }
  return 'signature does not match';
};
