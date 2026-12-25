import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { createServer } from 'vite';

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
const { default: worker } = await vite.ssrLoadModule('/worker/index.ts');
const auth = await vite.ssrLoadModule('/worker/auth.ts');
const oauth = await vite.ssrLoadModule('/worker/githubOAuth.ts');
const { dispatchInquiries, forwardInquiries } = await vite.ssrLoadModule('/worker/contacts.ts');
const { inferPlatform, inferArch, releaseCacheTtlMs, resetReleaseCache } = await vite.ssrLoadModule('/worker/github.ts');
const { usageUsers } = await vite.ssrLoadModule('/worker/cloudAccounts.ts');
const databases = [];
after(async () => { for (const db of databases) db.close(); await vite.close(); });
function database() {
  const sqlite = new DatabaseSync(':memory:');
  databases.push(sqlite);
  for (const file of fs.readdirSync('migrations').filter(file => file.endsWith('.sql')).sort()) sqlite.exec(fs.readFileSync(`migrations/${file}`, 'utf8'));
  const prepare = sql => {
    let parameters = [];
    const statement = () => sqlite.prepare(sql);
    const api = {
      bind(...values) { parameters = values; return api; },
      async first() { return statement().get(...parameters) || null; },
      async all() { return { success: true, results: statement().all(...parameters) }; },
      async run() { const result = statement().run(...parameters); return { success: true, meta: { changes: result.changes } }; },
    };
    return api;
  };
  return { sqlite, prepare, async batch(statements) { sqlite.exec('BEGIN'); try { const results = []; for (const stmt of statements) results.push(await stmt.run()); sqlite.exec('COMMIT'); return results; } catch (error) { sqlite.exec('ROLLBACK'); throw error; } } };
}
function environment() { return { DB: database(), SESSION_SECRET: 'test-session-secret', ASSETS: { fetch: async () => new Response('Not Found', { status: 404 }) } }; }
async function request(path, body, env = environment(), headers = {}) {
  const pending = [];
  const response = await worker.fetch(new Request(`https://visiongo.app${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil(task) { pending.push(task); } });
  await Promise.all(pending);
  return response;
}
async function mockFetch(fn, action) { const original = globalThis.fetch; globalThis.fetch = fn; try { return await action(); } finally { globalThis.fetch = original; } }
const form = () => ({ name: 'Test Engineer', email: 'engineer@example.com', product: 'visionstudio', message: 'Evaluate matching on representative samples.', locale: 'en', source: '/products/visionstudio', submissionId: crypto.randomUUID() });

test('inquiries are durable, retain product and source, and retries do not duplicate rows', async () => {
  const env = environment(); const body = form();
  const first = await request('/api/contact', body, env); assert.equal(first.status, 201);
  const receipt = await first.json();
  const second = await request('/api/contact', body, env); assert.equal(second.status, 201); assert.equal((await second.json()).referenceId, receipt.referenceId);
  const rows = env.DB.sqlite.prepare('SELECT * FROM contact_inquiries').all(); assert.equal(rows.length, 1);
  assert.equal(rows[0].product, 'visionstudio'); assert.equal(rows[0].source, body.source); assert.equal(rows[0].notification_status, 'pending');
});
test('inquiry validation, spam trap and storage failures never create a false customer receipt', async () => {
  assert.equal((await request('/api/contact', { ...form(), email: 'invalid' })).status, 400);
  const env = environment(); assert.equal((await request('/api/contact', { ...form(), websiteUrl: 'bot' }, env)).status, 200);
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) AS n FROM contact_inquiries').get().n, 0);
  assert.equal((await request('/api/contact', form(), { ...env, DB: undefined })).status, 503);
  env.DB.sqlite.exec('DROP TABLE contact_inquiries'); assert.equal((await request('/api/contact', form(), env)).status, 503);
});
test('notification failures stay in the outbox and are retried with an idempotency key', async () => {
  const env = environment(); const receipt = await (await request('/api/contact', form(), env)).json(); env.RESEND_API_KEY = 'test-key';
  const keys = [];
  await mockFetch(async (_url, options) => { keys.push(options.headers['Idempotency-Key']); return new Response('{}', { status: 503 }); }, () => dispatchInquiries(env));
  let row = env.DB.sqlite.prepare('SELECT * FROM contact_inquiries').get(); assert.equal(row.notification_status, 'pending'); assert.equal(row.notification_attempts, 1);
  env.DB.sqlite.exec('UPDATE contact_inquiries SET next_attempt_at = 0');
  await mockFetch(async (_url, options) => { keys.push(options.headers['Idempotency-Key']); return Response.json({ id: 'email-id' }); }, () => dispatchInquiries(env));
  row = env.DB.sqlite.prepare('SELECT * FROM contact_inquiries').get(); assert.equal(row.notification_status, 'sent'); assert.deepEqual(keys, [receipt.referenceId, receipt.referenceId]);
});
test('inquiries are forwarded to VisionCloud with the website service token and retried until accepted', async () => {
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
  const env = environment();
  const receipt = await (await request('/api/contact', { ...form(), company: 'Example Ltd' }, env)).json();
  Object.assign(env, { CLOUD_API_URL: 'https://cloud.example.test', DESKTOP_TOKEN_ISSUER: 'https://visiongo.com.cn',
    DESKTOP_TOKEN_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----` });
  const sent = [];
  await mockFetch(async (url, options) => { sent.push([url, options]); return new Response('{}', { status: 503 }); }, () => forwardInquiries(env));
  let row = env.DB.sqlite.prepare('SELECT * FROM contact_inquiries').get(); assert.equal(row.cloud_status, 'pending'); assert.equal(row.cloud_attempts, 1);
  env.DB.sqlite.exec('UPDATE contact_inquiries SET cloud_next_attempt_at = 0');
  await mockFetch(async (url, options) => { sent.push([url, options]); return Response.json({ inquiry_id: receipt.referenceId, duplicate: false }); }, () => forwardInquiries(env));
  row = env.DB.sqlite.prepare('SELECT * FROM contact_inquiries').get(); assert.equal(row.cloud_status, 'sent');
  assert.equal(sent[1][0], 'https://cloud.example.test/v1/website/inquiries');
  const body = JSON.parse(sent[1][1].body);
  assert.deepEqual([body.inquiry_id, body.edition, body.company, body.email], [receipt.referenceId, 'cn', 'Example Ltd', 'engineer@example.com']);
  const claims = JSON.parse(Buffer.from(sent[1][1].headers.Authorization.split('.')[1], 'base64url').toString());
  assert.deepEqual([claims.sub, claims.tenant_id, claims.role], ['website', 'visiongo-platform', 'website_service']);
  assert.ok(claims.exp - claims.iat <= 300);
  await mockFetch(async () => { throw new Error('must not be called again'); }, () => forwardInquiries(env));
});
test('missing or failing email service reports failure without code disclosure', async () => {
  const env = environment(); const response = await request('/api/auth/email/send-code', { email: 'new@example.com' }, env);
  assert.equal(response.status, 503); assert.equal('devCode' in await response.json(), false);
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) AS n FROM email_verification_codes').get().n, 0);
  env.RESEND_API_KEY = 'test-key';
  await mockFetch(async () => new Response('{}', { status: 500 }), async () => {
    assert.equal((await request('/api/auth/email/send-code', { email: 'other@example.com' }, env)).status, 503);
  });
});
test('verification codes are delivered without disclosure and consumed only once', async () => {
  const env = environment(); env.RESEND_API_KEY = 'test-key';
  await mockFetch(async () => Response.json({ id: 'email-id' }), async () => {
    const response = await request('/api/auth/email/send-code', { email: 'new@example.com' }, env); assert.equal(response.status, 200); assert.equal('devCode' in await response.json(), false);
  });
  const record = env.DB.sqlite.prepare('SELECT * FROM email_verification_codes').get();
  const result = await Promise.all([auth.verifyAndConsumeCode(env, record.email, record.code), auth.verifyAndConsumeCode(env, record.email, record.code)]);
  assert.deepEqual(result, [true, false]);
});
test('database failures do not create ephemeral identities; fake GitHub login is gone', async () => {
  const env = { SESSION_SECRET: 'test-secret' };
  await assert.rejects(auth.getOrCreateUser(env, { sub: 'subject', email: 'user@example.com' }));
  await assert.rejects(auth.getOrCreateGitHubUser(env, { id: 42, login: 'test-user', email: 'user@example.com' }));
  await assert.rejects(auth.registerUserWithEmail(env, 'user@example.com', 'password'));
  assert.equal((await request('/api/auth/github/direct', { email: 'user@example.com' })).status, 404);
});
test('email registration and password login persist the same identity', async () => {
  const env = environment();
  await auth.saveVerificationCode(env, 'user@example.com', '123456');
  const registration = await request('/api/auth/email/register', { email: 'user@example.com', code: '123456', password: 'long-password-1' }, env);
  assert.equal(registration.status, 200); const user = (await registration.json()).user;
  const login = await request('/api/auth/email/login', { email: 'user@example.com', password: 'long-password-1' }, env);
  assert.equal(login.status, 200); assert.equal((await login.json()).user.id, user.id);
  assert.equal((await request('/api/auth/email/login', { email: 'user@example.com', password: 'wrong-password' }, env)).status, 401);
});
test('OAuth state is browser-bound, expires, consumes once and preserves safe desktop query parameters', async () => {
  const env = environment(); const path = '/auth/desktop?challenge=abc&returnUrl=http%3A%2F%2F127.0.0.1%3A3001';
  const flow = await oauth.startGitHubOAuth(env, path);
  assert.equal(await oauth.consumeGitHubOAuth(env, flow.state, 'wrong-cookie'), null);
  const cookies = flow.cookie.split(';')[0];
  const record = await oauth.consumeGitHubOAuth(env, flow.state, cookies); assert.equal(record.return_path, path);
  assert.equal(await oauth.consumeGitHubOAuth(env, flow.state, cookies), null);
  const expired = await oauth.startGitHubOAuth(env, '/my'); env.DB.sqlite.exec('UPDATE github_oauth_states SET expires_at = 0');
  assert.equal(await oauth.consumeGitHubOAuth(env, expired.state, expired.cookie.split(';')[0]), null);
  for (const path of ['//evil.example', '/\\evil.example', 'https://evil.example', '/api/auth/logout']) assert.equal(oauth.safeReturnPath(path), '/my');
});
test('GitHub callback uses PKCE and establishes only a verified persisted identity', async () => {
  const env = environment(); env.GITHUB_CLIENT_ID = 'client'; env.GITHUB_CLIENT_SECRET = 'secret';
  const start = await request('/api/auth/github?returnUrl=/my', undefined, env); const authorization = new URL(start.headers.get('Location'));
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  const state = authorization.searchParams.get('state'); const cookie = start.headers.get('Set-Cookie').split(';')[0];
  await mockFetch(async (url, options) => {
    if (String(url).includes('access_token')) { assert.ok(JSON.parse(options.body).code_verifier); return Response.json({ access_token: 'provider-token' }); }
    if (String(url).endsWith('/emails')) return Response.json([{ email: 'github@example.com', primary: true, verified: true }]);
    return Response.json({ id: 42, login: 'test-user' });
  }, async () => {
    const callback = await request(`/api/auth/github/callback?code=provider-code&state=${state}`, undefined, env, { Cookie: cookie }); assert.equal(callback.status, 302); assert.match(callback.headers.get('Set-Cookie'), /vg_session=/);
    const replay = await request(`/api/auth/github/callback?code=provider-code&state=${state}`, undefined, env, { Cookie: cookie }); assert.match(replay.headers.get('Location'), /github_invalid_state/);
  });
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) AS n FROM users').get().n, 1);
});
const RELEASE_REPO = 'MingzhongShi/VisionAgent-Releases';
const releaseAsset = (id, name, extra = {}) => ({ id, name, size: 100, content_type: 'application/octet-stream', browser_download_url: `https://github.com/${RELEASE_REPO}/releases/download/v6.2.0/${name}`, ...extra });
const githubReleases = () => [
  { tag_name: 'v6.3.0-rc1', name: 'Preview', body: '', published_at: '2026-12-25T00:00:00Z', prerelease: true, draft: false, assets: [releaseAsset(50, 'VisionAgent-Setup-6.3.0-cpu.exe')] },
  { tag_name: 'v6.2.0', name: 'VisionAgent 6.2.0', body: '# Notes', published_at: '2026-12-24T00:00:00Z', prerelease: false, draft: false, assets: [
    releaseAsset(41, 'VisionAgent-Setup-6.2.0-cpu.exe', { digest: `sha256:${'a'.repeat(64)}` }), releaseAsset(42, 'VisionAgent-Setup-6.2.0-cpu.exe.sha256'),
    releaseAsset(43, 'VisionAgent-6.2.0-linux-x86_64-gpu.tar.gz'), releaseAsset(44, 'VisionAgent-inference-cuda12.6-trt10.6.0-linux-x86_64.tar.gz'),
    releaseAsset(45, 'evil.exe', { browser_download_url: 'https://evil.example/evil.exe' }),
  ] },
  { tag_name: 'v6.4.0', name: 'Draft', body: '', published_at: null, prerelease: false, draft: true, assets: [] },
];
test('releases come from the public repository without a token, cached, with old product names answered', async () => {
  resetReleaseCache();
  let calls = 0;
  await mockFetch(async (url, options) => {
    calls++;
    assert.equal(String(url), `https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=30`);
    assert.equal(options.headers.Authorization, undefined);
    return Response.json(githubReleases(), { headers: { ETag: '"e1"' } });
  }, async () => {
    const response = await request('/api/releases'); assert.equal(response.status, 200); const data = await response.json();
    assert.deepEqual(data.releases.map(release => release.version), ['v6.2.0']);
    const [cpu, gpu, inference] = data.releases[0].assets; assert.equal(data.releases[0].assets.length, 3);
    assert.deepEqual([cpu.kind, cpu.variant, cpu.platform, cpu.arch, cpu.digest, cpu.downloadUrl], ['package', 'cpu', 'windows', 'x64', `sha256:${'a'.repeat(64)}`, '/api/download/visionagent/41']);
    assert.match(cpu.checksumUrl, /cpu\.exe\.sha256$/);
    assert.deepEqual([gpu.variant, gpu.platform, inference.kind, inference.platform], ['gpu', 'linux', 'inference', 'linux']);
    const previews = await (await request('/api/releases?includePrereleases=true')).json(); assert.equal(previews.releases.length, 2);
    assert.equal((await request('/api/releases/visionstudio')).status, 200);
    assert.equal((await request('/api/releases/visionagent')).status, 200);
    assert.equal((await request('/api/releases/unknown')).status, 400);
  });
  assert.equal(calls, 1);
});
test('when the API refuses (Cloudflare egress, HTTP 403) the list comes from the public release pages', async () => {
  resetReleaseCache();
  const feed = `<feed><entry><id>tag:github.com,2008:Repository/1/v6.2.0</id><updated>2026-12-24T15:12:17Z</updated>
<link rel="alternate" type="text/html" href="https://github.com/${RELEASE_REPO}/releases/tag/v6.2.0"/><title>VISIONGO v6.2.0</title>
<content type="html">&lt;h1&gt;VISIONGO v6.2.0 发布说明&lt;/h1&gt;&lt;ul&gt;&lt;li&gt;新功能&lt;/li&gt;&lt;/ul&gt;</content></entry></feed>`;
  const row = (name, size, digest) => `<a href="/${RELEASE_REPO}/releases/download/v6.2.0/${name}" rel="nofollow"><span>${name}</span></a>${digest ? `<span>sha256:${digest}</span>` : ''}<span>${size}</span>`;
  const assetsPage = [row('VisionAgent-Setup-6.2.0-cpu.exe', '259 MB', 'b'.repeat(64)), row('VisionAgent-Setup-6.2.0-cpu.exe.sha256', '98 Bytes'),
    row('VisionAgent-6.2.0-linux-x86_64-gpu.tar.gz', '1.44 GB', 'c'.repeat(64))].join('\n');
  const seen = [];
  await mockFetch(async url => {
    seen.push(String(url));
    if (String(url).startsWith('https://api.github.com/')) return new Response('rate limited', { status: 403 });
    if (String(url).endsWith('/releases.atom')) return new Response(feed);
    if (String(url).endsWith('/releases/expanded_assets/v6.2.0')) return new Response(assetsPage);
    return new Response('', { status: 404 });
  }, async () => {
    const response = await request('/api/releases'); assert.equal(response.status, 200); const data = await response.json();
    assert.deepEqual(data.releases.map(release => [release.version, release.name]), [['v6.2.0', 'VISIONGO v6.2.0']]);
    assert.match(data.releases[0].description, /^# VISIONGO v6\.2\.0 发布说明\n+- 新功能$/);
    const [cpu, gpu] = data.releases[0].assets; assert.equal(data.releases[0].assets.length, 2);
    assert.deepEqual([cpu.variant, cpu.platform, cpu.size, cpu.digest], ['cpu', 'windows', 259 * 1024 * 1024, `sha256:${'b'.repeat(64)}`]);
    assert.match(cpu.checksumUrl, /cpu\.exe\.sha256$/);
    assert.equal(gpu.browserUrl, `https://github.com/${RELEASE_REPO}/releases/download/v6.2.0/VisionAgent-6.2.0-linux-x86_64-gpu.tar.gz`);
    const redirect = await request(cpu.downloadUrl); assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get('Location'), cpu.browserUrl);
  });
  assert.ok(seen.some(url => url.endsWith('/releases.atom')));
});
test('release cache TTL guards against bad settings; GitHub failures serve the last good copy', async () => {
  assert.equal(releaseCacheTtlMs({ DOWNLOADS_CACHE_TTL_SEC: 'abc' }), 600000); assert.equal(releaseCacheTtlMs({}), 600000);
  assert.equal(releaseCacheTtlMs({ DOWNLOADS_CACHE_TTL_SEC: '5' }), 60000); assert.equal(releaseCacheTtlMs({ DOWNLOADS_CACHE_TTL_SEC: '1200' }), 1200000);
  resetReleaseCache();
  const env = { ...environment(), DOWNLOADS_CACHE_TTL_SEC: 'not-a-number' };
  await mockFetch(async () => new Response('{}', { status: 403 }), async () => {
    const response = await request('/api/releases', undefined, env); assert.equal(response.status, 503); assert.equal((await response.json()).success, false);
  });
  await mockFetch(async () => Response.json(githubReleases(), { headers: { ETag: '"e1"' } }), async () => {
    assert.equal((await request('/api/releases', undefined, env)).status, 200);
  });
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 11 * 60 * 1000;
    await mockFetch(async () => new Response('{}', { status: 503 }), async () => {
      const response = await request('/api/releases', undefined, env); assert.equal(response.status, 200); assert.equal((await response.json()).stale, true);
    });
    Date.now = () => realNow() + 13 * 60 * 1000;
    await mockFetch(async (_url, options) => { assert.equal(options.headers['If-None-Match'], '"e1"'); return new Response(null, { status: 304 }); }, async () => {
      const data = await (await request('/api/releases', undefined, env)).json(); assert.equal(data.stale, false); assert.equal(data.releases.length, 1);
    });
  } finally { Date.now = realNow; }
});
test('asset inference distinguishes Darwin and does not invent universal architecture', () => {
  assert.equal(inferPlatform('studio-darwin-arm64.tar.gz'), 'macos'); assert.equal(inferPlatform('studio-win-x64.zip'), 'windows'); assert.equal(inferArch('studio-linux.tar.gz'), 'unknown');
});
test('unknown API routes and missing assets return actual 404s', async () => {
  const api = await request('/api/unknown'); assert.equal(api.status, 404); assert.match(api.headers.get('Content-Type'), /json/);
  const asset = await request('/assets/missing.js'); assert.equal(asset.status, 404); assert.doesNotMatch(asset.headers.get('Content-Type'), /html/);
});

