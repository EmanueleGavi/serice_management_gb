# Configurazione

Servono tre configurazioni: **Microsoft Entra ID** (login ed email), **Zoho People** (dati) e la **build Android**.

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
6. **Consigliato:** limita `Mail.Send` alla sola casella mittente con una [Application Access Policy](https://learn.microsoft.com/graph/auth-limit-mailbox-access) di Exchange Online. Senza questa policy, l'app potrebbe inviare email da qualsiasi casella del tenant:
   ```powershell
   New-ApplicationAccessPolicy -AppId <API_CLIENT_ID> -PolicyScopeGroupId attivita@azienda.it `
     -AccessRight RestrictAccess -Description "GB Attività: solo casella mittente"
   ```

Valori per `backend/.env`:

| Variabile | Valore |
|---|---|
| `AZURE_TENANT_ID` | ID directory (tenant) |
| `AZURE_API_CLIENT_ID` | ID applicazione (client) di *GB Attività API* |
| `GRAPH_CLIENT_ID` / `GRAPH_CLIENT_SECRET` | stesso ID applicazione + segreto creato al passo 5 |
| `MAIL_SENDER` | casella mittente, ad esempio una shared mailbox `attivita@azienda.it` |
| `ALLOWED_EMAIL_DOMAINS` | facoltativo, ad esempio `azienda.it` |

### 1.2 App "GB Attività Android" (client pubblico)

1. *Nuova registrazione*, nome `GB Attività Android`, stesso tenant.
2. *Autenticazione → Aggiungi piattaforma → Android*:
   - Nome pacchetto: `it.gb.attivita`
   - Hash della firma: ottienilo dal certificato con cui firmi l'APK:
     ```bash
     keytool -exportcert -alias androiddebugkey -keystore ~/.android/debug.keystore -storepass android \
       | openssl sha1 -binary | openssl base64
     ```
     Per la release usa il keystore di produzione o, se pubblichi su Google Play, il certificato di *Play App Signing*.
3. *Autorizzazioni API → Aggiungi → Le mie API → GB Attività API →* `access_as_user`, poi *Concedi consenso amministratore*.

---

## 2. Zoho People

1. Vai su <https://api-console.zoho.eu> (`.com` se l'organizzazione è nel data center USA), poi *Add Client → Self Client*.
2. *Generate Code* con gli scope:
   ```
   ZOHOPEOPLE.timetracker.ALL,ZOHOPEOPLE.leave.READ,ZOHOPEOPLE.forms.READ,ZOHOPEOPLE.employee.READ
   ```
   e durata di 10 minuti.
3. Scambia il codice con un refresh token. Il codice va generato con un utente **amministratore** di Zoho People, perché il backend scrive le attività per conto di ciascun dipendente:
   ```bash
   curl -X POST "https://accounts.zoho.eu/oauth/v2/token" \
     -d grant_type=authorization_code -d client_id=... -d client_secret=... -d code=...
   ```
4. Compila in `.env`: `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_ACCOUNTS_URL`, `ZOHO_PEOPLE_URL`.

Requisiti su Zoho People:

- La **email aziendale Microsoft** di ogni dipendente deve coincidere con il campo *Email ID* del suo profilo Zoho People.
- Il modulo **Time Tracker** deve essere attivo, con progetti e job assegnati ai dipendenti. L'app mostra i job con stato *in-progress* assegnati all'utente.
- Ferie e permessi vengono letti dal **Leave Tracker**. I permessi orari compaiono con le ore, le ferie con i giorni.

> Nota: i nomi dei campi restituiti dall'API *leave records* di Zoho variano tra organizzazioni. Il backend li normalizza in modo tollerante (`normalizeLeave` in `backend/src/zoho.ts`). Se nel riepilogo un campo risulta vuoto, aggiungi lì il nome del campo usato dalla tua organizzazione.

---

## 3. Build Android

`android/local.properties` (non versionato):

```properties
sdk.dir=/percorso/Android/sdk
msal.clientId=<ID applicazione di GB Attività Android>
msal.tenantId=<ID tenant>
msal.signatureHash=<hash base64 del passo 1.2, NON url-encoded>
api.baseUrl=https://attivita-api.azienda.it
api.scope=api://<API_CLIENT_ID>/access_as_user
```

Gli stessi valori si possono passare come proprietà Gradle (`-Pmsal.clientId=...`) o come variabili d'ambiente (`MSAL_CLIENTID`, `API_BASEURL`, …), utile in CI. La configurazione MSAL (`auth_config_single_account.json`) e il redirect URI `msauth://it.gb.attivita/<hash>` vengono generati automaticamente in fase di build.

### Distribuzione

- **Intune / Managed Google Play**: consigliato in azienda. Con Company Portal installato, il login Microsoft è automatico.
- In alternativa, APK firmato distribuito internamente.

---

## Note di funzionamento

- **Notifiche push**: sono notifiche locali programmate con `AlarmManager`, con una finestra di ±10 minuti per non richiedere il permesso di allarmi esatti. Funzionano offline e vengono riprogrammate dopo il riavvio del telefono o un cambio di fuso orario. Su Android 13+ l'app chiede il permesso per le notifiche al primo accesso.
- **Riconoscimento vocale**: usa il riconoscitore di sistema in italiano (`it-IT`). L'interpretazione della frase avviene **sul dispositivo** (`android/core`), senza inviare l'audio al backend.
- **Email promemoria**: il backend controlla ogni minuto gli orari dei promemoria impostati nell'app. Se l'utente non ha ancora registrato attività per quel giorno, invia l'email una sola volta per orario.
- **Dati salvati dal backend** (`DATA_DIR/users.json`): preferenze dei promemoria e registro degli invii. Montalo su un volume persistente.
