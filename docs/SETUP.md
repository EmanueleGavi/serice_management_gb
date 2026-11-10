# Configurazione

Servono quattro configurazioni: **Microsoft Entra ID** (login ed email), **database**, **Ollama** e **build Android**.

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
| `ALLOWED_EMAIL_DOMAINS` | facoltativo, ad esempio `azienda.it` |
| `AUTO_PROVISION_USERS` | `true`: l'utente viene creato al primo accesso. `false`: possono entrare solo gli utenti già presenti nella tabella `users` |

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

## 4. Build Android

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

- **Notifiche push**: sono notifiche locali programmate con `AlarmManager`, con una finestra di 10 minuti. Funzionano offline e vengono riprogrammate dopo il riavvio del telefono. Le richieste di conferma trasferta arrivano via email e come badge nella sezione Trasferte, aggiornato a ogni apertura dell'app. Per ricevere anche una notifica push immediata serve Firebase Cloud Messaging (vedi "Sviluppi previsti").
- **Email promemoria**: il backend controlla ogni minuto gli orari impostati dagli utenti. Se in quel giorno non ci sono rapportini, invia l'email una sola volta per orario, tracciata nella tabella `reminder_log`.

## Sviluppi previsti (la base è già pronta)

- Notifica push immediata delle richieste di conferma trasferta tramite FCM: salvare il token del dispositivo nella tabella `users` e inviare la notifica dove oggi parte l'email di invito (`POST /api/activities`).
- Annullamento della trasferta da parte dell'organizzatore: lo stato `cancelled` è già previsto.
- Approvazione di ferie e permessi dall'app per i responsabili: oggi lo stato si modifica nel database (`leave_requests.status`).
- Modifica ed eliminazione dei rapportini.