test('rate limits and origin checks reject abuse without storing raw addresses', async () => {
  const env = environment();
  const response = await request('/api/contact', form(), env, { Origin: 'https://other.example' }); assert.equal(response.status, 403);
  for (let index = 0; index < 5; index++) assert.equal((await request('/api/contact', form(), env)).status, 201);
  assert.equal((await request('/api/contact', form(), env)).status, 429);
  const rows = env.DB.sqlite.prepare('SELECT key FROM request_limits').all(); assert.ok(rows.length); assert.ok(rows.every(row => !row.key.includes('engineer@example.com')));
});
test('public snapshots, localized articles, download deep links and private routes have correct HTTP semantics', async () => {
  const env = environment();
  env.ASSETS.fetch = async req => {
    const pathname = new URL(req.url).pathname;
    const filename = `dist${pathname}`;
    return fs.existsSync(filename) && fs.statSync(filename).isFile() ? new Response(fs.readFileSync(filename), { headers: { 'Content-Type': 'text/html' } }) : new Response('Not found', { status: 404 });
  };
  for (const pathname of ['/', '/zh', '/resources/getting-started', '/zh/resources/sdk-contracts', '/downloads/visionstudio/v1.0', '/downloads/visionagent/v6.2.0']) assert.equal((await request(pathname, undefined, env)).status, 200, pathname);
  const unknown = await request('/resources/unknown', undefined, env); assert.equal(unknown.status, 404); assert.match(unknown.headers.get('X-Robots-Tag'), /noindex/);
  for (const pathname of ['/my', '/account', '/auth/desktop']) { const response = await request(pathname, undefined, env); assert.equal(response.status, 200); assert.equal(response.headers.get('Cache-Control'), 'no-store'); assert.match(response.headers.get('X-Robots-Tag'), /noindex/); }
  const legacy = await request('/downloads?lang=zh', undefined, env); assert.equal(legacy.status, 301); assert.equal(legacy.headers.get('Location'), 'https://visiongo.app/zh/downloads');
});


