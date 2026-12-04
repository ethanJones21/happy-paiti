const { MongoClient } = require('mongodb');

// Colecciones:
//   config        1 documento (_id 'main'): torta, cumpleañero, contador de ids, votación abierta/cerrada
//   products      { _id, name, price, group, order }
//   people        { _id, name, email, passwordHash, paid, excluded, voteCount, soloTorta, order }   (email: privado, sólo lo ve el admin; sirve para validar el voto)
//   consumptions  { _id 'personId:productId', personId, productId }   <- qué consumió cada persona
//   votes         { _id 'personId:grupo', personId, group, productId, name }
//                 Votación fija: una pregunta por grupo (bebidas, comida); las opciones son los productos del grupo.
// (`state` y `options` son de la versión vieja; `state` sólo se lee una vez para migrar)

const VOTE_GROUPS = ['bebidas', 'comida'];
const MAX_VOTES = 2; // envíos de voto por persona (se reinicia al cambiar de cumpleañero)
const GROUPS = [...VOTE_GROUPS, 'adicionales'];

// Los ids terminan dentro del HTML: sólo letras, números, guion y guion bajo
const isId = (v) => /^[\w-]{1,40}$/.test(String(v));
const validIds = (s) => [...s.people, ...s.prods].every((x) => x && isId(x.id)) && (!s.bday || isId(s.bday));

let client;
async function getDb() {
  // Hasta 3 intentos: si la conexión reutilizada quedó muerta (función congelada) o el cluster está
  // despertando, se descarta el cliente y se vuelve a conectar desde cero.
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      if (!client) {
        client = new MongoClient(process.env.MONGODB_URI, {
          serverSelectionTimeoutMS: 3000, connectTimeoutMS: 3000, maxPoolSize: 5,
        });
      }
      await client.connect();
      const d = client.db(process.env.DB_NAME || 'cumple');
      await d.command({ ping: 1 }); // detecta sockets muertos antes de usarlos
      return d;
    } catch (e) {
      lastErr = e;
      const old = client; client = null;
      if (old) old.close().catch(() => {});
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr;
}

// Reemplaza el contenido de una colección con `docs` (upsert de los nuevos, borra los que sobran)
async function sync(col, docs) {
  if (docs.length) {
    await col.bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));
  }
  await col.deleteMany({ _id: { $nin: docs.map((d) => d._id) } });
}

