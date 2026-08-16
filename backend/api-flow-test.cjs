const http = require('http');
const TOKEN = 'eyJhbGciOiJFUzI1NiIsImtpZCI6IjAxOWI1NWI4LTQwNDQtNGU3Yy1hYmM4LTRiZTEwMTQ0ODkxMSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL3JvdnRzbmdza3BseWVoZGNmYXJyLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiJhMzEyNTE3My02YTMxLTRmMmQtODdhYi0wNDJkNjM1OTYxODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzg2ODI5NDY4LCJpYXQiOjE3ODY4MjU4NjgsImVtYWlsIjoidGVzdGVyLnZhc3lhLnB1cGtpbkBnbWFpbC5jb20iLCJwaG9uZSI6IiIsImFwcF9tZXRhZGF0YSI6eyJwcm92aWRlciI6ImVtYWlsIiwicHJvdmlkZXJzIjpbImVtYWlsIl19LCJ1c2VyX21ldGFkYXRhIjp7ImVtYWlsIjoidGVzdGVyLnZhc3lhLnB1cGtpbkBnbWFpbC5jb20iLCJlbWFpbF92ZXJpZmllZCI6dHJ1ZSwiZmlyc3RfbmFtZSI6IlRhbmNoZXMiLCJsYXN0X25hbWUiOiJNZSIsInBob25lX3ZlcmlmaWVkIjpmYWxzZSwic3ViIjoiYTMxMjUxNzMtNmEzMS00ZjJkLTg3YWItMDQyZDYzNTk2MTg1In0sInJvbGUiOiJhdXRoZW50aWNhdGVkIiwiYWFsIjoiYWFsMSIsImFtciI6W3sibWV0aG9kIjoicGFzc3dvcmQiLCJ0aW1lc3RhbXAiOjE3ODY4MjIzODB9XSwic2Vzc2lvbl9pZCI6IjI3OTM5YWE4LTQ5YzUtNGViMS04ZmJhLWFiYjEyMTFlODQzOSIsImlzX2Fub255bW91cyI6ZmFsc2V9.rK_8cfb-zZARp_mus5mpX7dnDSC7Tj-t-0aFUsgnJKzpOP5CG2XQvh3k5Smn_6gQeGuoWPEhx-KbM_LQwCqPaA';
const BASE = { host: 'localhost', port: 3000 };
function call(path, body) {
  const data = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve) => {
    const req = http.request({ ...BASE, path, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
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
  const TICKET = 'c436160f-bf1a-43dc-9b6a-d4357f1509ed';
  const QUEUE = '34f68748-7989-4a60-92fc-58c1538725c8';
  console.log(await call('/api/tickets/verify', { queueId: QUEUE, code: '6736' }));
  console.log(await call('/api/tickets/walkin', { queueId: QUEUE }));
  console.log(await call('/api/tickets/' + TICKET + '/cancel', { reason: 'api-test cleanup' }));
  console.log(await call('/api/tickets/verify', { queueId: QUEUE, code: '6736' }));
  console.log(await call('/api/payments/mock-pay', { queueId: '53363f09-887c-4094-a74c-0d1baba4760d' }));
})();
