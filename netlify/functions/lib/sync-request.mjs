import { KINDS, MAX_BATCH_ITEMS, MAX_ITEM_CHARS } from '../../../client/sync-core.js';

/** Controlla la richiesta del client; restituisce null se non è valida. */
export function parseSyncRequest(body) {
  if (!body || !Number.isSafeInteger(body.since) || body.since < 0) return null;
  if (!Array.isArray(body.changes) || body.changes.length > MAX_BATCH_ITEMS) return null;
  const changes = [];
  for (const c of body.changes) {
    if (!c || !KINDS.includes(c.kind) || typeof c.id !== 'string' || !c.id || c.id.length > 300 || c.id.includes('\0')) return null;
    if (!Number.isSafeInteger(c.t) || c.t < 0) return null;
    if (c.data !== null) {
      if (typeof c.data !== 'string' || c.data.length > MAX_ITEM_CHARS) return null;
      try {
        const value = JSON.parse(c.data);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      } catch { return null; }
    }
    changes.push({ kind: c.kind, id: c.id, data: c.data, t: c.t });
  }
  return { since: body.since, changes };
}
