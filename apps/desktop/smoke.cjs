// Starts the unpacked app with FABRIC_SMOKE=1 and checks it loaded the web app with the Windows bridge.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const exe = process.argv[2] || path.join(__dirname, 'release', 'win-unpacked', 'FabricBooks.exe');
const r = spawnSync(exe, [], { env: { ...process.env, FABRIC_SMOKE: '1' }, encoding: 'utf8', timeout: 90_000 });
const out = `${r.stdout}\n${r.stderr}`;
const line = out.split('\n').find((l) => l.startsWith('SMOKE '));
if (!line) { console.error('Smoke test failed:\n' + out + (r.error ? String(r.error) : '')); process.exit(1); }
const info = JSON.parse(line.slice(6));
if (info.bridge !== 'object' || !/FabricBooks/.test(info.text)) { console.error('Unexpected page state', info); process.exit(1); }
console.log('Desktop smoke test passed', info);
