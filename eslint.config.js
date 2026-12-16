// n8n's own rules for community nodes (the same plugin n8n's starter uses).
const n8n = require('eslint-plugin-n8n-nodes-base');
const tsParser = require('@typescript-eslint/parser');

module.exports = [
  {
    files: ['package.json'],
    languageOptions: { parser: require('@typescript-eslint/parser'), parserOptions: { extraFileExtensions: ['.json'] } },
    plugins: { 'n8n-nodes-base': n8n },
    rules: n8n.configs.community.rules,
  },
  {
    files: ['credentials/**/*.ts'],
    languageOptions: { parser: tsParser },
    plugins: { 'n8n-nodes-base': n8n },
    rules: {
      ...n8n.configs.credentials.rules,
      // The documentation is our own page, a full URL (the rule is for n8n's docs slugs).
      'n8n-nodes-base/cred-class-field-documentation-url-miscased': 'off',
    },
  },
  {
    files: ['nodes/**/*.ts'],
    languageOptions: { parser: tsParser },
    plugins: { 'n8n-nodes-base': n8n },
    rules: {
      ...n8n.configs.nodes.rules,
      // The icon is the Hols bear, which exists only as a PNG.
      'n8n-nodes-base/node-class-description-icon-not-svg': 'off',
      // NodeConnectionTypes.Main is the current API (n8n-workflow 2); the rules predate it.
      'n8n-nodes-base/node-class-description-inputs-wrong-regular-node': 'off',
      'n8n-nodes-base/node-class-description-outputs-wrong': 'off',
    },
  },
];
