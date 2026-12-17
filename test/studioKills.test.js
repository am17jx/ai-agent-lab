const test = require('node:test');
const assert = require('node:assert/strict');
const { killsByName } = require('../lib/studio/killsByName');
const { createRequest } = require('../lib/studio/requests');

test('الأوامر اللي تسدّ برامج بالاسم تنكشف', () => {
  for (const command of [
    'node a.js; taskkill //F //IM node.exe >/dev/null 2>&1; echo done',
    'taskkill /IM node.exe /F',
    'taskkill.exe -f -im node.exe',
    'sudo killall node',
    'pkill -f vite',
    'npm test && pkill node',
    'Stop-Process -Name node -Force',
    'Get-Process node | Stop-Process',
    'Get-Process | Where-Object Name -eq node | Stop-Process -Force',
    'kill -9 $(pgrep node)',
    'pgrep node | xargs kill',
    "wmic process where name='node.exe' delete",
  ]) assert.equal(killsByName(command), true, command);
});

test('إيقاف عملية برقمها، والأوامر العادية، ما بيها تنبيه', () => {
  for (const command of ['taskkill /PID 1234 /F', 'kill 1234', 'kill %1', 'kill $SERVER_PID', 'Stop-Process -Id 12', 'npm test', 'cat docs/killall.md', 'Get-Process node', undefined]) {
    assert.equal(killsByName(command), false, String(command));
  }
});

test('بطاقة الموافقة تنبّه، وما تعرض «اسمح دائمًا»', () => {
  const ask = (command) => createRequest({
    id: 'r', toolName: 'Bash', input: { command }, root: process.cwd(),
    options: { suggestions: [{ type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash', ruleContent: 'x:*' }] }] },
  }).card;
  const risky = ask('taskkill //F //IM node.exe');
  assert.deepEqual([risky.killsByName, risky.careful, risky.always], [true, true, null]);
  const plain = ask('npm test');
  assert.deepEqual([plain.killsByName, plain.careful, plain.always.rules], [undefined, undefined, ['Bash(x:*)']]);
});
