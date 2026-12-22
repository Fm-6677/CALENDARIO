// Logica di sincronizzazione senza browser né rete, condivisa con la funzione server e i test.
//
// Lo "stato" ricorda, per ogni elemento, l'ultima versione conosciuta:
//   items["events:<id>"] = { j: JSON o null se eliminato, t: ora della modifica, d: 1 se da inviare }
export const LISTS = ['events', 'notes', 'contacts'];
export const MAPS = ['eventOverrides', 'holidayOverrides'];
export const KINDS = [...LISTS, ...MAPS];
export const MAX_ITEM_CHARS = 900_000;
export const MAX_BATCH_ITEMS = 200;
const MAX_BATCH_CHARS = 1_500_000;

export const emptyState = (user = null) => ({ user, rev: 0, linked: false, items: {} });
const keyOf = (kind, id) => kind + ':' + id;
const split = key => { const i = key.indexOf(':'); return [key.slice(0, i), key.slice(i + 1)]; };

function records(data) {
  const out = new Map();
  for (const kind of LISTS) for (const v of data[kind] || []) if (v?.id) out.set(keyOf(kind, v.id), v);
  for (const kind of MAPS) for (const [id, v] of Object.entries(data[kind] || {})) if (v) out.set(keyOf(kind, id), v);
  return out;
}

/** Confronta l'agenda con lo stato e segna ciò che è stato creato, modificato o eliminato. */
export function track(data, state, now = Date.now()) {
  const current = records(data);
  for (const [key, value] of current) {
    const j = JSON.stringify(value), known = state.items[key];
    if (known?.j === j) continue;
    // Al primo collegamento non si sa quando è nato un elemento: in caso di conflitto prevale il cloud,
    // salvo per le note, che conservano la data di modifica.
    const t = state.linked ? now : Date.parse(value.updated) || 1;
    state.items[key] = { j, t: known ? Math.max(t, known.t + 1) : t, d: 1 };
  }
  for (const [key, known] of Object.entries(state.items)) {
    if (known.j !== null && !current.has(key)) state.items[key] = { j: null, t: Math.max(now, known.t + 1), d: 1 };
  }
}

/** Prossimo gruppo di modifiche da inviare. Gli elementi troppo grandi restano sul dispositivo. */
export function nextBatch(state) {
  const changes = [];
  let chars = 0;
  for (const [key, v] of Object.entries(state.items)) {
    if (!v.d || (v.j?.length || 0) > MAX_ITEM_CHARS) continue;
    chars += v.j?.length || 0;
    if (changes.length === MAX_BATCH_ITEMS || (changes.length && chars > MAX_BATCH_CHARS)) break;
    const [kind, id] = split(key);
    changes.push({ kind, id, data: v.j, t: v.t });
  }
  return changes;
}

export const oversized = state => Object.values(state.items).filter(v => v.d && (v.j?.length || 0) > MAX_ITEM_CHARS).length;
export const pending = state => Object.values(state.items).filter(v => v.d).length;

/** Applica la risposta del server. Restituisce la nuova agenda, oppure null se non è cambiata. */
export function applyResponse(data, state, sent, response) {
  for (const c of sent) {
    const known = state.items[keyOf(c.kind, c.id)];
    if (known?.t === c.t && known.j === c.data) delete known.d;
  }
  let next = null;
  const lists = {};
  for (const c of response.changes) {
    const key = keyOf(c.kind, c.id), known = state.items[key];
    if (!KINDS.includes(c.kind) || known?.d) continue; // modificato qui nel frattempo: decide il prossimo invio
    state.items[key] = { j: c.data, t: c.t };
    if (c.data === (known?.j ?? null)) continue;
    next ||= { ...data };
    const value = c.data === null ? null : JSON.parse(c.data);
    if (MAPS.includes(c.kind)) {
      next[c.kind] = { ...next[c.kind] };
      if (value) next[c.kind][c.id] = value; else delete next[c.kind][c.id];
    } else {
      lists[c.kind] ||= new Map((next[c.kind] || []).map(v => [v.id, v]));
      if (value) lists[c.kind].set(c.id, value); else lists[c.kind].delete(c.id);
    }
  }
  for (const [kind, map] of Object.entries(lists)) next[kind] = [...map.values()];
  state.rev = Math.max(state.rev, response.rev);
  return next;
}

/** Al primo collegamento scarta i contatti locali identici a quelli già presenti nel cloud. */
export function dropDuplicateContacts(data, state) {
  const signature = c => JSON.stringify([c.name, c.tel || '', c.email || '', c.birth || '']);
  const isLocal = c => state.items[keyOf('contacts', c.id)]?.d;
  const cloud = new Set(data.contacts.filter(c => !isLocal(c)).map(signature));
  const contacts = data.contacts.filter(c => {
    if (!isLocal(c) || !cloud.has(signature(c))) return true;
    delete state.items[keyOf('contacts', c.id)];
    return false;
  });
  return contacts.length === data.contacts.length ? null : { ...data, contacts };
}