test('historical demo identities can no longer use signed sessions', async () => {
  const env = environment();
  env.DB.sqlite.prepare('INSERT INTO users (id, google_sub, github_id, email, created_at, last_login_at, tenant_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run('legacy-demo', 'github:gh_demo_1092834', 'gh_demo_1092834', 'demo@example.com', '2026-10-14', '2026-10-14', 'demo-tenant');
  const session = await auth.createSessionCookie('legacy-demo', 'gh_demo_1092834', env.SESSION_SECRET);
  const response = await request('/api/auth/me', undefined, env, { Cookie: session.cookieHeader.split(';')[0] });
  assert.equal(response.status, 200); assert.equal((await response.json()).user, null);
});


test('Google verification requires the configured audience, verified email and finite future expiry', async () => {
  const valid = { sub: 'subject', email: 'google@example.com', email_verified: true, aud: 'client', exp: Math.floor(Date.now() / 1000) + 600 };
  for (const payload of [valid, { ...valid, aud: 'other' }, { ...valid, email_verified: false }, { ...valid, exp: 1 }, { ...valid, exp: 'invalid' }]) {
    await mockFetch(async () => Response.json(payload), async () => {
      const result = await auth.verifyGoogleIdToken('provider-credential', 'client');
      assert.equal(!!result, payload === valid);
    });
  }
});
test('downloads redirect to the public asset URL, validated against the cached list without a GitHub call per click', async () => {
  resetReleaseCache();
  const env = environment(); env.DB = undefined;
  let calls = 0;
  await mockFetch(async () => { calls++; return Response.json(githubReleases()); }, async () => {
    const response = await request('/api/download/visionagent/41', undefined, env); assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), `https://github.com/${RELEASE_REPO}/releases/download/v6.2.0/VisionAgent-Setup-6.2.0-cpu.exe`);
    assert.equal((await request('/api/download/visionstudio/43', undefined, env)).status, 302);
    assert.equal((await request('/api/download/visionagent/45', undefined, env)).status, 404);
    assert.equal((await request('/api/download/visionagent/999', undefined, env)).status, 404);
    assert.equal((await request('/api/download/visionagent/abc', undefined, env)).status, 400);
    assert.equal((await request('/api/download/other/41', undefined, env)).status, 400);
  });
  assert.equal(calls, 1);
  resetReleaseCache();
  await mockFetch(async () => new Response('{}', { status: 503 }), async () => {
    assert.equal((await request('/api/download/visionagent/41', undefined, env)).status, 503);
  });
});
test('each edition redirects www and plain HTTP to its configured origin only', async () => {
  for (const origin of ['https://visiongo.app', 'https://visiongo.com.cn']) {
    const env = { ...environment(), PUBLIC_ORIGIN: origin };
    const host = new URL(origin).host;
    const www = await worker.fetch(new Request(`https://www.${host}/zh/downloads?x=1`), env, { waitUntil() {} });
    assert.equal(www.status, 301); assert.equal(www.headers.get('Location'), `${origin}/zh/downloads?x=1`);
    const plain = await worker.fetch(new Request(`http://${host}/about`, { headers: { 'x-forwarded-proto': 'http' } }), env, { waitUntil() {} });
    assert.equal(plain.status, 301); assert.equal(plain.headers.get('Location'), `${origin}/about`);
    assert.equal((await worker.fetch(new Request(`${origin}/api/health`), env, { waitUntil() {} })).status, 200);
  }
  assert.equal((await request('/api/health', undefined, { ...environment(), PUBLIC_ORIGIN: undefined })).status, 200);
  const robots = await worker.fetch(new Request('https://visiongo.com.cn/robots.txt'), environment(), { waitUntil() {} });
  assert.match(await robots.text(), /Sitemap: https:\/\/visiongo\.com\.cn\/sitemap\.xml/);
});
test('the China edition defaults to Chinese unless the visitor chose a language', async () => {
  const cn = { ...environment(), DEFAULT_LOCALE: 'zh' };
  const go = (path, env, headers = {}) => worker.fetch(new Request(`https://visiongo.com.cn${path}`, { headers }), env, { waitUntil() {} });
  for (const [path, target] of [['/', '/zh'], ['/about', '/zh/about'], ['/downloads/visionstudio', '/zh/downloads/visionstudio'], ['/my', '/my?lang=zh'],
                                ['/auth/desktop?redirect_uri=http%3A%2F%2F127.0.0.1%3A5000%2Fcb&state=s', '/auth/desktop?redirect_uri=http%3A%2F%2F127.0.0.1%3A5000%2Fcb&state=s&lang=zh']]) {
    const response = await go(path, cn);
    assert.equal(response.status, 302, path); assert.equal(response.headers.get('Location'), `https://visiongo.com.cn${target}`, path);
  }
  for (const [path, headers] of [['/about', { Cookie: 'visiongo_locale=en' }], ['/zh/about', {}], ['/api/health', {}]]) {
    assert.notEqual((await go(path, cn, headers)).status, 302, path);
  }
  assert.notEqual((await go('/about', environment())).status, 302, 'international edition stays English');
});

