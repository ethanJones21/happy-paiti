const ADMIN = document.body.dataset.admin === '1';
const TOKEN_KEY = 'cumple-admin-token';
const GROUPS = ['bebidas','comida','adicionales'];
const ic = (n,c='') => `<svg class="ico ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;

// Datos iniciales tomados del Excel "plantilla-final (1).xlsx"
function defaults(){
  const prods = [
    {id:'p1',name:'jugo',price:5.5,group:'bebidas'},
    {id:'p2',name:'café',price:1.9,group:'bebidas'},
    {id:'p3',name:'tamales',price:2,group:'comida'},
    {id:'p4',name:'empanadas',price:3.4,group:'comida'},
    {id:'p5',name:'jugo tarcizo',price:6.5,group:'bebidas'},
    {id:'p6',name:'lechón',price:8.5,group:'comida'},
  ];
  const raw = [
    ['KIARA',['p3']],['ELA',[]],['CARLOS',['p2','p3']],['JEFRY',['p2','p6']],
    ['SOCORRO',[],true],['JOSE',['p1','p3']],['HUGO',['p2','p6']],['JOAN',[]],
    ['JUAN',['p1','p6']],['VICENTE',['p1','p5']],['ALBERTO',['p2']],['JESUS',['p3']],
    ['ANA',['p3']],['ROBERTO',['p2','p6']],['MARCO',['p2','p6']],['MARTIN',['p2','p6']],
    ['FRANK',[]],['ANTONY',[]],['KAROLINE',['p6']],['FRED',['p4','p5']],['SARA',['p3']],
  ];
  const people = raw.map((r,i)=>({id:'u'+(i+1),name:r[0],items:Object.fromEntries(r[1].map(p=>[p,true])),paid:null,excluded:!!r[2]}));
  return {cake:80, bday:'u9', prods, people, seq:100};
}

let S = defaults();
let token = ''; try{ token = sessionStorage.getItem(TOKEN_KEY) || ''; }catch(e){}
const hdr = () => token ? {'authorization': 'Bearer '+token} : {};
function toLogin(){ try{ sessionStorage.removeItem(TOKEN_KEY); }catch(e){} location.replace('/login'); }

async function fetchState(){
  const r = await fetch('/api/state', {headers: hdr(), cache:'no-store'});
  if(r.status===401) throw new Error('auth');
  if(!r.ok) throw new Error('http '+r.status);
  const j = await r.json();
  VOTES = j.votes || {};
  return j.state;   // null si aún no hay datos
}
let VOTES = {};
const MAX_VOTES = 2;   // envíos de voto por persona (igual que en el servidor)

let saveTimer, saving = false;
function setStatus(t, bad){ const el=document.getElementById('status'); if(el){ el.textContent=t; el.style.color = bad?'var(--red)':'var(--muted)'; } }
function save(){
  if(!ADMIN) return;
  setStatus('Guardando…');
  clearTimeout(saveTimer);
  saving = true;
  saveTimer = setTimeout(async ()=>{
    try{
      const r = await fetch('/api/state', {method:'PUT', headers:{'content-type':'application/json', ...hdr()}, body: JSON.stringify(S)});
      if(r.status===401){ toLogin(); return; }
      if(!r.ok) throw 0;
      setStatus('Guardado ✓');
    }catch(e){ setStatus('Error al guardar', true); }
    finally{ saving = false; }
  }, 500);
}

// Panel: trae los votos nuevos (que marcan productos solos) sin pisar lo que el admin está editando
async function syncVotes(){
  if(saving || document.hidden) return;
  try{
    const st = await fetchState();
    if(saving || !st) return;            // si el admin empezó a editar mientras tanto, no se toca nada
    st.people.forEach(sp=>{
      const u = S.people.find(x=>x.id===sp.id); if(!u) return;
      u.items = sp.items; u.soloTorta = sp.soloTorta;
      const tr = document.querySelector(`#tbody tr[data-uid="${u.id}"]`);
      if(tr) tr.querySelectorAll('input[data-pid]').forEach(cb=>{ cb.checked = !!u.items[cb.dataset.pid]; });
    });
    refresh(); renderPoll();
  }catch(_){}
}

