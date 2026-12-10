import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const source = readFileSync(new URL('../platform.mjs', import.meta.url), 'utf8').replace(/^import .*;\s*$/gm, '').replace(/^export /gm, '');
function platform(os, root = false) {
  const calls = [], writes = [], p = os === 'win32' ? path.win32 : path.posix;
  const context = vm.createContext({
    process: { platform: os, getuid: () => root ? 0 : 501, execPath: os === 'win32' ? 'C:\\Node\\node.exe' : '/usr/bin/node', env: { USER: 'test' } },
    homedir: () => os === 'win32' ? 'C:\\Users\\test' : '/home/test', dirname: p.dirname, join: p.join, Buffer,
    existsSync: () => false, mkdirSync: () => {}, readdirSync: () => [], readFileSync: () => '', rmSync: () => {},
    writeFileSync: (file, text) => writes.push({ file, text }), execFileSync: (command, args) => { calls.push({ command, args }); return ''; },
  });
  vm.runInContext(source, context);
  return { calls, writes, install: () => vm.runInContext("installService({ name: 'aru-companion-fusion', description: 'Aru fusion', script: '/safe/service-entry.mjs', logFile: '/safe/service.log' })", context) };
}
for (const [os, root] of [['darwin', false], ['linux', false], ['linux', true], ['win32', false]]) {
  test('service adapter preserves ' + os + (root ? ' system' : ' user') + ' startup without real installation', () => {
    const p = platform(os, root); p.install();
    const commands = JSON.stringify(p.calls); assert.match(commands, /aru-companion-fusion/);
    if (os === 'darwin') { assert.match(commands, /bootstrap/); assert.match(p.writes[0].text, /service-entry.mjs/); }
    else if (os === 'linux') { assert.match(commands, /enable/); assert.equal(p.writes[0].file.includes('/etc/systemd'), root); }
    else { assert.match(commands, /Register-ScheduledTask/); assert.match(commands, /AtLogOn/); }
  });
}
