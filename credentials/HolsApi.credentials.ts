import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  Icon,
  INodeProperties,
} from 'n8n-workflow';

// The team's API key from the Hols dashboard (team -> API Keys), sent as
// "Authorization: Bearer <key>". The API is documented in hols/INTEGRATIONS.md
// of the Hols repository; users are sent to https://anesphq.org.
export class HolsApi implements ICredentialType {
  name = 'holsApi';

  displayName = 'Hols API';

  icon: Icon = { light: 'file:hols.svg', dark: 'file:hols.svg' };

  documentationUrl = 'https://anesphq.org';

  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
      description: 'In the Hols dashboard: your team → API Keys → Create API key. The key acts on that team only.',
    },
    {
      displayName: 'Dashboard URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://app.anesphq.org',
      description: 'Change only for a test or staging dashboard',
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: { Authorization: '=Bearer {{$credentials.apiKey}}' },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}/api/v1',
      url: '/me',
    },
  };
}
