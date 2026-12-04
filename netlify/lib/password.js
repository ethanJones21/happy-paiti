const crypto = require('crypto');

// Formato guardado en people.passwordHash:  scrypt:<sal hex>:<hash hex>
const KEY_LEN = 64;
const DEFAULT_PASSWORD = '12345678'; // la que queda al restablecer desde el panel

const MIN_PASSWORD = 6;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt:${salt}:${crypto.scryptSync(String(password), salt, KEY_LEN).toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [alg, salt, hash] = String(stored || '').split(':');
  if (alg !== 'scrypt' || !salt || !hash || !password) return false;
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== KEY_LEN) return false;
  // Comparación en tiempo constante
  return crypto.timingSafeEqual(crypto.scryptSync(String(password), salt, KEY_LEN), expected);
}

module.exports = { DEFAULT_PASSWORD, MIN_PASSWORD, hashPassword, verifyPassword };
