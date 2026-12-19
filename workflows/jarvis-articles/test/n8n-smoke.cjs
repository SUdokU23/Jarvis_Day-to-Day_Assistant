// Run the HTTPS fixture outside the hardened n8n task runner.
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const run = promisify(execFile);
const https = require('node:https');
const { once } = require('node:events');
const assert = require('node:assert/strict');

async function smoke() {
  const runtime = resolve(__dirname, '../../../.runtime');
  mkdirSync(runtime, { recursive: true });
  const profile = mkdtempSync(join(runtime, 'article-check-'));
  const cli = resolve(process.argv[2]);
  await run(process.argv[3] || 'openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=techcrunch.com',
    '-addext', 'subjectAltName=DNS:techcrunch.com', '-keyout', 'key.pem', '-out', 'cert.pem',
  ], { cwd: profile, windowsHide: true });
  const cert = readFileSync(join(profile, 'cert.pem'));
  const hits = [];
  let active = 0;
  let peak = 0;
  const server = https.createServer({ cert, key: readFileSync(join(profile, 'key.pem')) }, (req, res) => {
    hits.push({ path: req.url, host: req.headers.host, cookie: req.headers.cookie, auth: req.headers.authorization });
    peak = Math.max(peak, ++active);
    res.on('close', () => active--);
    res.setHeader('Content-Type', 'text/html');
    if (req.url.endsWith('/outside')) {
      res.writeHead(302, { Location: 'https://other.org/private' });
      res.end();
    } else if (req.url.endsWith('/stall')) {
      res.write('<p>unfinished');
    } else if (req.url.endsWith('/large')) {
      res.write('x'.repeat(1024 * 1024));
      res.write('x');
    } else if (req.url.endsWith('/paywall')) {
      res.writeHead(403);
      res.end('secret');
    } else {
      res.end('<article><p>First &amp; only</p><script>do not include</script></article>');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const env = {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: profile, TMP: profile,
      HOME: profile, USERPROFILE: profile, N8N_USER_FOLDER: profile, N8N_RUNNERS_BROKER_PORT: '0',
      N8N_DIAGNOSTICS_ENABLED: 'false', N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
      NODE_PATH: resolve(__dirname, '../..'),
      NODE_FUNCTION_ALLOW_EXTERNAL: 'jarvis-articles,jarvis-articles/test/transport.cjs',
    };
    const workflow = {
      name: 'Isolated article smoke', id: 'JarvisArticles44', active: false, settings: {},
      nodes: [
        { name: 'Start', type: 'n8n-nodes-base.manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
        { name: 'Check', type: 'n8n-nodes-base.code', typeVersion: 2, position: [240, 0],
          parameters: { jsCode: `const retrieve = require('jarvis-articles');
const blocked = await retrieve({ results: [{ url: 'https://127.0.0.1/secret' }] });
if (blocked.length) throw new Error('Rejected URL escaped');
const check = require('jarvis-articles/test/transport.cjs');
return [{ json: await check(${server.address().port}, ${JSON.stringify(cert.toString())}) }];` } },
      ],
      connections: { Start: { main: [[{ node: 'Check', type: 'main', index: 0 }]] } },
    };
    const file = join(profile, 'workflow.json');
    writeFileSync(file, JSON.stringify(workflow));
    const options = { env, windowsHide: true, timeout: 120000 };
    await run(process.execPath, [cli, 'import:workflow', '--input=' + file], options);
    const { stdout } = await run(process.execPath, [cli, 'execute', '--id=' + workflow.id, '--rawOutput'], options);
    const data = JSON.parse(stdout.slice(stdout.search(/^\{\r?\n  "data"/m)));
    assert.equal(data.status, 'success');
    const targets = ['stall', 'outside', 'large', 'paywall', 'article'];
    assert.deepEqual(hits.map(hit => hit.path).sort(), targets.map(t => '/2026/12/18/' + t).sort());
    assert.ok(hits.every(hit => hit.host === 'techcrunch.com' && !hit.cookie && !hit.auth));
    assert.equal(active, 0);
    assert.equal(peak, 2);
    console.log({ ...data.data.resultData.runData.Check[0].data.main[0][0].json, active, peak, hits: hits.length });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

smoke().catch(error => {
  console.error(error.stdout?.slice(0, 1600), error.stderr?.slice(0, 500), error.message);
  process.exitCode = 1;
});