// Panel: sin sesión válida se redirige a /login; el contenido se muestra recién al validar el token
async function startAdmin(){
  if(!token){ toLogin(); return; }
  try{
    const st = await fetchState();
    if(st) S = st; else save();
    renderAll();
    document.body.classList.add('authed');
    setInterval(syncVotes, 10000);
  }catch(e){ if(e.message==='auth') toLogin(); else if(String(e.message).startsWith('http') || (e instanceof TypeError && /fetch/i.test(e.message))) alert('No se pudo conectar con la base de datos'); else { console.error(e); alert('Error al mostrar el panel: '+e.message); } }
}
const uid = p => p + (++S.seq);

const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
const fmt = x => (Math.round(x*100)/100).toFixed(2);
const proper = s => s.trim().toLowerCase().replace(/(^|\s)\S/g, c=>c.toUpperCase());
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');

// ---- Lógica (misma que el Excel) ----
function calc(){
  const price = Object.fromEntries(S.prods.map(p=>[p.id,+p.price||0]));
  const lineOf = u => Object.fromEntries(S.prods.map(p=>[p.id, u.items[p.id] ? price[p.id] : 0]));
  const bd = S.people.find(u=>u.id===S.bday);
  const isPayer = u => !u.excluded && u.id!==S.bday;
  const payers = S.people.filter(isPayer).length;                          // aportantes
  const bdayItems = bd ? S.prods.reduce((a,p)=>a+lineOf(bd)[p.id],0) : 0;  // lo que consumió el cumpleañero
  const torta = payers ? (+S.cake||0)/payers : 0;                          // torta / aportantes
  const desayuno = payers ? bdayItems/payers : 0;                          // desayuno del cumpleañero / aportantes
  const rows = S.people.map(u=>{
    const lines = lineOf(u);
    const pay = isPayer(u);
    const t = pay ? r2(S.prods.reduce((a,p)=>a+lines[p.id],0) + torta + desayuno) : 0;
    const paid = u.paid==null||u.paid==='' ? 0 : +u.paid;
    let st;
    if(u.id===S.bday) st='Cumpleañero';
    else if(u.excluded) st='Excluido';
    else st = r2(paid)===r2(t) ? 'Sí' : 'No';
    return {u, lines, pay, total:t, paid, st, torta: pay?torta:0, desayuno: pay?desayuno:0};
  });
  return {rows, payers, bdayItems, torta, desayuno, bd, price};
}

// Icono flotante junto al nombre de quien votó "solo torta" (no es una columna)
const cakeBadge = u => `<span class="cakebadge" role="img" aria-label="Solo torta" title="Solo torta" ${u.soloTorta?'':'hidden'}>🍰</span>`;

// Panel: botón para que el admin marque o quite "solo torta" (su estado lo pinta refresh)
const cakeBtn = `<button type="button" class="cakebtn" data-cake aria-pressed="false">🍰 Solo torta</button>`;

// ---- Render ----
function renderProds(){
  $('prods').innerHTML = S.prods.map(p=>`
    <div class="prod" data-pid="${p.id}">
      <input type="text" data-k="name" value="${esc(p.name)}" aria-label="Nombre del producto">
      <select data-k="group" aria-label="Grupo">${GROUPS.map(g=>`<option ${g===p.group?'selected':''}>${g}</option>`).join('')}</select>
      <input type="number" data-k="price" min="0" step="0.01" inputmode="decimal" value="${p.price}" aria-label="Precio unitario">
      <button class="iconbtn" data-del="${p.id}" aria-label="Quitar ${esc(p.name)}" title="Quitar producto">${ic('x')}</button>
    </div>`).join('');
}

function renderBdaySelect(){
  $('bday').innerHTML = `<option value="">— ninguno —</option>` +
    S.people.map(u=>`<option value="${u.id}" ${u.id===S.bday?'selected':''}>${esc(u.name.trim()||'(sin nombre)')}</option>`).join('');
}

// Participantes: lista con correo (privado). Sin correo se muestra el botón "Agregar correo"
function renderPeople(){
  const ul = $('plist'); if(!ul) return;
  ul.innerHTML = S.people.map((u,i)=>`
    <li data-uid="${u.id}">
      <span class="idx">${i+1}</span>
      <span class="pn2">${esc(u.name.trim()||'(sin nombre)')}</span>
      ${u.email ? `<input type="email" data-email value="${esc(u.email)}" aria-label="Correo de ${esc(u.name.trim()||'participante')}" autocomplete="off">`
        : `<button class="btn" data-addmail type="button">${ic('plus')}Agregar correo</button>`}
      ${u.id===S.bday?'<span class="tag">Cumpleañero</span>':(u.excluded?'<span class="tag">Excluido</span>':'')}
    </li>`).join('');
  $('plistEmpty').hidden = S.people.length>0;
}

