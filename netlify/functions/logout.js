const { revokeToken } = require('../lib/auth');

const json = (status, body) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

// Anula en el servidor el token con el que se llama (sólo esa sesión)
exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method not allowed' });
  try {
    if (!(await revokeToken(event))) return json(401, { error: 'unauthorized' });
    return json(200, { ok: true });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'server error' });
  }
};