test('auth config lists only exact https portal redirect URIs, or http on a private address', async () => {
  const env = { ...environment(), PORTAL_REDIRECT_URIS: ' https://cloud.visiongo.com.cn/v1/admin ,http://cloud.visiongo.com.cn/v1/x,https://a.example/p?q=1,https://cloud.visiongo.com.cn/v1/organization,not a url'
    + ',http://10.0.0.5:8725/v1/admin,http://192.168.1.200:8725/v1/admin,http://172.20.0.1/v1/admin,http://172.32.0.1/v1/admin,http://8.8.8.8/v1/admin,http://10.0.0.5.evil.com/v1/admin' };
  const body = await (await request('/api/auth/config', undefined, env)).json();
  assert.deepEqual(body.portalRedirectUris, ['https://cloud.visiongo.com.cn/v1/admin', 'https://cloud.visiongo.com.cn/v1/organization',
    'http://10.0.0.5:8725/v1/admin', 'http://192.168.1.200:8725/v1/admin', 'http://172.20.0.1/v1/admin']);
  assert.deepEqual((await (await request('/api/auth/config')).json()).portalRedirectUris, []);
});

// ---------------------------------------------------------------------------
// Sign-in methods per edition, password reset and account hardening.
// ---------------------------------------------------------------------------

