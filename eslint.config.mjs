import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'index.html', 'server.js']
  },
  firebaseRulesPlugin.configs['flat/recommended']
];