// Vista pública: sólo lectura (productos marcados, total y si pagó)
function renderPublic(){
  const C = calc();
  const groups = [];
  S.prods.forEach(p=>{
    const last = groups[groups.length-1];
    if(last && last.g===p.group) last.n++; else groups.push({g:p.group,n:1});
  });
  const starts = new Set(); let acc=0; groups.forEach(g=>{ starts.add(acc); acc+=g.n; });
  const gs = i => starts.has(i) ? ' gs' : '';
  $('thead').innerHTML = `
    <tr>
      <th rowspan="2" class="sticky">Colaboradores</th>
      ${groups.map(x=>`<th colspan="${x.n}" class="grp gs">${x.g}</th>`).join('')}
      <th colspan="2" class="grp gs">Reparto</th>
      <th rowspan="2" class="gs">Total</th>
      <th rowspan="2" class="gs">¿Pagó?</th>
    </tr>
    <tr>${S.prods.map((p,i)=>`<th class="${gs(i).trim()}"><div class="pn">${esc(p.name)}</div><div class="pp">${fmt(+p.price||0)}</div></th>`).join('')}
      <th class="gs" title="Cuota de la torta">torta</th>
      <th title="${C.bd ? 'Lo que consumió '+esc(proper(C.bd.name))+', repartido entre los aportantes' : 'Cuota del cumpleañero'}">desayuno</th>
    </tr>`;
  $('tbody').innerHTML = C.rows.map((r,idx)=>{
    const st = r.st==='Sí' ? `<span class="pill p-si">${ic('check')}Sí</span>`
      : r.st==='No' ? `<span class="pill p-no">No</span>`
      : r.st==='Cumpleañero' ? `<span class="pill p-bd">Cumpleañero</span>`
      : `<span class="pill p-ex">Excluido</span>`;
    return `<tr class="${r.u.id===S.bday?'bday':(r.u.excluded?'excl':'')}">
      <td class="sticky name"><div class="nm"><span class="idx">${idx+1}</span><span class="pname">${esc(r.u.name)}</span>${cakeBadge(r.u)}</div></td>
      ${S.prods.map((p,i)=>`<td class="chkc${gs(i)}"><span class="chk">${r.u.items[p.id]?ic('check'):''}</span></td>`).join('')}
      <td class="num gs">${r.pay?fmt(r.torta):''}</td>
      <td class="num">${r.pay?fmt(r.desayuno):''}</td>
      <td class="tot gs">${r.pay?fmt(r.total):''}</td>
      <td class="gs">${st}</td>
    </tr>`;
  }).join('');
  $('tfoot').innerHTML = '';
  $('title').textContent = C.bd ? 'Cumpleaños de '+proper(C.bd.name) : 'Colaboración de cumpleaños';
  $('empty').hidden = S.people.length>0;
}

