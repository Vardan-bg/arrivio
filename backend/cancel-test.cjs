const http = require('http');
const TOKEN = process.env.TOKEN;
function call(path, body) {
  const data = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve) => {
    const req = http.request({ host: 'localhost', port: 3000, path, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => resolve(path + ' -> ' + res.statusCode + ' ' + d));
    });
    req.on('error', (e) => resolve(path + ' ERR ' + e.message));
    if (data) req.write(data);
    req.end();
  });
}
(async () => {
  console.log(await call('/api/tickets/8368a40e-5be1-4a39-ad50-403d432679f7/cancel', { reason: 'ui test' }));
})();
