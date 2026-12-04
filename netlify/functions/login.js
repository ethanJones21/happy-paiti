const { checkCredentials, issueToken } = require('../lib/auth');
const { getDb } = require('../lib/db');
const { clientIp, reserveAttempt } = require('../lib/ratelimit');

const json = (status, body) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method not allowed' });
  let b = {};
  try { b = JSON.parse(event.body || '{}'); } catch (_) {}
  b = b || {};
  try {
    // 5 fallos por IP y 100 en total cada 15 minutos
    const success = await reserveAttempt(await getDb(), [[`login:${clientIp(event)}`, 5], ['login:all', 100]]);
    if (!success) return json(429, { error: 'too many attempts' });
    if (!checkCredentials(b.user, b.password)) {
      await new Promise((r) => setTimeout(r, 600));
      return json(401, { error: 'invalid credentials' });
    }
    await success();
    return json(200, { token: issueToken(b.user) });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'server error' });
  }
};
