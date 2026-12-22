const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('salva e restaura arquivos no Windows quando ReplaceFile falha', { skip: process.platform !== 'win32' }, () => {
  const script = path.join(__dirname, 'arrecadacao-save.test.ps1');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout || result.error?.message);
});