function renderTable(){
  const groups = [];
  S.prods.forEach(p=>{
    const last = groups[groups.length-1];
    if(last && last.g===p.group) last.n++; else groups.push({g:p.group,n:1});
  });
  const starts = new Set(); let acc=0; groups.forEach(g=>{ starts.add(acc); acc+=g.n; });
  const gs = i => starts.has(i) ? ' gs' : '';

  $('thead').innerHTML = `
    <tr>
      <th rowspan="2" class="sticky">Colaboradores</th>
      ${groups.map(x=>`<th colspan="${x.n}" class="grp gs">${x.g}</th>`).join('')}
      <th colspan="2" class="grp gs">Reparto</th>
      <th rowspan="2" class="gs">Total</th>
      <th colspan="3" class="grp gs">Pago</th>
      <th rowspan="2" class="gs" title="Excluido: no participa en el reparto">Excl.</th>
      <th rowspan="2"><span class="sr">Quitar</span></th>
    </tr>
    <tr>
      ${S.prods.map((p,i)=>`<th class="${gs(i).trim()}"><div class="pn">${esc(p.name)}</div><div class="pp">${fmt(+p.price||0)}</div></th>`).join('')}
      <th class="gs">torta</th><th id="hDes">desayuno</th>
      <th class="gs">Pagó (monto)</th><th>¿Pagó?</th><th>Saldo</th>
    </tr>`;

  $('tbody').innerHTML = S.people.map((u,idx)=>`
    <tr data-uid="${u.id}">
      <td class="sticky name"><div class="nm"><span class="idx">${idx+1}</span><input type="text" data-k="name" value="${esc(u.name)}" aria-label="Nombre de la persona ${idx+1}" placeholder="Nombre">${cakeBtn}</div></td>
      ${S.prods.map((p,i)=>`<td class="chkc${gs(i)}"><label class="chk"><input type="checkbox" data-pid="${p.id}" aria-label="${esc(p.name)}" ${u.items[p.id]?'checked':''} ${u.excluded?'disabled':''}></label></td>`).join('')}
      <td class="num gs" data-c="torta"></td>
      <td class="num" data-c="des"></td>
      <td class="tot gs" data-c="total"></td>
      <td class="paid gs">${(u.excluded||u.id===S.bday)?'':`<div class="paidbox"><input type="number" data-k="paid" min="0" step="0.01" inputmode="decimal" value="${u.paid==null?'':u.paid}" aria-label="Monto pagado"><button class="payfull" data-payfull title="Marcar como pagado completo" aria-label="Marcar como pagado completo">${ic('check')}</button></div>`}</td>
      <td data-c="st"></td>
      <td data-c="saldo"></td>
      <td class="exc gs">${u.id===S.bday?'':`<input type="checkbox" data-k="excluded" ${u.excluded?'checked':''} aria-label="Excluido del reparto">`}</td>
      <td><button class="iconbtn" data-delp="${u.id}" aria-label="Quitar persona" title="Quitar persona">${ic('x')}</button></td>
    </tr>`).join('');

  $('tfoot').innerHTML = `<tr><td class="sticky">Total</td>
    ${S.prods.map((p,i)=>`<td class="${gs(i).trim()}" data-tp="${p.id}"></td>`).join('')}
    <td class="gs" data-t="torta"></td><td data-t="des"></td><td class="gs" data-t="total"></td>
    <td class="gs" data-t="paid"></td><td></td><td data-t="saldo"></td><td class="gs"></td><td></td></tr>`;
  $('empty').hidden = S.people.length>0;
  refresh();
}

