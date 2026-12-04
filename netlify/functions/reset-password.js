const { isAdmin } = require('../lib/auth');
const { getDb } = require('../lib/db');
const { DEFAULT_PASSWORD, MIN_PASSWORD, hashPassword } = require('../lib/password');

const json = (status, body) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

// Sólo admin. Body: { personId } o { all: true } restablece; { personId, password } pone una contraseña a elección
exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method not allowed' });
  try {
    if (!(await isAdmin(event))) return json(401, { error: 'unauthorized' });
    const { personId, all, password } = JSON.parse(event.body || '{}');
    if (all !== true && !personId) return json(400, { error: 'invalid request' });
    const custom = password !== undefined;
    // Una contraseña a elección es sólo para una persona
    if (custom && (all === true || typeof password !== 'string' || password.length < MIN_PASSWORD)) {
      return json(400, { error: 'invalid password' });
    }
    const people = (await getDb()).collection('people');
    const targets = await people.find(all === true ? {} : { _id: String(personId) }).toArray();
    if (!targets.length) return json(404, { error: 'unknown person' });
    // Cada persona con su propia sal
    await people.bulkWrite(targets.map((p) => ({
      updateOne: { filter: { _id: p._id }, update: { $set: { passwordHash: hashPassword(custom ? password : DEFAULT_PASSWORD) } } },
    })));
    return json(200, { ok: true, count: targets.length });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'server error' });
  }
};
