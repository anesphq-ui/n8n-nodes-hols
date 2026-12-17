import type {
  IDataObject,
  IHookFunctions,
  INodeType,
  INodeTypeDescription,
  IWebhookFunctions,
  IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { HOLS_EVENTS, getWidgets, holsApiRequest, seg, svixProblem } from './GenericFunctions';

// Starts the workflow on Hols events. Activating the workflow subscribes
// n8n's webhook URL with POST /api/v1/hooks (it also shows in the dashboard
// under Team -> Webhooks); deactivating it deletes the hook.
export class HolsTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Hols Trigger',
    name: 'holsTrigger',
    icon: { light: 'file:hols.svg', dark: 'file:hols.svg' },
    group: ['trigger'],
    version: 1,
    subtitle: '={{$parameter["events"].join(", ")}}',
    description: 'Starts the workflow when something happens in your Hols conversations',
    defaults: { name: 'Hols Trigger' },
    inputs: [],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: 'holsApi', required: true }],
    webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
    properties: [
      {
        displayName: 'Events',
        name: 'events',
        type: 'multiOptions',
        options: HOLS_EVENTS,
        required: true,
        default: ['conversation.handoff'],
      },
      {
        displayName: 'Widget Name or ID',
        name: 'widgetId',
        type: 'options',
        typeOptions: { loadOptionsMethod: 'getWidgets' },
        default: '',
        description:
          'Only events of this widget; leave empty for all widgets. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
      },
    ],
  };

  methods = { loadOptions: { getWidgets } };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (!data.hookId) return false;
        const hooks = (await holsApiRequest.call(this, 'GET', '/hooks')) as IDataObject[];
        const url = this.getNodeWebhookUrl('default');
        const events = [...(this.getNodeParameter('events') as string[])].sort();
        const same = (hooks || []).find(
          (h) =>
            h.id === data.hookId &&
            h.url === url &&
            JSON.stringify([...((h.events as string[]) || [])].sort()) === JSON.stringify(events),
        );
        if (same) {
          // A hook made before secrets were kept: fetch its secret once.
          if (!data.hookSecret) {
            const hook = await holsApiRequest.call(this, 'GET', `/hooks/${seg(data.hookId)}`);
            data.hookSecret = hook?.secret;
          }
          return true;
        }
        // Changed events or gone: make a new one (create runs next).
        if ((hooks || []).some((h) => h.id === data.hookId)) {
          await holsApiRequest.call(this, 'DELETE', `/hooks/${seg(data.hookId)}`);
        }
        delete data.hookId;
        delete data.hookSecret;
        return false;
      },
      async create(this: IHookFunctions): Promise<boolean> {
        const hook = await holsApiRequest.call(this, 'POST', '/hooks', {
          url: this.getNodeWebhookUrl('default'),
          events: this.getNodeParameter('events') as string[],
          label: `n8n: ${this.getWorkflow().name ?? 'workflow'}`.slice(0, 100),
        });
        if (!hook?.id) return false;
        const data = this.getWorkflowStaticData('node');
        data.hookId = hook.id;
        // Every delivery is checked against it (svix-signature).
        data.hookSecret = hook.secret;
        return true;
      },
      async delete(this: IHookFunctions): Promise<boolean> {
        const data = this.getWorkflowStaticData('node');
        if (data.hookId) {
          try {
            await holsApiRequest.call(this, 'DELETE', `/hooks/${seg(data.hookId)}`);
          } catch (error) {
            // Already deleted in the dashboard: nothing left to remove.
            if ((error as { httpCode?: string }).httpCode !== '404') return false;
          }
          delete data.hookId;
          delete data.hookSecret;
        }
        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    // Only deliveries signed by Hols (Svix) with this hook's secret.
    const req = this.getRequestObject() as unknown as { rawBody?: Buffer | string };
    const raw = req.rawBody === undefined ? undefined : req.rawBody.toString();
    const problem = svixProblem(
      this.getWorkflowStaticData('node').hookSecret,
      this.getHeaderData() as Record<string, unknown>,
      raw,
    );
    if (problem) {
      this.getResponseObject().status(401).json({ error: { message: `Not a delivery from Hols: ${problem}` } });
      return { noWebhookResponse: true };
    }
    const body = this.getBodyData() as IDataObject;
    const data = (body.data as IDataObject) || {};
    const widgetId = this.getNodeParameter('widgetId', '') as string;
    if (widgetId && data.widgetId !== widgetId) {
      return { webhookResponse: 'ignored' };
    }
    return {
      workflowData: [this.helpers.returnJsonArray([{ id: body.id, event: body.event, ...data }])],
    };
  }
}
