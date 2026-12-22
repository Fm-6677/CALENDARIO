import test from 'node:test';
import assert from 'node:assert/strict';
import { applyResponse, dropDuplicateContacts, emptyState, nextBatch, pending, track } from '../client/sync-core.js';
import { parseSyncRequest } from '../netlify/functions/lib/sync-request.mjs';

const agenda = (extra = {}) => ({ events: [], notes: [], contacts: [], eventOverrides: {}, holidayOverrides: {}, ...extra });

// Riproduce in memoria le regole della funzione server.
function cloud() {
  const rows = new Map(); let rev = 0;
  return body => {
    const input = parseSyncRequest(JSON.parse(JSON.stringify(body))), refused = [];
    assert.ok(input);
    for (const c of input.changes) {
      const key = c.kind + ':' + c.id, old = rows.get(key);
      if (old && old.t > c.t) refused.push(old); else rows.set(key, { ...c, rev: ++rev });
    }
    const page = [...rows.values()].filter(r => r.rev > input.since).sort((a, b) => a.rev - b.rev);
    return { rev: page.at(-1)?.rev ?? input.since, more: false, changes: [...refused, ...page] };
  };
}
function device(server, data = agenda()) {
  const d = { data, state: emptyState('u') };
  d.sync = now => {
    do {
      track(d.data, d.state, now);
      const first = !d.state.linked, sent = first ? [] : nextBatch(d.state);
      d.data = applyResponse(d.data, d.state, sent, server({ since: d.state.rev, changes: sent })) || d.data;
      if (first) { d.data = dropDuplicateContacts(d.data, d.state) || d.data; d.state.linked = true; }
    } while (nextBatch(d.state).length);
  };
  return d;
}

test('creazione, modifica ed eliminazione arrivano sull’altro dispositivo', () => {
  const s = cloud(), a = device(s), b = device(s);
  a.sync(1); b.sync(1);
  a.data.events.push({ id: '1', title: 'Cena' }); a.data.holidayOverrides['holiday:2026-12-25:7'] = { title: 'Festa' };
  a.sync(10); b.sync(11);
  assert.deepEqual(b.data, a.data);
  b.data.events = [{ id: '1', title: 'Pranzo' }]; b.sync(20); a.sync(21);
  assert.equal(a.data.events[0].title, 'Pranzo');
  a.data.events = []; delete a.data.holidayOverrides['holiday:2026-12-25:7']; a.sync(30); b.sync(31);
  assert.deepEqual(b.data, agenda());
  assert.equal(pending(a.state) + pending(b.state), 0);
});

test('il primo accesso unisce le agende già presenti, senza contatti doppi', () => {
  const s = cloud();
  const a = device(s, agenda({ events: [{ id: 'a', title: 'A' }], contacts: [{ id: 'c1', name: 'Anna', tel: '1' }] }));
  const b = device(s, agenda({ events: [{ id: 'b', title: 'B' }], contacts: [{ id: 'c2', name: 'Anna', tel: '1' }] }));
  a.sync(10); b.sync(20); a.sync(30);
  assert.deepEqual(a.data.events.map(e => e.id).sort(), ['a', 'b']);
  assert.deepEqual(b.data.events.map(e => e.id).sort(), ['a', 'b']);
  assert.deepEqual(b.data.contacts.map(c => c.id), ['c1']);
});

test('fra due modifiche in conflitto vince la più recente su entrambi', () => {
  const s = cloud(), a = device(s, agenda({ notes: [{ id: 'n', body: '0' }] })), b = device(s);
  a.sync(1); b.sync(2);
  a.data.notes = [{ id: 'n', body: 'vecchia' }]; track(a.data, a.state, 100); // scritta offline
  b.data.notes = [{ id: 'n', body: 'nuova' }]; b.sync(200);
  a.sync(300); b.sync(301);
  assert.equal(a.data.notes[0].body, 'nuova');
  assert.equal(b.data.notes[0].body, 'nuova');
});

test('una modifica fatta durante l’invio non viene persa', () => {
  const s = cloud(), a = device(s); a.sync(1);
  a.data.notes = [{ id: 'n', body: '1' }]; track(a.data, a.state, 10);
  const sent = nextBatch(a.state), response = s({ since: a.state.rev, changes: sent });
  a.data.notes = [{ id: 'n', body: '2' }]; track(a.data, a.state, 11);
  applyResponse(a.data, a.state, sent, response);
  assert.equal(pending(a.state), 1);
  const b = device(s); a.sync(12); b.sync(13);
  assert.equal(b.data.notes[0].body, '2');
});

test('il server rifiuta richieste non valide', () => {
  const bad = c => parseSyncRequest({ since: 0, changes: [c] });
  assert.equal(parseSyncRequest(null), null);
  assert.equal(parseSyncRequest({ since: -1, changes: [] }), null);
  assert.equal(bad({ kind: 'altro', id: '1', t: 1, data: '{}' }), null);
  assert.equal(bad({ kind: 'notes', id: '1', t: 1, data: '{' }), null);
  assert.equal(bad({ kind: 'notes', id: '1', t: 1, data: 'x'.repeat(900001) }), null);
  assert.ok(bad({ kind: 'notes', id: '1', t: 1, data: null }));
});
