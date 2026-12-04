// Límite de intentos fallidos, guardado en Mongo (las funciones no comparten memoria).
// attempts { _id: clave, n: intentos, exp: fin de la ventana }
const WINDOW_MS = 15 * 60 * 1000;

let indexed = false;

// IP que informa Netlify (no se usa x-forwarded-for porque el cliente puede falsearla)
const clientIp = (event) => (event.headers && event.headers['x-nf-client-connection-ip']) || 'local';

// rules: [[clave, máximo], ...] de la más específica a la más general.
// El intento se cuenta ANTES de revisar la contraseña: así los envíos en paralelo no se cuelan.
// Devuelve null si está bloqueado, o una función a llamar cuando la contraseña fue correcta.
async function reserveAttempt(d, rules) {
  const col = d.collection('attempts');
  if (!indexed) {
    await col.createIndex({ exp: 1 }, { expireAfterSeconds: 0 }); // Mongo borra solo las ventanas vencidas
    indexed = true;
  }
  const now = new Date();
  const active = { $gt: ['$exp', now] };
  for (const [key, max] of rules) {
    const doc = await col.findOneAndUpdate(
      { _id: key },
      [{ $set: {
        n: { $cond: [active, { $add: ['$n', 1] }, 1] },
        exp: { $cond: [active, '$exp', new Date(now.getTime() + WINDOW_MS)] },
      } }],
      { upsert: true, returnDocument: 'after' }
    );
    if (doc.n > max) return null; // si ya está bloqueado, no suma en las reglas siguientes
  }
  // Acierto: se limpia el contador propio y los generales sólo descuentan este intento
  return async () => {
    const [[own], ...shared] = rules;
    await col.deleteOne({ _id: own });
    for (const [key] of shared) await col.updateOne({ _id: key }, { $inc: { n: -1 } });
  };
}

module.exports = { clientIp, reserveAttempt };
