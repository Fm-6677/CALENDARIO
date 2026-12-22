# Terra & Tempo 4.0: Netlify + Web Push

Agenda italiana PWA (salvia/sabbia/terracotta), festività, eventi, note, contatti, scambio ICS/VCF e promemoria Web Push.

## Pubblicazione (account Netlify già esistente)

1. Estrai lo ZIP e carica **l'intera cartella del progetto** in un repository Git privato (GitHub/GitLab). **Non** pubblicare soltanto `public/` o caricare lo ZIP in Netlify Drop: le funzioni vanno distribuite da Git o Netlify CLI.
2. Su Netlify: **Add new project → Import an existing project → scegli repository**. Configurazione rilevata da `netlify.toml`: cartella pubblica `public`, funzioni `netlify/functions`.
3. Genera **UNA VOLTA** le chiavi VAPID su un PC con Node.js: `npx web-push generate-vapid-keys --json`. Conservale, non inserirle in Git.
4. Genera un codice privato casuale: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
5. In Netlify **Project configuration → Environment variables**, imposta le variabili **Functions**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:tua-email@dominio.it`), `PUSH_ACCESS_TOKEN` (il codice casuale). NON inserirle nel file `.env.example` o in `netlify.toml`.
6. Esegui **Trigger deploy** dopo avere impostato le variabili. Apri sito HTTPS `https://...netlify.app`.
7. In **Collegamenti → Web Push Netlify**, inserisci `PUSH_ACCESS_TOKEN`, premi **Collega Netlify**, quindi **Attiva Web Push** e **Invia push di prova**.
8. Su **iPhone**, apri il sito in Safari e aggiungilo alla schermata Home; apri l'icona installata e attiva Web Push. Su Android/PC abilita le notifiche dell'app.

## Funzionamento

- Senza accesso, note ed eventi restano nel browser. Con l'accesso (vedi "Versione 7") eventi, note, contatti e personalizzazioni sono salvati anche nel database del progetto. Il servizio Web Push riceve **soltanto titolo, tipo e istante degli avvisi**.
- I promemoria locali scelti con `datetime-local` vengono convertiti da ora del dispositivo a UTC prima di inviarli al server.
- La PWA invia automaticamente l'elenco aggiornato al salvataggio quando la sessione è collegata, oppure dal pulsante **Sincronizza promemoria**.
- Netlify Scheduled Function controlla ogni minuto UTC e inoltra via Web Push tutte le notifiche scadute fino a 24 ore prima. Non è una garanzia di consegna al minuto esatto: dipende dalla piattaforma e dal servizio push.
- L'autenticazione iniziale è **single-user** mediante codice segreto protetto da HTTPS. Non è un sistema multiutente con account/ruoli. Il codice resta in `sessionStorage` sul dispositivo che lo inserisce; proteggi i tuoi dispositivi.
- I promemoria dell'ultimo dispositivo che ha effettuato la sincronizzazione sostituiscono quelli cloud precedenti (modello **un'agenda personale**). Calendari e note si sincronizzano separatamente, con l'account.
- Blobs è un database key-value con concorrenza limitata: possono esistere condizioni di gara fra sincronizzazione e invio; per uso critico o multiutente serve database transazionale e coda reale. La funzione segna l'avviso come gestito prima dell'invio, così limita i duplicati ma i fallimenti temporanei possono comportare avvisi mancati.

## Test

- `npm install`
- `npx netlify dev` per il frontend e le API in locale. Le scheduled functions vanno verificate tramite deploy/strumenti Netlify.
- `npm test` controlla validazione e struttura.
- Nessuna chiave privata o credenziale è inclusa nel pacchetto.

## Sicurezza

- Mantieni il repository privato e configura un codice casuale lungo, diverso dalla password Netlify.
- Il codice autentica la registrazione push e l'aggiornamento del calendario avvisi. Non pubblicarlo e non inviarlo in chat.
- Se il codice è compromesso, ruotalo su Netlify (i client già collegati dovranno reinserirlo). Se VAPID cambia, i dispositivi dovranno sottoscriversi nuovamente.
- Le notifiche mostrano un titolo potenzialmente sensibile sulla schermata bloccata: evita dettagli privati nei titoli.

## Fonti tecniche
- https://docs.netlify.com/build/functions/scheduled-functions/
- https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- https://docs.netlify.com/build/functions/environment-variables/
- https://github.com/web-push-libs/web-push/
- https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers


## Versione 5: ricordi visivi
- Note ed eventi accettano foto e allegati (fino a 15 MB per file) salvati localmente nel browser tramite IndexedDB.
- Le foto appaiono come miniature nelle note e negli eventi. Il pulsante Apri/salva scarica il file.
- Le foto NON vengono caricate su Netlify Blobs ne trasferite dal backup JSON: conservare anche copie originali dei file.
- Dal calendario si puo modificare la serie completa o una singola occorrenza annuale.
- Le festivita nazionali si personalizzano nell agenda, senza modificarne il significato legale.
- Per inviare file su altri dispositivi serve un ulteriore servizio cloud autenticato.

- I backup JSON ora includono le personalizzazioni delle festivita e delle ricorrenze; per i media mantieni anche copie originali.

## Backup cloud degli allegati - Terra & Tempo 6
In Collegamenti: connetti Netlify con PUSH_ACCESS_TOKEN, premi Esegui backup allegati oppure Ripristina allegati mancanti. Il sistema conserva i file originali in IndexedDB e copie in Netlify Blobs. Nuovi file entro 4 MB: backup automatico se sei collegato. I file sopra 4 MB restano locali. Prima di recuperare allegati su un nuovo dispositivo occorre ripristinare il backup JSON dell'agenda che contiene gli ID di note e eventi. Nessun dato e cifrato end-to-end. Testa su HTTPS/Netlify prima di eliminare gli originali.

## Versione 7: agenda su tutti i dispositivi
- In Collegamenti si crea un account con email e password (Netlify Identity). Accedendo con la stessa email, eventi, note, contatti e personalizzazioni si aggiornano su ogni dispositivo: subito dopo un salvataggio, al ritorno sull'app e ogni 20 secondi mentre è aperta.
- Ogni account vede soltanto la propria agenda (`/api/sync`, Netlify Database). Se lo stesso elemento cambia su due dispositivi, vale la modifica più recente.
- Offline si continua a lavorare: le modifiche partono al ritorno della connessione.
- Foto e allegati NON si sincronizzano; per quelli resta il backup cloud con codice privato.
- `client/account.js` viene impacchettato in `public/account.js` da `npm run build`. Schema in `db/schema.ts`, migrazioni in `netlify/database/migrations`.
