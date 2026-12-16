# GB Attività

Applicazione per i **rapportini tecnici** dei dipendenti, disponibile in tre forme:

| Utenti | Client |
|---|---|
| Android | app nativa (`android/`): Kotlin, Jetpack Compose |
| iPhone / iPad | **PWA** installata dalla schermata Home (`web/`) |
| Ufficio / PC | **web app** nel browser (`web/`): la stessa applicazione della PWA, con layout desktop |

Funzioni comuni:

- accesso con **Microsoft SSO** (Entra ID / Office 365);
- dati salvati su un database **SQL Server** oppure **MySQL**;
- compilazione automatica del rapportino da **registrazione vocale** tramite **Ollama**;
- **conferma delle trasferte** da parte dei colleghi che vi hanno partecipato.

## Funzionalità

| Area | Cosa fa |
|---|---|
| **Accesso** | Login unico con l'account Microsoft aziendale (MSAL). Con Microsoft Authenticator o Company Portal sul telefono, l'accesso è automatico. Al primo accesso l'utente viene creato nel database; l'opzione si può disattivare per ammettere solo utenti già censiti. |
| **Rapportino manuale** | Data, ora di inizio e di fine (oppure solo la durata), cliente, commessa, tipo di attività, luogo, descrizione dell'intervento, materiali utilizzati, fatturabile sì/no. |
| **Rapportino vocale** | Si preme *Detta* e si descrive l'intervento, ad esempio: *"Stamattina dalle 8:30 alle 12 da Acme, manutenzione impianto antincendio, sostituito sensore fumo, ero con Luigi Verdi"*. Il riconoscimento vocale di Android produce il testo. Il backend lo invia a **Ollama**, che restituisce i campi del rapportino. Il backend controlla ogni campo sul database: clienti, commesse e colleghi inesistenti vengono scartati. L'utente controlla e salva. Se Ollama non è configurato o non risponde, l'app usa un riconoscitore di base che funziona sul telefono. |
| **Trasferte** | Nel rapportino si attiva *Trasferta con colleghi*, si indica la destinazione e si scelgono i colleghi. Ognuno riceve un'email e trova la richiesta nella sezione **Trasferte**, segnalata da un badge. Il collega conferma ("Ho partecipato"), e in quel caso il rapportino viene copiato anche tra i suoi, oppure rifiuta indicando un motivo. L'organizzatore riceve un'email per ogni risposta e può **annullare** la trasferta: i colleghi vengono avvisati e i rapportini copiati rimossi. Stato della trasferta: *in attesa*, poi *confermata*, *parzialmente confermata* oppure *annullata*. |
| **Riepilogo** | *Rapportini*: storico degli ultimi 7, 30 o 90 giorni, con totali per giorno e stato della trasferta; ogni rapportino si può **modificare o eliminare** (eliminare quello dell'organizzatore annulla la trasferta collegata). *Ferie e permessi*: richieste inviate, loro stato e nota di approvazione/rifiuto. |
| **Back office** | Solo per gli **amministratori** (`users.role = 'admin'`, primi admin da `ADMIN_EMAILS`): sezione **Admin** nella web app per approvare/rifiutare ferie e permessi, gestire clienti, commesse e tipi di attività (con disattivazione invece di cancellazione) e attivare/disattivare utenti e ruoli. |
| **Notifiche push** | Promemoria agli orari scelti dall'utente (predefiniti 12:30 e 17:30, solo nei giorni feriali). Android: notifiche locali. PWA iOS e browser: **Web Push** inviato dal server, che notifica anche le richieste e le risposte sulle trasferte. |
| **Web / desktop** | Barra laterale, modulo su più colonne con i rapportini del giorno a fianco, tabella del riepilogo con filtro per date ed **esportazione CSV** per Excel, ricerca rapida da tastiera di clienti e commesse. |
| **Email aziendale** | Inviate via Microsoft Graph: conferma di ogni rapportino salvato, promemoria se in quel giorno non ci sono rapportini, inviti e risposte per le trasferte. |

## Screenshot

| Web (desktop) | PWA (iPhone) |
|---|---|
| ![Rapportino compilato dall'assistente](docs/screenshots/desktop-rapportino-compilato.png) | ![Rapportino](docs/screenshots/iphone-rapportino.png) |
| ![Riepilogo](docs/screenshots/desktop-riepilogo.png) | ![Trasferte](docs/screenshots/iphone-trasferte.png) |

## Architettura

```
┌──────────────────────┐
│  App Android         │──┐
│  MSAL, notif. locali │  │ token Microsoft  ┌───────────────────────┐        ┌──────────────────────┐
└──────────────────────┘  ├────────────────▶ │  Backend Node/TS      │ ─────▶ │ SQL Server / MySQL   │
┌──────────────────────┐  │                  │  - verifica token SSO │        └──────────────────────┘
│  Web app / PWA iOS   │──┘                  │  - API REST           │ ─────▶  Ollama (LLM locale)
│  React, MSAL.js,     │ ◀────────────────── │  - serve la web app   │ ─────▶  Microsoft Graph (email)
│  service worker      │   JSON + Web Push   │  - email, Web Push    │
└──────────────────────┘                     └───────────────────────┘
```

L'app non si collega direttamente né al database né a Ollama: tutto passa dal backend. Questo perché:

- le credenziali del database e l'indirizzo di Ollama restano sul server;
- il backend identifica il dipendente **dal token Microsoft già verificato**, quindi ognuno vede e modifica solo i propri dati;
- il backend controlla ogni valore proposto da Ollama prima di restituirlo all'app.

```
android/
  core/      logica Kotlin pura e testata: modelli, parser vocale di riserva, pianificazione promemoria
  app/       app Android (Jetpack Compose, MSAL, AlarmManager, riconoscimento vocale)
web/         web app + PWA (React, Vite, TypeScript, MSAL.js, service worker con Web Push)
backend/
  src/db/    migrazioni (SQL Server, MySQL e SQLite per i test) e accesso ai dati
  src/ollama.ts   client Ollama e prompt del rapportino
  src/app.ts      API REST
docs/
  SETUP.md       configurazione di Azure, database, Ollama e build
  DATABASE.md    schema del database
  sql/           script DDL generati per SQL Server e MySQL
Dockerfile           un'unica immagine: API + web app sullo stesso dominio
docker-compose.yml   ambiente di sviluppo locale: MySQL, Ollama, API e web app
```

## Avvio rapido (sviluppo)

```bash
cp backend/.env.example backend/.env    # compila almeno AZURE_TENANT_ID, AZURE_API_CLIENT_ID e ADMIN_EMAILS
export MYSQL_PASSWORD=... MYSQL_ROOT_PASSWORD=...   # password locali, non versionate
docker compose up -d                    # MySQL + Ollama + API + web app su http://localhost:8080
docker compose exec ollama ollama pull llama3.1:8b
```

All'avvio il backend crea o aggiorna da solo le tabelle. Per farlo senza avviare il server: `npm run migrate`. Clienti e commesse si caricano nelle tabelle `customers` e `projects` (vedi [docs/DATABASE.md](docs/DATABASE.md)).

Web app in sviluppo, con ricaricamento automatico e API su :8080:

```bash
cd web && npm install && npm run dev     # http://localhost:5173
```

App Android: copia `android/local.properties.example` in `android/local.properties`, compila i valori, poi apri `android/` con Android Studio, oppure:

```bash
cd android && ./gradlew :app:assembleDebug
```

## Test

```bash
cd backend && npm test               # API, trasferte, back office, hardening, Ollama (simulato), promemoria: su SQLite in memoria
cd web && npm test                   # logica del modulo rapportino, utilità date/ore
cd android && ./gradlew :core:test   # parser vocale di riserva, pianificazione notifiche
```

Screenshot della web app con login e API simulati, senza backend (richiede Playwright):

```bash
cd web
VITE_FAKE_AUTH=true npx vite build --outDir dist-shots
npx vite preview --outDir dist-shots --port 4173 &
node scripts/screenshots.mjs screenshots
```

La CI (`.github/workflows/ci.yml`) esegue i test, compila la web app e l'APK di debug. Perché parta, le GitHub Actions devono essere abilitate sul repository.
