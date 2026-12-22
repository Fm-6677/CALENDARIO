// Account e sincronizzazione dell'agenda. Il build lo impacchetta in public/account.js.
import {
  acceptInvite, AuthError, AUTH_EVENTS, getUser, handleAuthCallback, login, logout,
  onAuthChange, refreshSession, requestPasswordRecovery, signup, updateUser,
} from '@netlify/identity';
import { applyResponse, dropDuplicateContacts, emptyState, nextBatch, oversized, pending, track } from './sync-core.js';

const $ = id => document.getElementById(id);
const agenda = window.terraAgenda;
const STATE_KEY = 'terra_tempo_sync_v1';
const stashKey = user => 'terra_tempo_archivio:' + user;
const POLL_MS = 20000;

let user = null, state = loadState(), running = null, again = false, saveTimer = null, mode = 'login', inviteToken = null, ready = false;

/* ---------- Stato locale ---------- */

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY));
    if (saved?.items && saved.user) {
      // Se l'agenda locale è andata persa, va riscaricata: non è un'eliminazione.
      return agenda.stored() ? saved : emptyState(saved.user);
    }
  } catch { /* stato illeggibile: si riparte da zero */ }
  return emptyState();
}

const saveState = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));

function trackLocal() {
  if (!state.user) return;
  track(agenda.get(), state);
  saveState();
}

/** Collega l'agenda del dispositivo all'utente, senza mai mescolare quelle di due account. */
function attach(id) {
  if (state.user === id) return;
  if (state.user) {
    trackLocal();
    localStorage.setItem(stashKey(state.user), JSON.stringify({ data: agenda.get(), state }));
    let mine = null;
    try { mine = JSON.parse(localStorage.getItem(stashKey(id))); } catch { /* archivio illeggibile */ }
    // Prima lo stato vuoto: un'interruzione a metà non deve sembrare un'eliminazione.
    state = emptyState(id);
    saveState();
    agenda.set(mine?.data || { events: [], notes: [], contacts: [] });
    if (mine) { state = mine.state; localStorage.removeItem(stashKey(id)); }
  } else state = emptyState(id);
  saveState();
}

/* ---------- Sincronizzazione ---------- */

async function exchange(changes) {
  await refreshSession();
  persistCookies();
  const response = await fetch('/api/sync', {
    method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ since: state.rev, changes }),
  });
  const out = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(out.error || 'Errore ' + response.status), { status: response.status });
  return out;
}

async function run() {
  const owner = user.id;
  attach(owner);
  let more = true;
  while (more) {
    trackLocal();
    const firstPull = !state.linked;
    const sent = firstPull ? [] : nextBatch(state);
    const response = await exchange(sent);
    if (user?.id !== owner || state.user !== owner || response.user !== owner) return;
    // Include ciò che è stato scritto durante l'attesa, prima di applicare le novità.
    track(agenda.get(), state);
    let next = applyResponse(agenda.get(), state, sent, response);
    if (firstPull && !response.more) {
      next = dropDuplicateContacts(next || agenda.get(), state) || next;
      state.linked = true;
    }
    if (next) agenda.set(next);
    saveState();
    more = response.more || nextBatch(state).length > 0;
  }
}

function sync() {
  if (!user || !ready) return Promise.resolve();
  if (running) { again = true; return running; }
  if (!navigator.onLine) { status('Sei offline: le modifiche partiranno appena torna la connessione.', 'attesa'); return Promise.resolve(); }
  running = run().then(() => {
    const big = oversized(state);
    const time = new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    status(big ? `Aggiornato alle ${time}. ${big} elementi troppo grandi restano solo qui.` : `Agenda aggiornata alle ${time}.`, 'ok');
  }).catch(error => {
    console.warn('Sincronizzazione', error);
    if (error.status === 401) { status('Sessione scaduta: accedi di nuovo per riprendere la sincronizzazione.', 'errore'); user = null; paint(); }
    else status('Sincronizzazione non riuscita, nuovo tentativo a breve. Le modifiche sono al sicuro su questo dispositivo.', 'errore');
  }).finally(() => {
    running = null;
    if (again) { again = false; sync(); }
  });
  return running;
}