const resendMail = async (action) => {
  const sent = [];
  await mockFetch(async (url, options) => {
    if (String(url).startsWith('https://api.resend.com')) { sent.push(JSON.parse(options.body)); return Response.json({ id: 'mail' }); }
    return new Response('{}', { status: 500 });
  }, action.bind(null, sent));
  return sent;
};
const codeOf = mail => mail.subject.match(/(\d{6})$/)[1];
const sessionOf = response => response.headers.get('Set-Cookie').match(/vg_session=[^;]+/)[0];

test('each edition serves only its sign-in methods', async () => {
  const china = { ...environment(), AUTH_METHODS: 'email', GOOGLE_CLIENT_ID: 'g', GITHUB_CLIENT_ID: 'h', GITHUB_CLIENT_SECRET: 's' };
  const config = await (await request('/api/auth/config', undefined, china)).json();
  assert.deepEqual([config.methods, config.googleClientId, config.githubClientId], [['email'], null, null]);
  for (const [path, body] of [['/api/auth/github', undefined], ['/api/auth/github/callback?code=x&state=y', undefined], ['/api/auth/google', { credential: 'x' }]]) {
    const response = await request(path, body, china);
    assert.deepEqual([response.status, (await response.json()).error], [404, 'auth_method_disabled'], path);
  }
  const abroad = { ...environment(), AUTH_METHODS: 'google,github' };
  assert.deepEqual((await (await request('/api/auth/config', undefined, abroad)).json()).methods, ['google', 'github']);
  for (const path of ['/api/auth/email/send-code', '/api/auth/email/register', '/api/auth/email/login', '/api/auth/email/reset-password']) {
    assert.equal((await request(path, { email: 'a@example.com', password: 'abcdefg1', code: '123456' }, abroad)).status, 404, path);
  }
  assert.deepEqual((await (await request('/api/auth/config')).json()).methods, ['email', 'google', 'github']);
});

test('verification emails use the edition sender and a subject per purpose', async () => {
  const env = { ...environment(), RESEND_API_KEY: 're_test', PUBLIC_ORIGIN: 'https://visiongo.com.cn' };
  const sent = await resendMail(async () => {
    assert.equal((await request('/api/auth/email/send-code', { email: 'new@example.com' }, env)).status, 200);
  });
  assert.equal(sent[0].from, 'VISIONGO <no-reply@visiongo.com.cn>');
  assert.match(sent[0].subject, /注册验证码: \d{6}$/);
  const custom = { ...env, EMAIL_FROM: 'VISIONGO <auth@mail.visiongo.com.cn>' };
  assert.equal((await resendMail(async () => { await request('/api/auth/email/send-code', { email: 'other@example.com' }, custom); }))[0].from,
               'VISIONGO <auth@mail.visiongo.com.cn>');
  assert.equal((await request('/api/auth/email/send-code', { email: 'x@example.com' }, environment())).status, 503);  // no mail service
});

test('sign-up enforces the password rule', async () => {
  const env = environment();
  for (const [password, error] of [['short1', /8–128/], ['onlyletters', /字母和数字/], ['12345678', /字母和数字/]]) {
    await auth.saveVerificationCode(env, 'rule@example.com', '123456');
    const response = await request('/api/auth/email/register', { email: 'rule@example.com', code: '123456', password }, env);
    assert.equal(response.status, 400); assert.match((await response.json()).error, error);
  }
});

