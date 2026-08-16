const crypto = require('crypto');
const { createVerifier } = require('fast-jwt');

const jwk = {
  alg: 'ES256', crv: 'P-256', ext: true, key_ops: ['verify'], kid: '019b55b8-4044-4e7c-abc8-4be101448911',
  kty: 'EC', use: 'sig',
  x: 'mHVFRZrIr-UJAOpkUQaWfMS1RteyL-oub19KQQqN6v8',
  y: 'R_Yypx7tRh8T8z66B55NQHhLcP_-b0Mgz5GB1AIm2OU',
};

const TOKEN = 'eyJhbGciOiJFUzI1NiIsImtpZCI6IjAxOWI1NWI4LTQwNDQtNGU3Yy1hYmM4LTRiZTEwMTQ0ODkxMSIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJodHRwczovL3JvdnRzbmdza3BseWVoZGNmYXJyLnN1cGFiYXNlLmNvL2F1dGgvdjEiLCJzdWIiOiJhMzEyNTE3My02YTMxLTRmMmQtODdhYi0wNDJkNjM1OTYxODUiLCJhdWQiOiJhdXRoZW50aWNhdGVkIiwiZXhwIjoxNzg2ODI5NDY4LCJpYXQiOjE3ODY4MjU4NjgsImVtYWlsIjoidGVzdGVyLnZhc3lhLnB1cGtpbkBnbWFpbC5jb20iLCJwaG9uZSI6IiIsImFwcF9tZXRhZGF0YSI6eyJwcm92aWRlciI6ImVtYWlsIiwicHJvdmlkZXJzIjpbImVtYWlsIl19LCJ1c2VyX21ldGFkYXRhIjp7ImVtYWlsIjoidGVzdGVyLnZhc3lhLnB1cGtpbkBnbWFpbC5jb20iLCJlbWFpbF92ZXJpZmllZCI6dHJ1ZSwiZmlyc3RfbmFtZSI6IlRhbmNoZXMiLCJsYXN0X25hbWUiOiJNZSIsInBob25lX3ZlcmlmaWVkIjpmYWxzZSwic3ViIjoiYTMxMjUxNzMtNmEzMS00ZjJkLTg3YWItMDQyZDYzNTk2MTg1In0sInJvbGUiOiJhdXRoZW50aWNhdGVkIiwiYWFsIjoiYWFsMSIsImFtciI6W3sibWV0aG9kIjoicGFzc3dvcmQiLCJ0aW1lc3RhbXAiOjE3ODY4MjIzODB9XSwic2Vzc2lvbl9pZCI6IjI3OTM5YWE4LTQ5YzUtNGViMS04ZmJhLWFiYjEyMTFlODQzOSIsImlzX2Fub255bW91cyI6ZmFsc2V9.rK_8cfb-zZARp_mus5mpX7dnDSC7Tj-t-0aFUsgnJKzpOP5CG2XQvh3k5Smn_6gQeGuoWPEhx-KbM_LQwCqPaA';

(async () => {
  const subtle = crypto.webcrypto.subtle;
  const key = await subtle.importKey(
    'jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'],
  );
  // Try passing CryptoKey directly as key
  try {
    const verify = createVerifier({ key, algorithms: ['ES256'] });
    const payload = verify(TOKEN);
    console.log('CRYPTOKEY OK sub=' + payload.sub);
  } catch (e) {
    console.log('CRYPTOKEY FAIL: ' + e.message);
  }
  // Try PEM spki
  const spki = await subtle.exportKey('spki', key);
  const pem = '-----BEGIN PUBLIC KEY-----\n' + Buffer.from(spki).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PUBLIC KEY-----';
  try {
    const verify2 = createVerifier({ key: pem, algorithms: ['ES256'] });
    const p2 = verify2(TOKEN);
    console.log('PEM OK sub=' + p2.sub);
  } catch (e) {
    console.log('PEM FAIL: ' + e.message);
  }
  // Try jwk object directly
  try {
    const verify3 = createVerifier({ key: jwk, algorithms: ['ES256'] });
    const p3 = verify3(TOKEN);
    console.log('JWK OK sub=' + p3.sub);
  } catch (e) {
    console.log('JWK FAIL: ' + e.message);
  }
})();
