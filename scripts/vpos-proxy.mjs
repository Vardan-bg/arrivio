// Dev-only proxy so the browser can reach AmeriaBank vPOS (bank API rejects
// browser preflight + sends no CORS headers). Not for production.
//
// Browser -> http://localhost:8082/VPOS/...  (CORS allowed for :8081)
// Proxy   -> https://servicestest.ameriabank.am/VPOS/...
//
// Run: node scripts/vpos-proxy.mjs
import http from 'node:http';

const PORT = 8082;
const TARGET = 'https://servicestest.ameriabank.am';
const ALLOW_ORIGIN = 'http://localhost:8081';

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ALLOW_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Read request body from the browser.
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const rawBody = Buffer.concat(chunks).toString('utf8');

  const upstreamUrl = TARGET + req.url;

  console.log('\n=== UPSTREAM REQUEST ===');
  console.log('method :', req.method);
  console.log('url    :', upstreamUrl);
  console.log('body   :', rawBody);

  try {
    const upstream = await fetch(upstreamUrl, {
      method: req.method,
      headers: { 'Content-Type': 'application/json' },
      body: req.method === 'GET' ? undefined : rawBody,
    });
    const text = await upstream.text();

    console.log('\n=== UPSTREAM RESPONSE ===');
    console.log('status :', upstream.status);
    console.log('headers:', Object.fromEntries(upstream.headers));
    console.log('body   :', text);

    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') || 'application/json',
    });
    res.end(text);
  } catch (e) {
    console.log('\n=== PROXY ERROR ===');
    console.log(e.message);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ Message: `proxy error: ${e.message}` }));
  }
});

server.listen(PORT, () => {
  console.log(`vPOS dev proxy on http://localhost:${PORT} -> ${TARGET} (Allow-Origin: ${ALLOW_ORIGIN})`);
});
