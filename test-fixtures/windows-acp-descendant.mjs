import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const [mode, markerPath] = process.argv.slice(2);
if (mode === '--descendant') {
  if (!markerPath || !path.isAbsolute(markerPath)) process.exit(2);
  const temporaryPath = `${markerPath}.${process.pid}.tmp`;
  const publish = async ticks => {
    await fs.writeFile(temporaryPath, JSON.stringify({pid: process.pid, ticks}));
    await fs.rename(temporaryPath, markerPath);
  };
  let ticks = 0;
  await publish(ticks);
  // Deliberately remain alive until the containing Job Object terminates this process.
  let update = Promise.resolve();
  setInterval(() => {
    update = update.then(() => publish(++ticks)).catch(() => process.exit(6));
  }, 100);
} else if (mode === '--root') {
  if (!markerPath || !path.isAbsolute(markerPath)) process.exit(2);
  const descendant = spawn(process.execPath, [fileURLToPath(import.meta.url), '--descendant', markerPath], {
    cwd: path.dirname(markerPath),
    env: {...process.env},
    stdio: 'ignore',
    windowsHide: true
  });
  descendant.once('error', error => {
    console.error(`Could not start descendant fixture: ${error.message}`);
    process.exitCode = 3;
  });
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
      if (Number.isSafeInteger(marker.pid) && Number.isSafeInteger(marker.ticks)) process.exit(0);
    } catch {
      if (descendant.exitCode !== null) process.exit(descendant.exitCode || 4);
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  try { descendant.kill(); } catch {}
  console.error('Descendant fixture did not become ready before deadline');
  process.exitCode = 5;
} else {
  console.error('Expected --root or --descendant mode');
  process.exitCode = 2;
}