test('password reset: same answer for unknown emails, new password works, old sessions end', async () => {
  const env = { ...environment(), RESEND_API_KEY: 're_test' };
  await auth.saveVerificationCode(env, 'reset@example.com', '123456');
  const registration = await request('/api/auth/email/register', { email: 'reset@example.com', code: '123456', password: 'old-password-1' }, env);
  const oldSession = sessionOf(registration);

  const unknown = await resendMail(async () => {
    const response = await request('/api/auth/email/send-code', { email: 'nobody@example.com', purpose: 'reset' }, env);
    assert.equal(response.status, 200);
  });
  assert.equal(unknown.length, 0);

  const mails = await resendMail(async () => {
    assert.equal((await request('/api/auth/email/send-code', { email: 'reset@example.com', purpose: 'reset' }, env)).status, 200);
  });
  assert.match(mails[0].subject, /重置密码验证码/);
  const code = codeOf(mails[0]);
  assert.equal((await request('/api/auth/email/reset-password', { email: 'reset@example.com', code, password: 'weak' }, env)).status, 400);
  assert.equal((await request('/api/auth/email/reset-password', { email: 'reset@example.com', code: '000000', password: 'new-password-2' }, env)).status, 400);
  const reset = await request('/api/auth/email/reset-password', { email: 'reset@example.com', code, password: 'new-password-2' }, env);
  assert.equal(reset.status, 200);
  assert.equal((await request('/api/auth/email/reset-password', { email: 'reset@example.com', code, password: 'new-password-3' }, env)).status, 400);  // used once

  assert.equal((await request('/api/auth/email/login', { email: 'reset@example.com', password: 'old-password-1' }, env)).status, 401);
  const login = await request('/api/auth/email/login', { email: 'reset@example.com', password: 'new-password-2' }, env);
  assert.equal(login.status, 200);
  assert.equal((await (await request('/api/auth/me', undefined, env, { Cookie: oldSession })).json()).user, null);
  assert.ok((await (await request('/api/auth/me', undefined, env, { Cookie: sessionOf(login) })).json()).user);
  assert.equal((await request('/api/orgs', undefined, env, { Cookie: oldSession })).status, 401);
});

test('legacy password hashes are upgraded on sign-in', async () => {
  const env = environment();
  const salt = 'legacy-salt';
  const legacy = await auth.hashPassword('legacy-pass-1', salt);  // 50000 iterations
  env.DB.sqlite.prepare("INSERT INTO users (id, tenant_id, role, google_sub, auth_provider, email, password_hash, password_salt, created_at, last_login_at) VALUES ('vg_usr_old', 'vg_tenant_old', 'member', 'email:old@example.com', 'email', 'old@example.com', ?, ?, '2026-01-01', '2026-01-01')").run(legacy, salt);
  assert.equal((await request('/api/auth/email/login', { email: 'old@example.com', password: 'legacy-pass-1' }, env)).status, 200);
  const row = env.DB.sqlite.prepare("SELECT password_hash, password_iterations FROM users WHERE id = 'vg_usr_old'").get();
  assert.equal(row.password_iterations, auth.PASSWORD_ITERATIONS);
  assert.notEqual(row.password_hash, legacy);
  assert.equal((await request('/api/auth/email/login', { email: 'old@example.com', password: 'legacy-pass-1' }, env)).status, 200);
});

test('Google and GitHub join the account of the same verified email', async () => {
  const env = { ...environment(), GITHUB_CLIENT_ID: 'client', GITHUB_CLIENT_SECRET: 'secret', GOOGLE_CLIENT_ID: 'gclient' };
  await auth.saveVerificationCode(env, 'person@example.com', '123456');
  const registered = await (await request('/api/auth/email/register', { email: 'person@example.com', code: '123456', password: 'password-1' }, env)).json();

  const start = await request('/api/auth/github?returnUrl=/my', undefined, env);
  const state = new URL(start.headers.get('Location')).searchParams.get('state');
  await mockFetch(async url => {
    if (String(url).includes('access_token')) return Response.json({ access_token: 'provider-token' });
    if (String(url).endsWith('/emails')) return Response.json([{ email: 'Person@Example.com', primary: true, verified: true }]);
    return Response.json({ id: 77, login: 'person' });
  }, async () => {
    const callback = await request(`/api/auth/github/callback?code=c&state=${state}`, undefined, env, { Cookie: start.headers.get('Set-Cookie').split(';')[0] });
    const me = await (await request('/api/auth/me', undefined, env, { Cookie: sessionOf(callback) })).json();
    assert.equal(me.user.id, registered.user.id);
  });

  const google = { sub: 'google-sub-1', email: 'person@example.com', email_verified: true, aud: 'gclient', exp: Math.floor(Date.now() / 1000) + 600 };
  await mockFetch(async () => Response.json(google), async () => {
    const response = await request('/api/auth/google', { credential: 'token' }, env);
    assert.equal((await response.json()).user.id, registered.user.id);
  });
  const row = env.DB.sqlite.prepare('SELECT github_id, google_sub FROM users WHERE id = ?').get(registered.user.id);
  assert.deepEqual({ ...row }, { github_id: '77', google_sub: 'google-sub-1' });
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) AS n FROM users').get().n, 1);

  // An unverified Google email never joins an account.
  await mockFetch(async () => Response.json({ ...google, sub: 'google-sub-2', email: 'other@example.com', email_verified: false }), async () => {
    assert.equal((await request('/api/auth/google', { credential: 'token' }, env)).status, 401);
  });
});

test('the token-in-URL desktop endpoint is gone and sign-in attempts are limited per address', async () => {
  const env = environment();
  assert.equal((await request('/api/auth/desktop-token', {}, env)).status, 404);
  let limited = 0;
  for (let index = 0; index < 32; index++) {
    const response = await request('/api/auth/email/login', { email: `probe${index}@example.com`, password: 'password-1' }, env,
                                   { 'CF-Connecting-IP': '203.0.113.9' });
    if (response.status === 429) limited++;
  }
  assert.ok(limited >= 1);
});
test('session pages: me, logout, download history and URL normalization keep their answers', async () => {
  const env = environment();
  const me = await request('/api/auth/me', undefined, env);
  assert.equal(me.status, 200); assert.equal(me.headers.get('Cache-Control'), 'no-store'); assert.deepEqual(await me.json(), { user: null });
  const history = await request('/api/user/downloads', undefined, env);
  assert.equal(history.status, 401); assert.equal((await history.json()).error, 'Unauthorized');
  const logout = await request('/api/auth/logout', {}, env);
  assert.equal(logout.status, 200); assert.match(logout.headers.get('Set-Cookie'), /^vg_session=;.*Max-Age=0/);
  const slash = await request('/downloads/', undefined, env);
  assert.equal(slash.status, 301); assert.equal(slash.headers.get('Location'), 'https://visiongo.app/downloads');
  const index = await request('/index.html', undefined, env);
  assert.equal(index.status, 301); assert.equal(index.headers.get('Location'), 'https://visiongo.app/');
  const wrongMethod = await request('/api/auth/token', undefined, env);
  assert.equal(wrongMethod.status, 404);
});

