import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('same-origin proxy sets HttpOnly cookie, strips browser tokens and blocks cross-origin mutations', { timeout: 30000 }, async t => {
  const requests = [];
  const upstream = createServer((req, res) => {
    requests.push({ path: req.url, authorization: req.headers.authorization });
    req.resume();
    res.setHeader('Content-Type', 'application/json');
    const data = req.url === '/api/auth/login' ? { token: 'isolated-test-session', user: { id: 'test' } } : { id: 'test' };
    res.end(JSON.stringify({ success: true, data }));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const port = 3227;
  const origin = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
    stdio: 'ignore',
    env: { ...process.env, BACKEND_API_URL: 'http://127.0.0.1:' + upstream.address().port + '/api' },
  });
  t.after(() => child.kill());
  for (let i = 0; i < 60; i++) {
    try { await fetch(origin + '/api/backend/invalid'); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  const call = (path, opts = {}) => fetch(origin + '/api/backend' + path, opts);
  const cross = await call('/auth/login', { method: 'POST', headers: { origin: 'https://hostile.invalid' }, body: '{}' });
  assert.equal(cross.status, 403);
  assert.equal(requests.length, 0);
  const login = await call('/auth/login', { method: 'POST', headers: { origin, 'content-type': 'application/json', authorization: 'Bearer untrusted' }, body: '{}' });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).data.token, undefined);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Secure/i);
  assert.match(cookie, /SameSite=lax/i);
  assert.equal(requests[0].authorization, undefined);
  const user = await call('/users/me', { headers: { cookie: cookie.split(';')[0], authorization: 'Bearer browser-forged' } });
  assert.equal(user.status, 200);
  assert.equal(requests[1].authorization, 'Bearer isolated-test-session');
  const denied = await call('/users/me', { method: 'DELETE', headers: { cookie: cookie.split(';')[0] } });
  assert.equal(denied.status, 403);
  assert.equal(requests.length, 2);
  const logout = await call('/auth/logout', { method: 'POST', headers: { origin, cookie: cookie.split(';')[0] } });
  assert.match(logout.headers.get('set-cookie'), /Max-Age=0/i);
});
