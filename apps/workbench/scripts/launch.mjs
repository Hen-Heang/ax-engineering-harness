// Starts the workbench on the loopback interface with a fresh access secret.
//
// The secret lives only in this process tree's environment and in the link printed
// below. Opening the link exchanges it for a cookie; a restarted workbench has a new
// secret, so an old link or cookie stops working. Nothing here opens a browser,
// writes a file, or binds anything other than 127.0.0.1.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'start') {
  console.error('Usage: node scripts/launch.mjs <dev|start>');
  process.exit(2);
}

const port = Number(process.env.AX_WORKBENCH_PORT ?? 4317);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('AX_WORKBENCH_PORT must be an integer between 1024 and 65535.');
  process.exit(2);
}

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const nextBin = createRequire(join(appRoot, 'package.json')).resolve('next/dist/bin/next');
const token = randomBytes(32).toString('hex');

const child = spawn(process.execPath, [nextBin, mode, '--hostname', '127.0.0.1', '--port', String(port)], {
  cwd: appRoot,
  stdio: 'inherit',
  env: { ...process.env, AX_WORKBENCH_TOKEN: token, NEXT_TELEMETRY_DISABLED: '1' },
});

console.log(`\nAX Workbench (${mode}) — open this link to unlock it for this run:\n\n  http://127.0.0.1:${port}/unlock?token=${token}\n`);

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code ?? 0));
