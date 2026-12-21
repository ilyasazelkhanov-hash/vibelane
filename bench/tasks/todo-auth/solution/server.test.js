import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';

test('server answers', async () => {
  const app = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const line = await new Promise((r) => app.stdout.once('data', (d) => r(String(d))));
  const port = /:(\d+)/.exec(line)[1];
  const res = await fetch(`http://127.0.0.1:${port}/api/todos`);
  assert.equal(res.status, 401);
  app.kill();
});