/* ---------- Interfaccia ---------- */

function status(text, kind) {
  $('syncStatus').textContent = text;
  $('accountBtn').dataset.state = kind || '';
}

const MODES = {
  login: { title: 'Accedi', email: true, password: 'current-password' },
  signup: { title: 'Crea account', email: true, password: 'new-password' },
  forgot: { title: 'Invia link di recupero', email: true },
  recovery: { title: 'Salva nuova password', password: 'new-password' },
  invite: { title: 'Attiva account', password: 'new-password' },
};

function paint() {
  const m = MODES[mode], form = !user || mode === 'recovery';
  $('accountForm').hidden = !form;
  $('accountLinks').hidden = !form || mode === 'recovery' || mode === 'invite';
  $('accountIn').hidden = form;
  $('accountEmailRow').hidden = !m.email;
  $('accountEmail').required = !!m.email;
  $('accountPasswordRow').hidden = !m.password;
  $('accountPassword').required = !!m.password;
  $('accountPassword').autocomplete = m.password || 'off';
  $('accountPassword').minLength = m.password === 'new-password' ? 8 : 0;
  $('accountSubmit').textContent = m.title;
  document.querySelectorAll('[data-account-mode]').forEach(b => { b.hidden = b.dataset.accountMode === mode; });
  $('accountWho').textContent = user?.email || '';
  $('accountBtn').textContent = user ? '☁️ Sincronizzata' : '☁️ Accedi';
  $('sideNote').textContent = user
    ? 'L’agenda si aggiorna su tutti i dispositivi collegati a ' + user.email + '.'
    : 'I dati restano in questo browser. Accedi per averli su tutti i dispositivi.';
}

const message = text => { $('accountMessage').textContent = text; };

function explain(error) {
  if (!navigator.onLine) return 'Sei offline: riprova quando torna la connessione.';
  // Nel browser la libreria lascia stato e dettagli nella causa dell'errore.
  const cause = error?.cause, code = error?.status ?? cause?.status;
  const text = [error?.message, cause?.json?.msg, cause?.json?.error_description].filter(Boolean).join(' ');
  if (/not confirmed/i.test(text)) return 'Devi prima confermare l’email: apri il link che ti abbiamo inviato.';
  if (/already registered/i.test(text)) return 'Questa email è già registrata: accedi oppure recupera la password.';
  if (error instanceof AuthError) {
    if (code === 429) return 'Troppe richieste: controlla l’email già ricevuta o riprova fra qualche minuto.';
    if (code === 403) return 'Le registrazioni sono chiuse per questo sito.';
    if (mode === 'login' && [400, 401].includes(code)) return 'Email o password non corretta.';
    if (mode === 'forgot' && code === 404) return 'Nessun account con questa email.';
    if (code === 422) return 'Controlla email e password e riprova.';
  }
  return 'Operazione non riuscita. Riprova fra poco.';
}

/** I cookie della libreria scadono alla chiusura del browser: così l'accesso resta attivo. */
function persistCookies() {
  for (const name of ['nf_jwt', 'nf_refresh']) {
    const value = document.cookie.split('; ').find(c => c.startsWith(name + '='))?.slice(name.length + 1);
    if (value) document.cookie = `${name}=${value}; path=/; secure; samesite=lax; max-age=31536000`;
  }
}

function signedIn(who) {
  user = who;
  mode = 'login';
  $('accountPassword').value = '';
  persistCookies();
  paint();
  status('Sincronizzazione in corso…', 'attesa');
  return sync();
}