// Actualiza sólo valores calculados (no reconstruye inputs, así no se pierde el foco)
function refresh(){
  const C = calc();
  const bname = C.bd ? proper(C.bd.name) : '';
  $('title').textContent = bname ? 'Cumpleaños de '+bname : 'Colaboración de cumpleaños';
  const hDes = $('hDes'); if(hDes) hDes.title = bname ? 'Lo que consumió '+bname+', repartido entre los aportantes' : 'Lo que consumió el cumpleañero, repartido entre los aportantes';
  const trs = $('tbody').children;
  const tot = {torta:0,des:0,total:0,paid:0,saldo:0}, tp = {};
  C.rows.forEach((r,i)=>{
    const tr = trs[i]; if(!tr) return;
    tr.className = r.u.id===S.bday ? 'bday' : (r.u.excluded ? 'excl' : '');
    S.prods.forEach(p=>{ const el = tr.querySelector(`[data-amt="${p.id}"]`); if(el) el.textContent = fmt(r.lines[p.id]); tp[p.id]=(tp[p.id]||0)+r.lines[p.id]; });
    const ck = tr.querySelector('[data-cake]');
    ck.hidden = !r.pay;                       // ni excluidos ni cumpleañero
    ck.setAttribute('aria-pressed', !!r.u.soloTorta);
    ck.title = r.u.soloTorta ? 'Quitar "solo torta"' : 'Marcar que quiere solo torta (quita su bebida y comida)';
    tr.querySelector('[data-c=torta]').textContent = fmt(r.torta);
    tr.querySelector('[data-c=des]').textContent = fmt(r.desayuno);
    tr.querySelector('[data-c=total]').textContent = fmt(r.total);
    const st = tr.querySelector('[data-c=st]');
    st.innerHTML = r.st==='Sí' ? `<span class="pill p-si">${ic('check')}Sí</span>`
      : r.st==='No' ? `<span class="pill p-no">No</span>`
      : r.st==='Cumpleañero' ? `<span class="pill p-bd">Cumpleañero</span>`
      : `<span class="pill p-ex">Excluido</span>`;
    const saldo = r.pay ? r2(r.total - r.paid) : 0;
    const sd = tr.querySelector('[data-c=saldo]');
    sd.className = 'saldo ' + (saldo>0?'falta':saldo<0?'sobra':'');
    sd.textContent = !r.pay || saldo===0 ? '' : (saldo>0 ? 'falta ' : 'sobra ') + fmt(Math.abs(saldo));
    const pf = tr.querySelector('[data-payfull]'); if(pf) pf.hidden = !r.pay || r.st==='Sí';
    tot.torta+=r.torta; tot.des+=r.desayuno; tot.total+=r.total; tot.paid+=r.pay?r.paid:0; tot.saldo+=r.pay?saldo:0;
  });
  S.prods.forEach(p=>{ const el=document.querySelector(`[data-tp="${p.id}"]`); if(el) el.textContent=fmt(tp[p.id]||0); });
  const set=(k,v)=>{const el=document.querySelector(`[data-t="${k}"]`); if(el) el.textContent=fmt(v)};
  set('torta',tot.torta); set('des',tot.des); set('total',tot.total); set('paid',tot.paid);
  const tsd = document.querySelector('[data-t=saldo]'); if(tsd) tsd.textContent = tot.saldo>0 ? 'falta '+fmt(tot.saldo) : '';

  const pagaron = C.rows.filter(r=>r.st==='Sí').length;
  const pend = Math.max(0, tot.total - tot.paid);
  const pct = tot.total>0 ? Math.min(100, tot.paid/tot.total*100) : 0;
  $('sumLine').innerHTML = `<b>${pagaron} de ${C.payers}</b> ya pagaron. Recaudado <b class="g">${fmt(tot.paid)}</b> de <b>${fmt(tot.total)}</b>` +
    (pend>0 ? `; faltan <b class="r">${fmt(pend)}</b>.` : (tot.total>0 ? '. <b class="g">Todo recaudado.</b>' : '.'));
  const bar = $('bar'); bar.firstElementChild.style.width = pct+'%';
  bar.setAttribute('aria-valuenow', Math.round(pct)); bar.setAttribute('aria-valuemin',0); bar.setAttribute('aria-valuemax',100);
  $('facts').innerHTML = `<b>${C.payers}</b> aportantes de ${S.people.length} · torta <b>${fmt(C.torta)}</b> c/u` +
    (bname ? ` · desayuno de ${esc(bname)} <b>${fmt(C.desayuno)}</b> c/u` : '');

  $('rules').textContent = `Aportantes = personas − excluidos − cumpleañero. La torta y lo que consumió el cumpleañero se dividen entre los aportantes. Total = productos marcados + torta + desayuno, redondeado a 2 decimales. "Sí" cuando el monto pagado es igual al total.`;
}

// Corrige datos guardados antes y agrupa los productos por grupo (bebidas, comida, adicionales)
function normalize(){
  S.poll = {open: !(S.poll && S.poll.open===false)};   // formato viejo traía pregunta y opciones: ya no se usan
  S.prods.forEach(p=>{
    if(p.id==='p5' && p.group==='adicionales') p.group='bebidas';
    if(p.id==='p6' && p.group==='adicionales') p.group='comida';
  });
  const rank = g => { const i=GROUPS.indexOf(g); return i<0?GROUPS.length:i; };
  S.prods = S.prods.map((p,i)=>[p,i]).sort((a,b)=>rank(a[0].group)-rank(b[0].group)||a[1]-b[1]).map(x=>x[0]);
}

// ---- Votación ----
// Preguntas fijas: las opciones son los productos del grupo, así que siguen a la lista de productos
const QUESTIONS = [
  {group:'bebidas', q:'¿Qué bebida deseas?'},
  {group:'comida',  q:'¿Qué comida deseas?'},
];
const pollQs = () => QUESTIONS
  .map(x=>({...x, opts:S.prods.filter(p=>p.group===x.group && p.name.trim())}))
  .filter(x=>x.opts.length);