async function saveState(d, s) {
  const prods = s.prods.map((p, i) => ({
    _id: String(p.id), name: String(p.name || ''), price: +p.price || 0, group: GROUPS.includes(p.group) ? p.group : 'adicionales', order: i,
  }));
  // El correo se puede haber puesto directo en la base: si el cliente no lo manda, se conserva el que había
  const prevPeople = await d.collection('people').find({}).toArray();
  const prevEmail = Object.fromEntries(prevPeople.map((p) => [p._id, p.email || '']));
  // La contraseña (hasheada) sólo se carga en la base: hay que conservarla al guardar desde el panel
  const prevHash = Object.fromEntries(prevPeople.map((p) => [p._id, p.passwordHash]));
  // El contador de votos lo lleva el servidor (el cliente no lo manda); vuelve a cero si cambia el cumpleañero
  const prevCfg = await d.collection('config').findOne({ _id: 'main' });
  // Un evento nuevo (otro eventId) empieza de cero: sin votos y con el contador en cero
  const eventChanged = !!prevCfg && String(prevCfg.eventId || '') !== String(s.eventId || '');
  const bdayChanged = eventChanged || (!!prevCfg && String(prevCfg.bdayId || '') !== String(s.bday || ''));
  const prevVotes = Object.fromEntries(prevPeople.map((p) => [p._id, p.voteCount || 0]));
  const prevSolo = Object.fromEntries(prevPeople.map((p) => [p._id, !!p.soloTorta]));
  // Quien tiene marcada una bebida o comida ya no es "solo torta"
  const voteProds = prods.filter((p) => VOTE_GROUPS.includes(p.group)).map((p) => p._id);
  const people = s.people.map((p, i) => ({
    _id: String(p.id), name: String(p.name || ''),
    email: String(p.email !== undefined ? p.email : prevEmail[String(p.id)] || '').trim().toLowerCase(),
    excluded: !!p.excluded,
    ...(prevHash[String(p.id)] && { passwordHash: prevHash[String(p.id)] }),
    soloTorta: !!(p.soloTorta !== undefined ? p.soloTorta : prevSolo[String(p.id)]) && !voteProds.some((id) => p.items && p.items[id]),
    voteCount: bdayChanged ? 0 : prevVotes[String(p.id)] || 0,
    paid: p.paid == null || p.paid === '' ? null : +p.paid, order: i,
  }));
  const prodIds = new Set(prods.map((p) => p._id));
  const consumptions = [];
  s.people.forEach((p) => {
    Object.keys(p.items || {}).forEach((pid) => {
      if (p.items[pid] && prodIds.has(pid)) {
        consumptions.push({ _id: `${p.id}:${pid}`, personId: String(p.id), productId: pid });
      }
    });
  });
  const config = {
    _id: 'main', cake: +s.cake || 0, bdayId: s.bday || '', seq: +s.seq || 100,
    // Evento actual: nombre, si tiene votación (sin votación los precios se dividen entre todos) e id para detectar uno nuevo
    name: String(s.name || '').slice(0, 60), voting: s.voting !== false, eventId: String(s.eventId || '').slice(0, 40),
    pollOpen: !(s.poll && s.poll.open === false), updatedAt: new Date(),
    // Plantillas para reusar un evento: sólo título, si tiene votación y productos (nombre, precio, grupo).
    // Si el cliente no las manda, se conservan las que había
    templates: Array.isArray(s.templates) ? s.templates.filter((t) => t && isId(t.id)).map((t) => ({
      id: String(t.id), name: String(t.name || '').slice(0, 60), title: String(t.title || '').slice(0, 60), voting: t.voting !== false,
      prods: (Array.isArray(t.prods) ? t.prods : []).map((p) => ({
        name: String((p && p.name) || '').slice(0, 60), price: +(p && p.price) || 0, group: p && GROUPS.includes(p.group) ? p.group : 'adicionales',
      })),
    })) : (prevCfg && prevCfg.templates) || [],
  };

  await sync(d.collection('products'), prods);
  await sync(d.collection('people'), people);
  await sync(d.collection('consumptions'), consumptions);

  // Votos huérfanos (producto/persona borrados, producto que cambió de grupo, formato viejo) se descartan
  const votes = d.collection('votes');
  if (eventChanged || config.voting === false) await votes.deleteMany({});
  await votes.deleteMany({ group: { $nin: VOTE_GROUPS } });
  for (const g of VOTE_GROUPS) {
    await votes.deleteMany({ group: g, productId: { $nin: prods.filter((p) => p.group === g).map((p) => p._id) } });
  }
  await votes.deleteMany({ personId: { $nin: people.map((p) => p._id) } });

  await d.collection('config').replaceOne({ _id: 'main' }, config, { upsert: true });
}

// Devuelve el estado con la misma forma que usa el front, o null si aún no hay datos
async function loadState(d) {
  const config = await d.collection('config').findOne({ _id: 'main' });
  if (!config) {
    const legacy = await d.collection('state').findOne({ _id: 'main' });
    if (!legacy || !legacy.state) return null;
    await saveState(d, legacy.state); // migración única desde el documento viejo
    return loadState(d);
  }
  const [prods, people, cons] = await Promise.all([
    d.collection('products').find({}).sort({ order: 1 }).toArray(),
    d.collection('people').find({}).sort({ order: 1 }).toArray(),
    d.collection('consumptions').find({}).toArray(),
  ]);
  const items = {};
  cons.forEach((c) => { (items[c.personId] = items[c.personId] || {})[c.productId] = true; });
  // Compatibilidad: la versión anterior guardaba config.poll.open
  const open = config.pollOpen !== undefined ? config.pollOpen : !(config.poll && config.poll.open === false);
  return {
    name: config.name || '', voting: config.voting !== false, eventId: config.eventId || '', templates: config.templates || [],
    cake: config.cake, bday: config.bdayId, seq: config.seq,
    prods: prods.map((p) => ({ id: p._id, name: p.name, price: p.price, group: p.group })),
    people: people.map((p) => ({ id: p._id, name: p.name, email: p.email || '', voteCount: p.voteCount || 0, soloTorta: !!p.soloTorta, items: items[p._id] || {}, paid: p.paid, excluded: p.excluded })),
    poll: { open },
  };
}

// { productId: cantidad de votos }
async function voteCounts(d) {
  const rows = await d.collection('votes').aggregate([
    { $match: { productId: { $exists: true } } },
    { $group: { _id: '$productId', n: { $sum: 1 } } },
  ]).toArray();
  return Object.fromEntries(rows.map((r) => [r._id, r.n]));
}

module.exports = { VOTE_GROUPS, MAX_VOTES, getDb, loadState, saveState, validIds, voteCounts };