$('accountForm').addEventListener('submit', async event => {
  event.preventDefault();
  const email = $('accountEmail').value.trim(), password = $('accountPassword').value, button = $('accountSubmit');
  button.disabled = true;
  message('Un momento…');
  try {
    if (mode === 'login') { signedIn(await login(email, password)); message(''); }
    else if (mode === 'signup') {
      const created = await signup(email, password);
      if (created.emailVerified) { signedIn(created); message('Account creato.'); }
      else { mode = 'login'; paint(); message('Controlla la posta e apri il link di conferma, poi accedi qui e sugli altri dispositivi.'); }
    } else if (mode === 'forgot') {
      await requestPasswordRecovery(email);
      mode = 'login'; paint(); message('Controlla la posta: ti abbiamo inviato il link per scegliere una nuova password.');
    } else if (mode === 'recovery') { signedIn(await updateUser({ password })); message('Password aggiornata.'); }
    else if (mode === 'invite') { signedIn(await acceptInvite(inviteToken, password)); message('Account attivato.'); }
  } catch (error) { message(explain(error)); }
  finally { button.disabled = false; }
});

document.querySelectorAll('[data-account-mode]').forEach(b => b.addEventListener('click', () => {
  mode = b.dataset.accountMode; message(''); paint();
}));

const openAccount = () => {
  document.querySelector('[data-page="settings"]').click();
  $('accountCard').scrollIntoView({ block: 'start' });
};
$('accountBtn').onclick = openAccount;
$('syncNow').onclick = sync;
$('accountLogout').onclick = async () => {
  if (running) await running;
  await sync();
  if (state.user && pending(state) && !confirm('Alcune modifiche non sono ancora state inviate. Restano su questo dispositivo. Uscire comunque?')) return;
  user = null;
  try { await logout(); } catch (error) { console.warn('Uscita', error); }
  paint();
  status('Sei uscito. Questa copia dell’agenda resta sul dispositivo, ma non si aggiorna più.', '');
};

/* ---------- Avvio ed eventi ---------- */

document.addEventListener('terra:saved', () => {
  try { trackLocal(); } catch (error) { console.warn('Stato di sincronizzazione non salvato', error); }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(sync, 700);
});
window.addEventListener('online', sync);
window.addEventListener('offline', sync);
window.addEventListener('focus', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(() => { if (!document.hidden) sync(); }, POLL_MS);

// Un'altra scheda ha salvato: riparte dagli stessi dati invece di sovrascriverli.
window.addEventListener('storage', event => {
  if (event.key !== STATE_KEY && event.key !== agenda.key) return;
  setTimeout(() => { agenda.reload(); state = loadState(); }, 50);
});

onAuthChange((event, who) => {
  if (event === AUTH_EVENTS.TOKEN_REFRESH) persistCookies();
  if (event === AUTH_EVENTS.LOGOUT && user) { user = null; paint(); status('Sei uscito dall’account.', ''); }
  if (event === AUTH_EVENTS.LOGIN && ready && !user && who) signedIn(who);
});

(async () => {
  paint();
  persistCookies();
  try {
    const result = await handleAuthCallback();
    if (result?.type === 'recovery') { mode = 'recovery'; user = result.user; openAccount(); message('Scegli una nuova password.'); }
    else if (result?.type === 'invite') { mode = 'invite'; inviteToken = result.token; openAccount(); message('Scegli una password per attivare l’account.'); }
    else if (result?.user) { user = result.user; openAccount(); message('Email confermata: sei collegato.'); }
  } catch (error) {
    console.warn('Link di accesso', error);
    openAccount();
    message('Il link non è valido o è scaduto. Richiedine uno nuovo.');
  }
  if (!user && mode === 'login') user = await getUser();
  ready = true;
  paint();
  if (user) { status('Sincronizzazione in corso…', 'attesa'); persistCookies(); sync(); }
  else status('Non collegato: l’agenda resta solo su questo dispositivo.', '');
})();