test('security headers, immutable asset caching, source map blocking and admin inquiries', async () => {
  const env = environment();
  env.ASSETS.fetch = async req => {
    const pathname = new URL(req.url).pathname;
    if (pathname === '/assets/app.js') return new Response('console.log(1)', { headers: { 'Content-Type': 'application/javascript' } });
    const filename = `dist${pathname}`;
    return fs.existsSync(filename) && fs.statSync(filename).isFile() ? new Response(fs.readFileSync(filename), { headers: { 'Content-Type': 'text/html' } }) : new Response('Not found', { status: 404 });
  };
  assert.equal((await request('/assets/app.js.map', undefined, env)).status, 404);
  const asset = await request('/assets/app.js', undefined, env);
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  const home = await request('/', undefined, env);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('Content-Security-Policy') || '', /default-src 'self'/);
  assert.match(home.headers.get('Strict-Transport-Security') || '', /max-age=31536000/);

  // Admin inquiries endpoint requires super_admin
  await request('/api/contact', form(), env);
  assert.equal((await request('/api/admin/inquiries', undefined, env)).status, 401);
  await auth.saveVerificationCode(env, 'member@example.com', '123456');
  const memberReg = await request('/api/auth/email/register', { email: 'member@example.com', code: '123456', password: 'password-1' }, env);
  const memberCookie = sessionOf(memberReg);
  assert.equal((await request('/api/admin/inquiries', undefined, env, { Cookie: memberCookie })).status, 403);
  env.DB.sqlite.prepare("UPDATE users SET role = 'super_admin' WHERE email = 'member@example.com'").run();
  const adminRes = await request('/api/admin/inquiries', undefined, env, { Cookie: memberCookie });
  assert.equal(adminRes.status, 200);
  const adminData = await adminRes.json();
  assert.equal(adminData.inquiries.length, 1);
  assert.equal(adminData.inquiries[0].email, 'engineer@example.com');
});

test('a path that looks like another host is redirected within the site, never off it', async () => {
  const env = { ...environment(), PUBLIC_ORIGIN: 'https://visiongo.app' };
  for (const path of ['//example.com/x?y=1', '///example.com/x?y=1']) {
    const response = await worker.fetch(new Request(`https://www.visiongo.app${path}`), env, { waitUntil() {} });
    assert.equal(response.status, 301, path);
    assert.equal(response.headers.get('Location'), 'https://visiongo.app/example.com/x?y=1', path);
  }
});

test('an email with Chinese characters registers and signs in; cookies issued before stay valid', async () => {
  const env = environment();
  await auth.saveVerificationCode(env, '张三@qq.com', '123456');
  const registration = await request('/api/auth/email/register', { email: '张三@qq.com', code: '123456', password: 'password-1', displayName: '张'.repeat(300) }, env);
  assert.equal(registration.status, 200);
  const me = await (await request('/api/auth/me', undefined, env, { Cookie: sessionOf(registration) })).json();
  assert.equal(me.user.email, '张三@qq.com');
  assert.equal([...me.user.displayName].length, 128);  // capped
  const login = await request('/api/auth/email/login', { email: '张三@qq.com', password: 'password-1' }, env);
  assert.equal(login.status, 200);
  assert.equal((await (await request('/api/auth/me', undefined, env, { Cookie: sessionOf(login) })).json()).user.id, me.user.id);

  // The former encoding (btoa of an ASCII payload) verifies unchanged.
  const payload = Buffer.from(JSON.stringify({ userId: me.user.id, authSubject: 'x@example.com', exp: Date.now() + 60000, iat: Date.now(), sv: 0 })).toString('base64url');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))).toString('base64url');
  assert.equal((await (await request('/api/auth/me', undefined, env, { Cookie: `vg_session=${payload}.${signature}` })).json()).user.id, me.user.id);
});

test('a verification code is void after five wrong tries, even one an administrator issued for a day', async () => {
  const env = environment();
  await auth.saveVerificationCode(env, 'lock@example.com', '123456', 'register', 24 * 3600 * 1000);
  for (let index = 0; index < 5; index++) {
    assert.equal((await request('/api/auth/email/register', { email: 'lock@example.com', code: String(200000 + index), password: 'password-1' }, env)).status, 400);
  }
  assert.equal(env.DB.sqlite.prepare('SELECT count(*) AS n FROM email_verification_codes').get().n, 0);
  assert.equal((await request('/api/auth/email/register', { email: 'lock@example.com', code: '123456', password: 'password-1' }, env)).status, 400);
  // Fewer wrong tries leave the code usable.
  await auth.saveVerificationCode(env, 'ok@example.com', '654321');
  assert.equal(await auth.consumeVerificationCode(env, 'ok@example.com', '000000'), 'invalid');
  assert.equal(await auth.consumeVerificationCode(env, 'ok@example.com', '654321'), 'ok');
  await auth.saveVerificationCode(env, 'late@example.com', '111111', 'register', -1000);
  assert.equal(await auth.consumeVerificationCode(env, 'late@example.com', '111111'), 'expired');
});

test('signing out voids the session cookie, also a copy of it', async () => {
  const env = environment();
  await auth.saveVerificationCode(env, 'out@example.com', '123456');
  const cookie = sessionOf(await request('/api/auth/email/register', { email: 'out@example.com', code: '123456', password: 'password-1' }, env));
  assert.ok((await (await request('/api/auth/me', undefined, env, { Cookie: cookie })).json()).user);
  assert.equal((await request('/api/auth/logout', {}, env, { Cookie: cookie })).status, 200);
  assert.equal((await (await request('/api/auth/me', undefined, env, { Cookie: cookie })).json()).user, null);
});

test('contact inquiries are limited per address as well as per email; session posts must come from this site', async () => {
  const env = environment();
  const statuses = [];
  for (let index = 0; index < 11; index++) {
    statuses.push((await request('/api/contact', { ...form(), email: `buyer${index}@example.com` }, env, { 'CF-Connecting-IP': '198.51.100.7' })).status);
  }
  assert.deepEqual([statuses.slice(0, 10).every(status => status === 201), statuses[10]], [true, 429]);
  for (const path of ['/api/auth/desktop-code', '/api/auth/google', '/api/auth/logout']) {
    assert.equal((await request(path, {}, env, { Origin: 'https://evil.example' })).status, 403, path);
  }
  // Same-site posts (the /auth/desktop page for VisionStudio) pass the guard.
  assert.equal((await request('/api/auth/desktop-code', {}, env, { Origin: 'https://visiongo.app' })).status, 401);
});

