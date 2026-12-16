# Schema del database

Lo schema è definito in `backend/src/db/migrations.ts` ed è lo stesso per SQL Server e MySQL. Gli script DDL generati sono in `docs/sql/`. Per rigenerarli dopo una modifica:

```bash
cd backend
npx tsx scripts/export-schema.ts mssql > ../docs/sql/schema-mssql.sql
npx tsx scripts/export-schema.ts mysql > ../docs/sql/schema-mysql.sql
```

```
users ─┬─< user_preferences (1:1)
       ├─< activities >── customers, projects, activity_types
       │        └──> trips (trip_id, se il rapportino è una trasferta)
       ├─< trips (organizer_id) ─< trip_participants >── users
       ├─< leave_requests
       └─< reminder_log
customers ─< projects
```

| Tabella | Contenuto |
|---|---|
| `users` | Dipendenti. `email` è l'email Microsoft (UPN) in minuscolo. `is_active = 0` blocca l'accesso. `role` è `employee` o `admin` (back office: approvazioni ferie, catalogo, utenti); i primi admin si dichiarano in `ADMIN_EMAILS`. |
| `user_preferences` | Orari dei promemoria (`"12:30,17:30"`), solo feriali, email di promemoria e di conferma sì/no, promemoria push sì/no, fuso orario. |
| `customers` | Clienti (`name`, `code`, `is_active`). |
| `projects` | Commesse, eventualmente collegate a un cliente. |
| `activity_types` | Tipi di attività (Intervento tecnico, Manutenzione, …). Alcuni sono già inseriti dalla prima migrazione. |
| `activities` | Rapportini: data, `start_time`/`end_time` (`HH:mm`), `minutes`, cliente, commessa, tipo, luogo, descrizione, materiali, fatturabile, `source` (`manual`, `voice` o `trip_confirmation`), `trip_id`. |
| `trips` | Trasferte: organizzatore, data, destinazione, cliente/commessa, `status` (`pending`, `confirmed`, `partially_confirmed` o `cancelled`). |
| `trip_participants` | Una riga per persona, organizzatore compreso: `role` (`organizer` o `participant`), `status` (`pending`, `confirmed` o `rejected`), `responded_at`, `note`, `activity_id` (rapportino creato alla conferma). |
| `leave_requests` | Ferie e permessi: tipo, date, ore o giorni, `status` (`pending`, `approved` o `rejected`), motivo, e chi/quando ha deciso (`decided_by`, `decided_at`, `decision_note`) dalla sezione Admin. |
| `reminder_log` | Promemoria (email e push) già inviati, per non mandarli due volte. |
| `push_subscriptions` | Iscrizioni Web Push della PWA e dei browser: endpoint, chiavi, utente. Vengono eliminate quando il browser le revoca. |
| `schema_migrations` | Gestita dal backend: versioni dello schema applicate. |

## Flusso di conferma della trasferta

1. L'organizzatore salva un rapportino con `trip = { destination, participantIds }`. Nella stessa transazione vengono creati:
   - la riga in `trips`, con stato `pending`;
   - le righe in `trip_participants`: l'organizzatore come `confirmed`, i colleghi come `pending`;
   - il rapportino dell'organizzatore in `activities`, con `trip_id`.
2. Ogni collega riceve un'email di invito e vede la trasferta in `GET /api/trips?scope=pending`.
3. Il collega risponde con `POST /api/trips/{id}/respond` e `{ "response": "confirm" | "reject", "note", "createActivity" }`:
   - con `confirm` e `createActivity = true`, il rapportino dell'organizzatore viene copiato tra quelli del collega (`source = trip_confirmation`);
   - lo stato della trasferta viene ricalcolato: `pending` finché qualcuno non ha risposto, `confirmed` se tutti hanno confermato, altrimenti `partially_confirmed`;
   - l'organizzatore riceve un'email con la risposta.

## Caricamento dati di esempio

```sql
INSERT INTO customers (name, code) VALUES ('Acme Industrie S.p.A.', 'ACM'), ('Rossi Costruzioni', 'RSC');
INSERT INTO projects (customer_id, name, code) VALUES (1, 'Impianto antincendio stabilimento Nord', 'P-2026-001');
INSERT INTO activity_types (name, sort_order) VALUES ('Reperibilità', 20);

-- Solo se AUTO_PROVISION_USERS=false: censire gli utenti autorizzati
INSERT INTO users (email, display_name) VALUES ('mario.rossi@azienda.it', 'Mario Rossi');
```

Per collegare un gestionale esistente basta alimentare `customers` e `projects`, ad esempio con un job notturno o una vista, mantenendo stabili gli `id`.