function renderPoll(){
  const qs = pollQs();
  const vb = $('voteBtn'); if(vb) vb.hidden = !(S.poll.open && qs.length);   // botón junto al título (vista pública)
  const box = $('pollbox'); if(!box) return;                                  // el panel de resultados sólo existe en el admin
  if(!qs.length){ box.hidden = true; return; }
  box.hidden = false;
  $('pollTitle').textContent = 'Votación';
  $('pollMeta').textContent = S.poll.open ? 'Votación abierta' : 'Votación cerrada';
  $('pollRes').innerHTML = qs.map(x=>{
    const total = x.opts.reduce((a,p)=>a+(VOTES[p.id]||0),0);
    return `<div class="pq"><h3>${x.q} <span class="facts">${total} ${total===1?'voto':'votos'}</span></h3>` +
      x.opts.map(p=>{
        const n = VOTES[p.id]||0, pct = total ? Math.round(n/total*100) : 0;
        return `<div class="popt"><div class="pl"><span>${esc(p.name)}</span><b>${n}</b></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
      }).join('') + `</div>`;
  }).join('');
}

function renderAll(){
  normalize();
  if(!ADMIN){ renderPublic(); renderPoll(); return; }
  renderProds(); renderBdaySelect(); renderPeople(); $('cake').value = S.cake; renderTable(); $('popen').checked = !!S.poll.open; renderPoll();
}

// Esqueleto de la tabla mientras responde la base (renderPublic lo reemplaza)
function renderSkeleton(){
  const cols = 10, bar = w => `<span class="sk" style="width:${w}"></span>`;
  const row = (tag, first) => `<tr><${tag} class="sticky">${first}</${tag}>${`<${tag}>${bar('34px')}</${tag}>`.repeat(cols)}</tr>`;
  $('thead').innerHTML = row('th', bar('90px'));
  $('tbody').innerHTML = Array.from({length:8}, (_,i)=>row('td', bar([96,72,110,84][i%4]+'px'))).join('');
  $('empty').hidden = true;
  $('tw').setAttribute('aria-busy','true');
}

// ---- Arranque ----
if(ADMIN){ startAdmin(); }
else {
  // Nunca se pintan los datos de ejemplo de defaults(): hasta que responda la base sólo se ve el aviso
  S = {cake:0, bday:'', prods:[], people:[], seq:100};
  let loaded = false;
  const done = t => { $('tw').removeAttribute('aria-busy'); $('empty').textContent = t; };
  const pull = () => fetchState()
    .then(st=>{ if(st) S = st; loaded = true; done('Aún no hay personas.'); renderAll(); })
    .catch(()=>{
      if(loaded) return;   // si ya había datos, se conservan
      $('thead').innerHTML = $('tbody').innerHTML = '';
      done('No se pudieron cargar los datos. Pulsa Refrescar.'); $('empty').hidden = false;
    });
  renderSkeleton();
  pull();
  setInterval(()=>{ if(!document.hidden) pull(); }, 30000);
  // Al volver a la pestaña se actualiza en el acto (el navegador pausa los timers en segundo plano)
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) pull(); });
  // Botón "Refrescar": vuelve a leer sólo los datos y redibuja la tabla, sin recargar la página
  const rb = $('refreshBtn');
  rb.addEventListener('click', async ()=>{
    if(rb.disabled) return;
    const txt = rb.textContent;
    rb.disabled = true; rb.classList.add('loading'); rb.textContent = 'Actualizando…';
    if(!loaded) renderSkeleton();
    try{ await pull(); }finally{ rb.disabled = false; rb.classList.remove('loading'); rb.textContent = txt; }
  });
}

// ---- Votar (vista pública) ----
if(!ADMIN){
  const dlg = $('voteDlg'), msg = $('voteMsg');
  $('voteBtn').addEventListener('click',()=>{
    $('voteQ').textContent = 'Tu voto';
    $('voteOpts').innerHTML = pollQs().map(x=>`<fieldset class="vq"><legend>${x.q}</legend>` +
      x.opts.map(p=>`<label class="vopt"><input type="radio" name="pick-${x.group}" value="${p.id}"> ${esc(p.name)}</label>`).join('') +
      `</fieldset>`).join('') +
      `<label class="vopt vcake"><input type="checkbox" id="voteCake"> 🍰 Solo torta</label>`;
    msg.textContent = ''; msg.classList.remove('sending'); $('voteEmail').value = ''; dlg.showModal(); $('voteName').focus();
  });
  $('voteCancel').addEventListener('click',()=>dlg.close());
  // "Solo torta" y las bebidas/comidas se excluyen entre sí
  $('voteOpts').addEventListener('change',e=>{
    if(e.target.id!=='voteCake') $('voteCake').checked = false;
    else if(e.target.checked) $('voteOpts').querySelectorAll('input[type=radio]').forEach(r=>{ r.checked = false; });
  });
  $('voteForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const picks = {};
    QUESTIONS.forEach(x=>{ const c = dlg.querySelector(`input[name=pick-${x.group}]:checked`); if(c) picks[x.group] = c.value; });
    const soloTorta = $('voteCake').checked;
    const err = t => { msg.classList.remove('sending'); msg.textContent = t; };
    if(!$('voteName').value.trim()){ err('Escribe tu nombre.'); return; }
    if(!$('voteEmail').value.trim()){ err('Escribe tu correo.'); return; }
    if(!soloTorta && !Object.keys(picks).length){ err('Elige al menos una opción.'); return; }
    msg.textContent = 'Enviando…'; msg.classList.add('sending');
    const sendBtn = $('voteSend'), sendTxt = sendBtn.textContent;
    sendBtn.disabled = true; sendBtn.classList.add('loading'); sendBtn.textContent = 'Enviando…';
    try{
      const r = await fetch('/api/vote',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:$('voteName').value,email:$('voteEmail').value,picks,soloTorta})});
      const j = await r.json().catch(()=>({}));
      if(r.status===404){ err('El nombre y el correo no coinciden con ningún participante.'); return; }
      if(r.status===403 && j.error==='vote limit'){ err('Ya usaste tus '+MAX_VOTES+' votos.'); return; }
      if(r.status===403 && j.error==='excluded'){ err('Estás excluido del reparto, por lo que no puedes votar.'); return; }
      if(r.status===403){ err(j.error==='birthday person' ? 'Eres el cumpleañero: tu pedido lo elige el organizador.' : 'La votación está cerrada.'); return; }
      if(!r.ok) throw 0;
      dlg.close();
      // El voto ya marcó el producto en la tabla: se vuelve a leer para mostrarlo
      try{ const st = await fetchState(); if(st) S = st; }catch(_){}
      renderAll();
      alert('¡Gracias por votar, '+proper(j.name)+'!');
    }catch(_){ err('No se pudo enviar el voto. Intenta de nuevo.'); }
    finally{ sendBtn.disabled = false; sendBtn.classList.remove('loading'); sendBtn.textContent = sendTxt; }
  });
}

// ---- Eventos (sólo panel de administración) ----
if(ADMIN){
$('popen').addEventListener('change',e=>{ S.poll.open = e.target.checked; save(); renderPoll(); });
$('bday').addEventListener('change',e=>{ S.bday = e.target.value; save(); refresh(); renderPeople(); renderTable(); });

$('plist').addEventListener('click',e=>{
  const b = e.target.closest('[data-addmail]'); if(!b) return;
  const inp = document.createElement('input');
  inp.type = 'email'; inp.dataset.email = ''; inp.placeholder = 'correo@ejemplo.com'; inp.autocomplete = 'off';
  inp.setAttribute('aria-label','Correo de '+(S.people.find(x=>x.id===b.closest('li').dataset.uid)?.name.trim()||'participante'));
  b.replaceWith(inp); inp.focus();
});
$('plist').addEventListener('input',e=>{
  if(!('email' in e.target.dataset)) return;
  const u = S.people.find(x=>x.id===e.target.closest('li').dataset.uid); if(!u) return;
  u.email = e.target.value.trim(); save();
});
$('cake').addEventListener('input',e=>{ S.cake = e.target.value===''?0:+e.target.value; save(); refresh(); });

// Producto: el nombre/precio/grupo cambian los encabezados, por eso se reconstruye la tabla (la lista de productos conserva el foco)
$('prods').addEventListener('input',e=>{
  const row = e.target.closest('[data-pid]'); if(!row) return;
  const p = S.prods.find(x=>x.id===row.dataset.pid); const k = e.target.dataset.k;
  p[k] = k==='price' ? (e.target.value===''?0:+e.target.value) : e.target.value;
  if(k==='group'){ normalize(); save(); renderProds(); renderTable(); return; }
  save(); renderTable();
});
$('prods').addEventListener('click',e=>{
  const b = e.target.closest('[data-del]'); if(!b) return;
  const id = b.dataset.del;
  S.prods = S.prods.filter(p=>p.id!==id); S.people.forEach(u=>delete u.items[id]);
  save(); renderProds(); renderTable();
});
$('addProd').addEventListener('click',()=>{
  S.prods.push({id:uid('p'),name:'nuevo',price:0,group:'adicionales'}); save(); renderProds(); renderTable();
  const ins = $('prods').querySelectorAll('input[data-k=name]'); const l = ins[ins.length-1]; l.focus(); l.select();
});

$('tbody').addEventListener('input',e=>{
  const tr = e.target.closest('tr'); if(!tr) return;
  const u = S.people.find(x=>x.id===tr.dataset.uid); const t = e.target;
  if(t.dataset.pid){
    if(t.checked) u.items[t.dataset.pid]=true; else delete u.items[t.dataset.pid];
    // Si el admin le marca una bebida o comida, deja de ser "solo torta"
    if(t.checked && QUESTIONS.some(x=>x.group===S.prods.find(p=>p.id===t.dataset.pid)?.group)) u.soloTorta = false;
  }
  else if(t.dataset.k==='name'){ u.name = t.value; const sel=$('bday').value; renderBdaySelect(); $('bday').value = sel; const nm=$('plist').querySelector(`li[data-uid="${u.id}"] .pn2`); if(nm) nm.textContent = u.name.trim()||'(sin nombre)'; }
  else if(t.dataset.k==='excluded'){
    u.excluded = t.checked; save(); setTimeout(()=>{ renderPeople(); renderTable(); },0); return;
  }
  else if(t.dataset.k==='paid'){ u.paid = t.value===''?null:+t.value; }
  else if(t.dataset.k==='excluded'){ u.excluded = t.checked; }
  save(); refresh();
});
$('tbody').addEventListener('keydown',e=>{
  if(e.key!=='Enter' || e.target.dataset.k!=='paid') return;
  e.preventDefault();
  const all = [...$('tbody').querySelectorAll('input[data-k=paid]')];
  const nxt = all[all.indexOf(e.target)+1]; if(nxt){ nxt.focus(); nxt.select(); }
});
$('tbody').addEventListener('click',e=>{
  const pf = e.target.closest('[data-payfull]');
  if(pf){
    const tr = pf.closest('tr'); const u = S.people.find(x=>x.id===tr.dataset.uid);
    const row = calc().rows.find(r=>r.u.id===u.id);
    u.paid = row.total; tr.querySelector('input[data-k=paid]').value = row.total;
    save(); refresh(); return;
  }
  const ck = e.target.closest('[data-cake]');
  if(ck){
    const tr = ck.closest('tr'); const u = S.people.find(x=>x.id===tr.dataset.uid);
    u.soloTorta = !u.soloTorta;
    if(u.soloTorta) S.prods.filter(p=>QUESTIONS.some(x=>x.group===p.group)).forEach(p=>{
      delete u.items[p.id];
      const cb = tr.querySelector(`input[data-pid="${p.id}"]`); if(cb) cb.checked = false;
    });
    save(); refresh(); return;
  }
  const id = e.target.closest('[data-delp]')?.dataset.delp; if(!id) return;
  const u = S.people.find(x=>x.id===id);
  if(!confirm('¿Quitar a '+(u.name.trim()||'esta persona')+'?')) return;
  S.people = S.people.filter(x=>x.id!==id); if(S.bday===id) S.bday='';
  save(); renderBdaySelect(); renderPeople(); renderTable();
});
$('addPerson').addEventListener('click',()=>{
  S.people.push({id:uid('u'),name:'',items:{},paid:null,excluded:false}); save(); renderBdaySelect(); renderPeople(); renderTable();
  const ins = $('tbody').querySelectorAll('input[data-k=name]'); const l = ins[ins.length-1]; l.focus();
  $('tw').scrollTop = $('tw').scrollHeight;
});

$('btnLogout').addEventListener('click',toLogin);
$('btnReset').addEventListener('click',()=>{
  if(!confirm('Nuevo cumpleaños: se borran consumos, pagos, cumpleañero, torta y votos. Se conservan la lista de personas y de productos. ¿Continuar?')) return;
  S.people.forEach(u=>{ u.items = {}; u.paid = null; u.soloTorta = false; });
  S.bday = ''; S.cake = 0;
  S.poll = {open:true};
  save(); renderAll();
});
}
