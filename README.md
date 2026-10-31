# GB Attività

App Android per registrare su **Zoho People** le attività svolte dai dipendenti, con accesso tramite **Microsoft SSO** (Entra ID / Office 365).

## Funzionalità

| Area | Cosa fa |
|---|---|
| **Accesso** | Login unico con l'account Microsoft aziendale (MSAL). Se sul telefono c'è Microsoft Authenticator o Company Portal, l'accesso è automatico (SSO). L'email aziendale identifica il dipendente su Zoho People. |
| **Inserimento manuale** | Data, progetto/attività (job di Zoho, con ricerca), ore (`3:30` o `3,5`), descrizione, fatturabile sì/no. |
| **Inserimento vocale** | Si preme *Detta* e si parla, ad esempio *"Ieri 3 ore e mezza sul portale clienti, sviluppo della pagina di login, non fatturabile"*. L'app riconosce data, ore, progetto (anche con piccoli errori di trascrizione), fatturabilità e descrizione, e compila il modulo. L'utente controlla i dati e invia. |
| **Riepilogo** | Scheda *Attività*: storico degli invii su Zoho (7/30/90 giorni), con totale per giorno e stato di approvazione. Scheda *Ferie e permessi*: richieste dell'anno con il loro stato (approvata, in attesa, rifiutata). |
| **Notifiche push** | Promemoria agli orari scelti dall'utente (predefiniti 12:30 e 17:30, solo nei giorni feriali). Dalla notifica si apre direttamente il modulo, oppure si avvia subito la dettatura. |
| **Email aziendale** | Conferma via email di ogni attività inviata. Promemoria via email agli stessi orari, **solo se** quel giorno non risulta nessuna attività su Zoho. Le email partono da una casella aziendale tramite Microsoft Graph. |

## Architettura

```
┌──────────────────────┐   token Microsoft   ┌──────────────────────┐   OAuth Zoho    ┌──────────────┐
│  App Android         │ ──────────────────▶ │  Backend (Node/TS)   │ ──────────────▶ │ Zoho People  │
│  Kotlin + Compose    │   (scope API)       │  - verifica token    │                 └──────────────┘
│  - MSAL (SSO)        │                     │  - proxy Zoho        │   Graph API     ┌──────────────┐
│  - voce → modulo     │ ◀────────────────── │  - email conferma    │ ──────────────▶ │ Exchange /   │
│  - notifiche locali  │      JSON           │  - email promemoria  │   (Mail.Send)   │ Outlook      │
└──────────────────────┘                     └──────────────────────┘                 └──────────────┘
```

Perché serve un backend:

- Le credenziali OAuth di Zoho e il segreto per inviare email **non devono stare nell'app**.
- Il backend ricava l'email del dipendente **dal token Microsoft già verificato**, quindi ognuno può leggere e scrivere solo i propri dati.
- Le email di promemoria partono anche se il telefono è spento.

```
android/
  core/   logica pura Kotlin, testata: parser vocale italiano, pianificazione promemoria, modelli
  app/    app Android (Jetpack Compose, MSAL, AlarmManager, riconoscimento vocale)
backend/  API Node.js + TypeScript (Express, jose, zod) e scheduler delle email
docs/     SETUP.md: configurazione di Azure, Zoho e della build
```

## Avvio rapido

1. Configura Microsoft Entra ID e Zoho seguendo [docs/SETUP.md](docs/SETUP.md).
2. Backend:
   ```bash
   cd backend
   cp .env.example .env   # e compila i valori
   npm install
   npm run dev            # oppure: docker build -t gb-attivita-api . && docker run --env-file .env -p 8080:8080 -v gb-data:/data gb-attivita-api
   ```
3. App: copia `android/local.properties.example` in `android/local.properties`, compila i valori, poi apri `android/` con Android Studio, oppure:
   ```bash
   cd android && ./gradlew :app:assembleDebug
   ```

## Test

```bash
cd backend && npm test                 # API, client Zoho, promemoria email
cd android && ./gradlew :core:test     # parser vocale, pianificazione notifiche
```

La CI (`.github/workflows/ci.yml`) esegue i test e compila l'APK di debug a ogni push. L'APK si scarica come artifact della build.

## Esempi di frasi riconosciute

| Frase | Risultato |
|---|---|
| "Oggi due ore assistenza gestionale magazzino descrizione: risolto problema stampe" | oggi · 02:00 · Gestionale Magazzino / Assistenza · "Risolto problema stampe" |
| "Dalle 9 alle 12:30 analisi requisiti portale" | 03:30 · Portale Clienti / Analisi requisiti |
| "Lunedì scorso un'ora e un quarto di riunioni interne" | lunedì precedente · 01:15 |
| "Il 15 ottobre 4 ore sviluppo, non fatturabile" | 15/10 · 04:00 · non fatturabile |

Se un dato non viene riconosciuto, l'app indica quale manca e lo si completa a mano.
