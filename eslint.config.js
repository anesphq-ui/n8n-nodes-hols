// The rules of n8n's community package scanner (@n8n/scan-community-package
// 1.7.1, buildScanConfig), which gates verified community nodes.
const { n8nCommunityNodesPlugin } = require('@n8n/eslint-plugin-community-nodes');
const n8n = require('eslint-plugin-n8n-nodes-base');
const parser = require('@typescript-eslint/parser');

module.exports = [
  n8nCommunityNodesPlugin.configs.recommended,
  { rules: { 'no-console': 'error' } },
  { plugins: { 'n8n-nodes-base': n8n } },
  { files: ['package.json'], rules: { ...n8n.configs.community.rules } },
  {
    files: ['**/credentials/**/*.ts'],
    rules: {
      ...n8n.configs.credentials.rules,
      'n8n-nodes-base/cred-class-field-documentation-url-miscased': 'off',
      'n8n-nodes-base/cred-class-field-type-options-password-missing': 'off',
    },
  },
  {
    files: ['**/nodes/**/*.ts'],
    rules: {
      ...n8n.configs.nodes.rules,
      'n8n-nodes-base/node-class-description-inputs-wrong-regular-node': 'off',
      'n8n-nodes-base/node-class-description-outputs-wrong': 'off',
      'n8n-nodes-base/node-param-type-options-max-value-present': 'off',
    },
  },
  { files: ['**/*.json'], languageOptions: { parser } },
  { files: ['**/*.ts'], languageOptions: { parser } },
];
