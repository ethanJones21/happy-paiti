const { VOTE_GROUPS, MAX_VOTES, getDb, voteCounts } = require('../lib/db');
const { verifyPassword } = require('../lib/password');
const { clientIp, reserveAttempt } = require('../lib/ratelimit');

const LOCK_MS = 30 * 1000; // por si una función muere sin soltar el candado

const json = (status, body) => ({
  statusCode: status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

// "  Sára  " -> "sara"
const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');

// Body: { name, email, password, picks: { bebidas: 'p1', comida: 'p3' }, soloTorta }  (se puede votar una, las dos o solo torta)
exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'method not allowed' });
  let release;
  try {
    const { name, email, password, picks, soloTorta } = JSON.parse(event.body || '{}');
    const d = await getDb();
    const config = await d.collection('config').findOne({ _id: 'main' });
    const open = config && (config.pollOpen !== undefined ? config.pollOpen : !(config.poll && config.poll.open === false));
    // Evento sin votación (p. ej. Navidad): no se aceptan votos
    if (!open || config.voting === false) return json(403, { error: 'closed' });

    // Cada elección debe ser un producto del grupo que corresponde a la pregunta
    const cakeOnly = soloTorta === true; // sin bebida ni comida: se ignoran los picks
    const chosen = [];
    for (const g of VOTE_GROUPS) {
      const id = !cakeOnly && picks && picks[g];
      if (!id) continue;
      const prod = await d.collection('products').findOne({ _id: String(id), group: g });
      if (!prod) return json(400, { error: 'invalid option' });
      chosen.push({ group: g, productId: prod._id });
    }
    if (!cakeOnly && !chosen.length) return json(400, { error: 'invalid option' });

    const people = await d.collection('people').find({}).toArray();
    // Hay que coincidir en nombre, correo Y contraseña (la misma respuesta si falla cualquiera de los tres)
    const mail = String(email || '').trim().toLowerCase();
    // Fallos cada 15 minutos: 5 por IP y correo, 50 por IP (la oficina puede compartirla) y 30 por correo
    const ip = clientIp(event);
    const key = mail.slice(0, 100);
    const success = await reserveAttempt(d, [[`vote:${ip}:${key}`, 5], [`vote-ip:${ip}`, 50], [`vote-mail:${key}`, 30]]);
    if (!success) return json(429, { error: 'too many attempts' });
    const matches = people.filter(
      (p) => norm(p.name) && norm(p.name) === norm(name) && p.email && mail && p.email.toLowerCase() === mail
    );
    if (matches.length !== 1 || !verifyPassword(password, matches[0].passwordHash)) {
      await new Promise((r) => setTimeout(r, 600));
      return json(401, { error: 'invalid credentials' });
    }
    const person = matches[0];
    await success();

    // El cumpleañero no vota: lo que consume lo elige el admin en el panel
    if (config.bdayId && String(person._id) === String(config.bdayId)) return json(403, { error: 'birthday person' });

    // Los excluidos no participan en el reparto, así que tampoco votan
    if (person.excluded) return json(403, { error: 'excluded' });

    // Máximo MAX_VOTES envíos por persona, y de a uno: el candado evita que dos envíos simultáneos
    // se mezclen y dejen dos bebidas o dos comidas marcadas
    const now = new Date();
    const inc = await d.collection('people').updateOne(
      { _id: person._id, voteCount: { $not: { $gte: MAX_VOTES } }, voteLock: { $not: { $gt: now } } },
      { $inc: { voteCount: 1 }, $set: { soloTorta: cakeOnly, voteLock: new Date(now.getTime() + LOCK_MS) } }
    );
    if (!inc.matchedCount) {
      const cur = await d.collection('people').findOne({ _id: person._id });
      return cur && cur.voteCount >= MAX_VOTES ? json(403, { error: 'vote limit' }) : json(409, { error: 'busy' });
    }
    release = () => d.collection('people').updateOne({ _id: person._id }, { $unset: { voteLock: '' } });

    // Cada envío reemplaza el voto anterior: si ahora no eligió algo de un grupo, se borra lo que tenía ahí
    for (const g of VOTE_GROUPS.filter((g) => !chosen.some((c) => c.group === g))) {
      await d.collection('votes').deleteOne({ _id: `${person._id}:${g}` });
      const groupIds = (await d.collection('products').find({ group: g }).toArray()).map((p) => p._id);
      await d.collection('consumptions').deleteMany({ personId: person._id, productId: { $in: groupIds } });
    }

    // Un voto por persona y por pregunta; si vota otra vez, cambia su voto
    for (const c of chosen) {
      await d.collection('votes').updateOne(
        { _id: `${person._id}:${c.group}` },
        { $set: { personId: person._id, group: c.group, productId: c.productId, name: person.name, updatedAt: new Date() } },
        { upsert: true }
      );
      // La tabla se actualiza sola: queda marcado sólo el producto elegido de ese grupo
      const groupIds = (await d.collection('products').find({ group: c.group }).toArray()).map((p) => p._id);
      await d.collection('consumptions').deleteMany({ personId: person._id, productId: { $in: groupIds } });
      await d.collection('consumptions').replaceOne(
        { _id: `${person._id}:${c.productId}` },
        { _id: `${person._id}:${c.productId}`, personId: person._id, productId: c.productId },
        { upsert: true }
      );
    }
    return json(200, { ok: true, votes: await voteCounts(d), name: person.name });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'server error' });
  } finally {
    if (release) await release().catch((e) => console.error(e));
  }
};
