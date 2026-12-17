import type {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { getWidgets, holsApiRequest, seg } from './GenericFunctions';

// Actions on the Hols API (hols/INTEGRATIONS.md). Every item runs once.
export class Hols implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Hols',
    name: 'hols',
    icon: { light: 'file:hols.svg', dark: 'file:hols.svg' },
    group: ['output'],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: 'Reply to Hols conversations, give them back to Hols, manage FAQs and unanswered questions',
    defaults: { name: 'Hols' },
    usableAsTool: true,
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: 'holsApi', required: true }],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          { name: 'Conversation', value: 'conversation' },
          { name: 'FAQ', value: 'faq' },
          { name: 'Unanswered Question', value: 'unansweredQuestion' },
          { name: 'Widget', value: 'widget' },
        ],
        default: 'conversation',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['conversation'] } },
        options: [
          { name: 'Get Many', value: 'getAll', action: 'Get many conversations', description: 'Recent conversations, those with a person first' },
          { name: 'Reply', value: 'reply', action: 'Reply to a conversation', description: 'Send a reply as the team (also on WhatsApp, Instagram ...)' },
          { name: 'Give Back to Hols', value: 'release', action: 'Give a conversation back to hols', description: 'Hols answers the conversation again' },
        ],
        default: 'reply',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['faq'] } },
        options: [
          { name: 'Create', value: 'create', action: 'Add an FAQ', description: 'Add a question and its answer; Hols answers it from now on' },
          { name: 'Get Many', value: 'getAll', action: 'Get many frequently asked questions' },
        ],
        default: 'create',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['unansweredQuestion'] } },
        options: [
          { name: 'Get Many', value: 'getAll', action: 'Get many unanswered questions', description: 'Questions Hols could not answer, the same question grouped' },
          { name: 'Mark as Handled', value: 'resolve', action: 'Mark unanswered questions as handled', description: 'Remove them from the dashboard’s list' },
        ],
        default: 'getAll',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['widget'] } },
        options: [{ name: 'Get Many', value: 'getAll', action: 'Get many widgets' }],
        default: 'getAll',
      },
      {
        displayName: 'Widget Name or ID',
        name: 'widgetId',
        type: 'options',
        typeOptions: { loadOptionsMethod: 'getWidgets' },
        required: true,
        default: '',
        displayOptions: { hide: { resource: ['widget'] } },
        description:
          'The Hols chat widget. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
      },
      {
        displayName: 'Conversation ID',
        name: 'conversationId',
        type: 'string',
        required: true,
        default: '',
        displayOptions: { show: { resource: ['conversation'], operation: ['reply', 'release'] } },
        description: 'The conversationId of a Hols Trigger event',
      },
      {
        displayName: 'Text',
        name: 'text',
        type: 'string',
        typeOptions: { rows: 3 },
        required: true,
        default: '',
        displayOptions: { show: { resource: ['conversation'], operation: ['reply'] } },
        description: 'At most 2,000 characters. A person keeps the conversation until it is given back to Hols.',
      },
      {
        displayName: 'Status',
        name: 'status',
        type: 'options',
        default: '',
        displayOptions: { show: { resource: ['conversation'], operation: ['getAll'] } },
        options: [
          { name: 'Any', value: '' },
          { name: 'A Person Has It', value: 'human' },
          { name: 'Hols Answers', value: 'bot' },
          { name: 'Waiting for a Person', value: 'waiting' },
        ],
      },
      {
        displayName: 'Limit',
        name: 'limit',
        type: 'number',
        typeOptions: { minValue: 1 },
        default: 50,
        displayOptions: { show: { resource: ['conversation'], operation: ['getAll'] } },
        description: 'Max number of results to return',
      },
      {
        displayName: 'Question',
        name: 'question',
        type: 'string',
        required: true,
        default: '',
        displayOptions: { show: { resource: ['faq'], operation: ['create'] } },
        description: 'At most 300 characters',
      },
      {
        displayName: 'Answer',
        name: 'answer',
        type: 'string',
        typeOptions: { rows: 3 },
        required: true,
        default: '',
        displayOptions: { show: { resource: ['faq'], operation: ['create'] } },
        description: 'At most 2,000 characters',
      },
      {
        displayName: 'Other Wordings',
        name: 'synonyms',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['faq'], operation: ['create'] } },
        description: 'Other ways people ask the same question, separated by commas (at most 10)',
      },
      {
        displayName: 'Message IDs',
        name: 'ids',
        type: 'string',
        required: true,
        default: '',
        displayOptions: { show: { resource: ['unansweredQuestion'], operation: ['resolve'] } },
        description:
          'The messageId of "Unanswered Question" events, or the IDs of "Get Many" (comma-separated, or an array in an expression)',
      },
    ],
  };

  methods = { loadOptions: { getWidgets } };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const out: INodeExecutionData[] = [];

    for (let i = 0; i < items.length; i++) {
      try {
        const resource = this.getNodeParameter('resource', i) as string;
        const operation = this.getNodeParameter('operation', i) as string;
        const w = resource === 'widget' ? '' : seg(this.getNodeParameter('widgetId', i));
        let result: IDataObject | IDataObject[];

        if (resource === 'widget') {
          result = await holsApiRequest.call(this, 'GET', '/widgets');
        } else if (resource === 'conversation' && operation === 'getAll') {
          const qs: IDataObject = { limit: this.getNodeParameter('limit', i) };
          const status = this.getNodeParameter('status', i) as string;
          if (status) qs.status = status;
          result = await holsApiRequest.call(this, 'GET', `/widgets/${w}/conversations`, undefined, qs);
        } else if (resource === 'conversation') {
          const c = seg(this.getNodeParameter('conversationId', i));
          const body = operation === 'reply' ? { text: this.getNodeParameter('text', i) as string } : {};
          const data = await holsApiRequest.call(this, 'POST', `/widgets/${w}/conversations/${c}/${operation === 'reply' ? 'reply' : 'release'}`, body);
          result = { ...data, conversationId: this.getNodeParameter('conversationId', i) as string };
        } else if (resource === 'faq' && operation === 'create') {
          const synonyms = String(this.getNodeParameter('synonyms', i) || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          result = await holsApiRequest.call(this, 'POST', `/widgets/${w}/faqs`, {
            question: this.getNodeParameter('question', i) as string,
            answer: this.getNodeParameter('answer', i) as string,
            synonyms,
          });
        } else if (resource === 'faq') {
          result = await holsApiRequest.call(this, 'GET', `/widgets/${w}/faqs`);
        } else if (operation === 'resolve') {
          const raw = this.getNodeParameter('ids', i) as string | string[];
          const ids = (Array.isArray(raw) ? raw : String(raw).split(',')).map((s) => String(s).trim()).filter(Boolean);
          if (ids.length === 0) throw new NodeOperationError(this.getNode(), 'Give at least one message ID', { itemIndex: i });
          result = await holsApiRequest.call(this, 'POST', `/widgets/${w}/unanswered`, { ids });
        } else {
          result = await holsApiRequest.call(this, 'GET', `/widgets/${w}/unanswered`);
        }

        const list = Array.isArray(result) ? result : [result];
        out.push(...list.map((json) => ({ json, pairedItem: { item: i } })));
      } catch (error) {
        if (this.continueOnFail()) {
          out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
          continue;
        }
        // Hols API errors are NodeApiError already; anything else gets the item's context.
        throw error instanceof NodeApiError || error instanceof NodeOperationError
          ? error
          : new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
      }
    }
    return [out];
  }
}
