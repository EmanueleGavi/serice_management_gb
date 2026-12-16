# Configurazione

Servono cinque configurazioni: **Microsoft Entra ID** (login ed email), **database**, **Ollama**, **web app / PWA** e **build Android**.

---

## 1. Microsoft Entra ID

Portale: <https://entra.microsoft.com>, poi *Applicazioni → Registrazioni app*.

### 1.1 App "GB Attività API" (backend)

1. *Nuova registrazione*, nome `GB Attività API`, account *solo in questa directory organizzativa*.
2. *Esponi un'API*:
   - URI ID applicazione: `api://<API_CLIENT_ID>`
   - *Aggiungi un ambito*: nome `access_as_user`, consenso *Amministratori e utenti*.
3. *Manifesto*: imposta `"requestedAccessTokenVersion": 2` (nei manifesti più vecchi: `accessTokenAcceptedVersion`). Il backend accetta solo token v2.
4. *Autorizzazioni API*: *Aggiungi* → Microsoft Graph → **Autorizzazioni applicazione** → `Mail.Send`, poi *Concedi consenso amministratore*.
5. *Certificati e segreti*: crea un **segreto client**. Va in `GRAPH_CLIENT_SECRET`.
6. **Consigliato:** limita `Mail.Send` alla sola casella mittente con una [Application Access Policy](https://learn.microsoft.com/graph/auth-limit-mailbox-access). Senza questa policy, l'app potrebbe inviare email da qualsiasi casella del tenant:
   ```powershell
   New-ApplicationAccessPolicy -AppId <API_CLIENT_ID> -PolicyScopeGroupId attivita@azienda.it `
     -AccessRight RestrictAccess -Description "GB Attività: solo casella mittente"
   ```

| Variabile `.env` | Valore |
|---|---|
| `AZURE_TENANT_ID` | ID directory (tenant) |
| `AZURE_API_CLIENT_ID` | ID applicazione (client) di *GB Attività API* |
| `GRAPH_CLIENT_ID` / `GRAPH_CLIENT_SECRET` | stesso ID applicazione + segreto creato al passo 5 |
| `MAIL_SENDER` | casella mittente, ad esempio una shared mailbox `attivita@azienda.it` |
| `ALLOWED_EMAIL_DOMAINS` | domini email accettati, ad esempio `azienda.it`. **Obbligatorio** se `AUTO_PROVISION_USERS=true` (il backend non si avvia altrimenti) |
| `AUTO_PROVISION_USERS` | `false` (default, consigliato): possono entrare solo gli utenti già presenti e attivi nella tabella `users`, abilitati da un amministratore. `true`: l'utente viene creato al primo accesso |
| `ADMIN_EMAILS` | email (separate da virgola) promosse ad amministratore al login. Serve per il **primo admin**: gli utenti elencati vengono creati al primo accesso anche con `AUTO_PROVISION_USERS=false`. Dalla sezione **Admin** della web app poi si gestiscono ruoli, utenti, catalogo e approvazioni ferie |
| `TRUST_PROXY` | `true` solo dietro un reverse proxy che imposta gli header `X-Forwarded-*` (IP reale per il rate limiting, HSTS) |

### 1.2 App "GB Attività Android" (client pubblico)

1. *Nuova registrazione*, nome `GB Attività Android`, stesso tenant.
2. *Autenticazione → Aggiungi piattaforma → Android*:
   - Nome pacchetto: `it.gb.attivita`
   - Hash della firma del certificato con cui firmi l'APK:
     ```bash
     keytool -exportcert -alias androiddebugkey -keystore ~/.android/debug.keystore -storepass android \
       | openssl sha1 -binary | openssl base64
     ```
     Per la release usa il keystore di produzione o il certificato di *Play App Signing*.
3. *Autorizzazioni API → Le mie API → GB Attività API →* `access_as_user`, poi *Concedi consenso amministratore*.

### 1.3 App "GB Attività Web" (web app e PWA iOS)

1. *Nuova registrazione*, nome `GB Attività Web`, stesso tenant.
2. *Autenticazione → Aggiungi piattaforma → **Applicazione a pagina singola (SPA)***, URI di reindirizzamento:
   - `https://attivita.azienda.it/` (indirizzo pubblico, con la `/` finale)
   - `http://localhost:5173/` e `http://localhost:8080/` per lo sviluppo
3. *Autorizzazioni API → Le mie API → GB Attività API →* `access_as_user`, poi *Concedi consenso amministratore*.
4. Copia l'ID applicazione in `WEB_CLIENT_ID` nel `.env` del backend. La web app legge client id, tenant e scope da `GET /config.json`: la stessa build vale per tutti gli ambienti.

---

## 2. Database (SQL Server o MySQL)

1. Crea un database vuoto (es. `gb_attivita`) e un utente con permessi di creazione tabelle, lettura e scrittura.
2. Compila in `.env`:

   | Variabile | SQL Server | MySQL / MariaDB |
   |---|---|---|
   | `DB_CLIENT` | `mssql` | `mysql` |
   | `DB_HOST` / `DB_PORT` | host, porta (predefinita `1433`) | host, porta (predefinita `3306`) |
   | `DB_USER` / `DB_PASSWORD` / `DB_NAME` | credenziali e nome del database | credenziali e nome del database |
   | `DB_ENCRYPT` | `true` (obbligatorio su Azure SQL) | — |
   | `DB_TRUST_SERVER_CERTIFICATE` | `true` solo per server on-premise con certificato self-signed | — |

3. Le tabelle vengono create in uno di questi due modi:
   - **automaticamente** all'avvio del backend, oppure con `npm run migrate`;
   - **a mano** dal DBA, con gli script `docs/sql/schema-mssql.sql` o `docs/sql/schema-mysql.sql`. In questo caso imposta `DB_AUTO_MIGRATE=false`: il backend non tocca lo schema e all'utente applicativo bastano i permessi di lettura e scrittura.

4. Carica i dati anagrafici: clienti, commesse, tipi di attività. Per gli utenti, solo se `AUTO_PROVISION_USERS=false`. Esempi in [DATABASE.md](DATABASE.md).

---

## 3. Ollama (compilazione automatica del rapportino)

1. Installa Ollama su un server raggiungibile dal backend: <https://ollama.com/download>, oppure il servizio `ollama` di `docker-compose.yml`.
2. Scarica un modello che supporti l'italiano e l'output strutturato, ad esempio:
   ```bash
   ollama pull llama3.1:8b        # buon compromesso; in alternativa qwen2.5:7b, mistral-nemo, gemma2:9b
   ```
3. In `.env`:
   ```
   OLLAMA_BASE_URL=http://ollama.azienda.local:11434
   OLLAMA_MODEL=llama3.1:8b
   OLLAMA_TIMEOUT_MS=60000
   ```
   Lasciando `OLLAMA_BASE_URL` vuoto, la funzione è disattivata e l'app usa il riconoscitore di base sul telefono.

Come funziona:

- la trascrizione della voce avviene sul telefono (riconoscimento vocale di Android, in italiano): **a Ollama arriva solo il testo, mai l'audio**;
- il backend invia a `POST {OLLAMA_BASE_URL}/api/chat` la trascrizione insieme agli elenchi di clienti, commesse, tipi di attività e colleghi presi dal database, e chiede in risposta un JSON con uno schema fisso (*structured outputs*);
- il risultato viene verificato: gli id inesistenti vengono scartati, le date future ignorate, i minuti ricalcolati dagli orari e il cliente allineato a quello della commessa;
- Ollama non ha autenticazione: esponilo **solo sulla rete interna**, raggiungibile dal backend e non da Internet.

---

## 4. Web app e PWA (iPhone, iPad, PC)

La web app (`web/`) è servita dal backend sullo stesso dominio delle API: l'immagine Docker alla radice del progetto la include già (`WEB_DIST_DIR=/app/web`).

**Requisiti**
- **HTTPS obbligatorio**, con un certificato valido: service worker, login Microsoft, microfono e notifiche push non funzionano su HTTP. Unica eccezione è `localhost` in sviluppo.
- Notifiche push: genera le chiavi VAPID una sola volta e mettile nel `.env`. Senza chiavi la PWA funziona lo stesso, ma senza notifiche push.
  ```bash
  cd backend && npm run vapid-keys      # -> VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
  VAPID_SUBJECT=mailto:it@azienda.it
  ```

**Installazione su iPhone / iPad** (da comunicare agli utenti)
1. Apri `https://attivita.azienda.it` con **Safari**.
2. Tocca **Condividi** ⬆️ e poi **Aggiungi alla schermata Home**.
3. Apri l'app dall'icona, accedi con l'account Microsoft e poi vai su *Impostazioni → Attiva notifiche*.

Le notifiche push su iOS richiedono **iOS 16.4 o successivo** e funzionano **solo dall'app installata** sulla schermata Home, non da una scheda di Safari. L'app mostra un avviso agli utenti iPhone che la usano ancora da Safari.

**Notifiche push web**, inviate dal server:
- promemoria agli orari impostati, solo se quel giorno non ci sono rapportini;
- richiesta di conferma trasferta al collega;
- risposta del collega all'organizzatore.

**Dettatura**
- Chrome ed Edge su desktop e Android, e Safari: pulsante 🎤 (Web Speech API).
- Se il pulsante non c'è, come succede in alcune versioni della PWA installata su iOS: usare il tasto 🎤 della tastiera per dettare nel riquadro di testo.
- Il testo viene poi inviato a Ollama con **Compila il rapportino**. Su PC si può anche scrivere direttamente.

**Distribuzione su altro dominio** (sconsigliata): pubblica `web/dist` su un hosting statico che rimandi tutte le rotte a `index.html`, e imposta `CORS_ORIGINS` nel backend. Il file `/config.json` va servito dal backend, quindi va inoltrato tramite un reverse proxy.

---

## 5. Build Android

`android/local.properties` (non versionato):

```properties
sdk.dir=/percorso/Android/sdk
msal.clientId=<ID applicazione di GB Attività Android>
msal.tenantId=<ID tenant>
msal.signatureHash=<hash base64 del passo 1.2, NON url-encoded>
api.baseUrl=https://attivita-api.azienda.it
api.scope=api://<API_CLIENT_ID>/access_as_user
```

Gli stessi valori si possono passare come proprietà Gradle (`-Pmsal.clientId=...`) o variabili d'ambiente (`MSAL_CLIENTID`, `API_BASEURL`, …). La configurazione MSAL e il redirect URI `msauth://it.gb.attivita/<hash>` vengono generati in fase di build.

Distribuzione consigliata: **Intune / Managed Google Play**. Con Company Portal installato, il login Microsoft è automatico.

---

## Note di funzionamento

- **Notifiche push (Android)**: sono notifiche locali programmate con `AlarmManager`, con una finestra di 10 minuti. Funzionano offline e vengono riprogrammate dopo il riavvio del telefono. Le richieste di conferma trasferta arrivano via email e come badge nella sezione Trasferte, aggiornato a ogni apertura dell'app. Per ricevere anche una notifica push immediata serve Firebase Cloud Messaging (vedi "Sviluppi previsti").
- **Email promemoria**: il backend controlla ogni minuto gli orari impostati dagli utenti. Se in quel giorno non ci sono rapportini, invia l'email una sola volta per orario, tracciata nella tabella `reminder_log`.

## Sviluppi previsti (la base è già pronta)

- Notifica push immediata delle richieste di trasferta anche su **Android**, tramite FCM. Per web e iOS esiste già con Web Push: aggiungere i token FCM accanto a `push_subscriptions` e inviarli in `PushSender`.
- Creazione di un nuovo utente dal back office: oggi un dipendente nuovo va inserito nella tabella `users` (oppure elencato in `ADMIN_EMAILS` se è un amministratore); da lì in poi ruolo e attivazione si gestiscono dalla sezione Admin.