test('hashed assets are cached for a year even when the asset store says otherwise; the CSP allows the Cloudflare beacon', async () => {
  const env = environment();
  env.ASSETS.fetch = async req => {
    const pathname = new URL(req.url).pathname;
    if (pathname === '/assets/index-abc123.js') return new Response('1', { headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'public, max-age=0, must-revalidate' } });
    if (pathname === '/404.html') return new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } });
    return new Response('Not found', { status: 404 });
  };
  const asset = await request('/assets/index-abc123.js', undefined, env);
  assert.equal(asset.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  const page = await request('/no-such-page', undefined, env);
  const csp = page.headers.get('Content-Security-Policy');
  assert.match(csp, /script-src [^;]*https:\/\/static\.cloudflareinsights\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/cloudflareinsights\.com/);
});

test('usage names are read in chunks below the D1 limit of 100 bound parameters', async () => {
  const env = environment();
  const insert = env.DB.sqlite.prepare("INSERT INTO users (id, tenant_id, role, google_sub, email, display_name, created_at, last_login_at) VALUES (?, ?, 'member', ?, ?, ?, '2026-01-01', '2026-01-01')");
  const ids = [];
  for (let index = 0; index < 250; index++) { ids.push(`u${index}`); insert.run(`u${index}`, `t${index}`, `g${index}`, `u${index}@example.com`, `用户${index}`); }
  const prepare = env.DB.prepare;
  const bound = [];
  env.DB.prepare = sql => { const statement = prepare(sql); const bind = statement.bind; statement.bind = (...values) => { bound.push(values.length); return bind(...values); }; return statement; };
  const users = await usageUsers(env, [...ids, 'u0', 'missing']);
  assert.equal(Object.keys(users).length, 250);
  assert.equal(users.u249.name, '用户249');
  assert.ok(bound.length >= 3 && bound.every(count => count <= 90), JSON.stringify(bound));
});

test('auth errors carry a stable code beside the text', async () => {
  const env = environment();
  const codeOfAnswer = async response => [response.status, (await response.json()).code];
  await auth.saveVerificationCode(env, 'codes@example.com', '123456');
  assert.deepEqual(await codeOfAnswer(await request('/api/auth/email/register', { email: 'codes@example.com', code: '123456', password: 'short' }, env)), [400, 'WEAK_PASSWORD']);
  assert.deepEqual(await codeOfAnswer(await request('/api/auth/email/register', { email: 'codes@example.com', code: '000000', password: 'password-1' }, env)), [400, 'CODE_INVALID']);
  assert.equal((await request('/api/auth/email/register', { email: 'codes@example.com', code: '123456', password: 'password-1' }, env)).status, 200);
  await auth.saveVerificationCode(env, 'codes@example.com', '222222');
  assert.deepEqual(await codeOfAnswer(await request('/api/auth/email/register', { email: 'codes@example.com', code: '222222', password: 'password-1' }, env)), [400, 'EMAIL_TAKEN']);
  assert.deepEqual(await codeOfAnswer(await request('/api/auth/email/login', { email: 'codes@example.com', password: 'wrong-pass-1' }, env)), [401, 'INVALID_CREDENTIALS']);
  assert.deepEqual(await codeOfAnswer(await request('/api/auth/email/login', { email: 'codes@example.com' }, env)), [400, 'FIELDS_REQUIRED']);
  await auth.saveVerificationCode(env, 'old@example.com', '333333', 'reset', -1000);
  const expired = await request('/api/auth/email/reset-password', { email: 'old@example.com', code: '333333', password: 'password-2' }, env);
  const body = await expired.json();
  assert.deepEqual([expired.status, body.code, body.error], [400, 'CODE_EXPIRED', '验证码错误或已过期，请重新获取']);
  let last;
  for (let index = 0; index < 11; index++) last = await request('/api/auth/email/login', { email: 'codes@example.com', password: 'wrong-pass-1' }, env);
  assert.deepEqual(await codeOfAnswer(last), [429, 'RATE_LIMITED']);
  assert.deepEqual(await codeOfAnswer(await request('/api/contact', form(), env, { Origin: 'https://evil.example' })), [403, 'ORIGIN_INVALID']);
});

test('reading organizations writes nothing; sign-in creates the personal organization', async () => {
  const env = environment();
  await auth.saveVerificationCode(env, 'reader@example.com', '123456');
  const registration = await request('/api/auth/email/register', { email: 'reader@example.com', code: '123456', password: 'password-1' }, env);
  const cookie = sessionOf(registration);
  const before = env.DB.sqlite.prepare('SELECT total_changes() AS n').get().n;
  const listing = await (await request('/api/orgs', undefined, env, { Cookie: cookie })).json();
  assert.equal(env.DB.sqlite.prepare('SELECT total_changes() AS n').get().n, before);
  assert.deepEqual(listing.tenants.map(item => item.type), ['personal']);
  assert.equal(listing.current_tenant_id, listing.tenants[0].tenant_id);
});

test('the scheduled cleanup drops old refresh tokens and runs every job even when one fails', async () => {
  const env = environment();
  const day = 24 * 3600 * 1000;
  const at = offset => new Date(Date.now() + offset).toISOString();
  const insert = env.DB.sqlite.prepare('INSERT INTO desktop_refresh_tokens (jti, family_id, user_id, tenant_id, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run('expired', 'f0', 'u', 't', at(-40 * day), at(-2 * day), null);
  insert.run('first', 'f1', 'u', 't', at(-5 * day), at(25 * day), at(-5 * day));
  insert.run('middle', 'f1', 'u', 't', at(-4 * day), at(26 * day), at(-4 * day));
  insert.run('recent', 'f1', 'u', 't', at(-60000), at(30 * day), at(-1000));
  insert.run('live', 'f1', 'u', 't', at(-1000), at(30 * day), null);
  // A long sign-in: its first token expired long ago but records when the computer signed in.
  insert.run('signin', 'f2', 'u', 't', at(-60 * day), at(-30 * day), at(-59 * day));
  insert.run('stale', 'f2', 'u', 't', at(-59 * day), at(-29 * day), at(-58 * day));
  insert.run('current', 'f2', 'u', 't', at(-2 * day), at(28 * day), null);
  env.DB.sqlite.exec('DROP TABLE github_oauth_states');  // the first job fails
  const pending = [];
  await worker.scheduled({}, env, { waitUntil(task) { pending.push(task); } });
  await Promise.all(pending);
  assert.deepEqual(env.DB.sqlite.prepare('SELECT jti FROM desktop_refresh_tokens ORDER BY created_at').all().map(row => row.jti), ['signin', 'first', 'middle', 'current', 'recent', 'live']);
});

test('Google verification gives up after a timeout', async () => {
  let signal;
  await mockFetch(async (_url, options) => { signal = options?.signal; return Response.json({}); }, () => auth.verifyGoogleIdToken('credential', 'client'));
  assert.ok(signal instanceof AbortSignal);
});
