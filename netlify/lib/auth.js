const crypto = require('crypto');
const { getDb } = require('./db');

const TTL_MS = 8 * 60 * 60 * 1000; // la sesión dura 8 horas

const secret = () => process.env.TOKEN_SECRET || process.env.ADMIN_PASSWORD || '';
const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

// Comparación en tiempo constante (evita adivinar la clave por tiempos de respuesta)
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function checkCredentials(user, password) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const okUser = safeEqual(user || '', process.env.ADMIN_USER || 'admin');
  const okPass = safeEqual(password || '', process.env.ADMIN_PASSWORD);
  return okUser && okPass;
}

function issueToken(user) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + TTL_MS, jti: crypto.randomUUID() })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

// Devuelve el contenido del token si la firma es válida y no venció; si no, null
function readToken(token) {
  if (!token || !secret()) return null;
  const [payload, sig] = String(token).split('.');
  if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return t.jti && t.exp > Date.now() ? t : null;
  } catch (_) {
    return null;
  }
}

// Lee "Authorization: Bearer <token>"
function bearer(event) {
  const h = event.headers['authorization'] || event.headers['Authorization'] || '';
  return readToken(h.replace(/^Bearer\s+/i, ''));
}

// Además de la firma, la sesión no debe estar cerrada (revoked { _id: jti, exp })
async function isAdmin(event) {
  const t = bearer(event);
  if (!t) return false;
  return !(await (await getDb()).collection('revoked').findOne({ _id: t.jti }));
}

async function revokeToken(event) {
  const t = bearer(event);
  if (!t) return false;
  const col = (await getDb()).collection('revoked');
  await col.createIndex({ exp: 1 }, { expireAfterSeconds: 0 }); // se borra solo cuando el token ya venció
  await col.updateOne({ _id: t.jti }, { $set: { exp: new Date(t.exp) } }, { upsert: true });
  return true;
}

module.exports = { checkCredentials, issueToken, isAdmin, revokeToken };
