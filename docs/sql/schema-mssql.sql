-- migration 001_initial_schema
GO
CREATE TABLE [users] ([id] int identity(1,1) not null primary key, [email] nvarchar(320) not null, [display_name] nvarchar(200), [entra_oid] nvarchar(64), [is_active] bit not null CONSTRAINT [users_is_active_default] DEFAULT '1', [created_at] datetime2 not null CONSTRAINT [users_created_at_default] DEFAULT CURRENT_TIMESTAMP, [last_login_at] datetime2);
CREATE UNIQUE INDEX [users_email_unique] ON [users] ([email]) WHERE [email] IS NOT NULL
GO
CREATE TABLE [user_preferences] ([user_id] int, [reminder_times] nvarchar(100) not null CONSTRAINT [user_preferences_reminder_times_default] DEFAULT '12:30,17:30', [weekdays_only] bit not null CONSTRAINT [user_preferences_weekdays_only_default] DEFAULT '1', [email_reminders] bit not null CONSTRAINT [user_preferences_email_reminders_default] DEFAULT '1', [email_confirmations] bit not null CONSTRAINT [user_preferences_email_confirmations_default] DEFAULT '1', [time_zone] nvarchar(64) not null CONSTRAINT [user_preferences_time_zone_default] DEFAULT 'Europe/Rome', CONSTRAINT [user_preferences_pkey] PRIMARY KEY ([user_id]), CONSTRAINT [user_preferences_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]))
GO
CREATE TABLE [customers] ([id] int identity(1,1) not null primary key, [name] nvarchar(200) not null, [code] nvarchar(50), [is_active] bit not null CONSTRAINT [customers_is_active_default] DEFAULT '1')
GO
CREATE TABLE [projects] ([id] int identity(1,1) not null primary key, [customer_id] int, [name] nvarchar(200) not null, [code] nvarchar(50), [is_active] bit not null CONSTRAINT [projects_is_active_default] DEFAULT '1', CONSTRAINT [projects_customer_id_foreign] FOREIGN KEY ([customer_id]) REFERENCES [customers] ([id]))
GO
CREATE TABLE [activity_types] ([id] int identity(1,1) not null primary key, [name] nvarchar(100) not null, [sort_order] int not null CONSTRAINT [activity_types_sort_order_default] DEFAULT '0', [is_active] bit not null CONSTRAINT [activity_types_is_active_default] DEFAULT '1');
CREATE UNIQUE INDEX [activity_types_name_unique] ON [activity_types] ([name]) WHERE [name] IS NOT NULL
GO
CREATE TABLE [trips] ([id] int identity(1,1) not null primary key, [organizer_id] int not null, [trip_date] date not null, [destination] nvarchar(300) not null, [customer_id] int, [project_id] int, [start_time] nvarchar(5), [end_time] nvarchar(5), [description] nvarchar(max), [status] nvarchar(30) not null CONSTRAINT [trips_status_default] DEFAULT 'pending', [created_at] datetime2 not null CONSTRAINT [trips_created_at_default] DEFAULT CURRENT_TIMESTAMP, [updated_at] datetime2 not null CONSTRAINT [trips_updated_at_default] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [trips_organizer_id_foreign] FOREIGN KEY ([organizer_id]) REFERENCES [users] ([id]), CONSTRAINT [trips_customer_id_foreign] FOREIGN KEY ([customer_id]) REFERENCES [customers] ([id]), CONSTRAINT [trips_project_id_foreign] FOREIGN KEY ([project_id]) REFERENCES [projects] ([id]))
GO
CREATE TABLE [activities] ([id] int identity(1,1) not null primary key, [user_id] int not null, [work_date] date not null, [start_time] nvarchar(5), [end_time] nvarchar(5), [minutes] int not null, [customer_id] int, [project_id] int, [activity_type_id] int, [location] nvarchar(300), [description] nvarchar(max) not null, [materials] nvarchar(max), [billable] bit not null CONSTRAINT [activities_billable_default] DEFAULT '1', [source] nvarchar(30) not null CONSTRAINT [activities_source_default] DEFAULT 'manual', [trip_id] int, [created_at] datetime2 not null CONSTRAINT [activities_created_at_default] DEFAULT CURRENT_TIMESTAMP, [updated_at] datetime2 not null CONSTRAINT [activities_updated_at_default] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [activities_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]), CONSTRAINT [activities_customer_id_foreign] FOREIGN KEY ([customer_id]) REFERENCES [customers] ([id]), CONSTRAINT [activities_project_id_foreign] FOREIGN KEY ([project_id]) REFERENCES [projects] ([id]), CONSTRAINT [activities_activity_type_id_foreign] FOREIGN KEY ([activity_type_id]) REFERENCES [activity_types] ([id]), CONSTRAINT [activities_trip_id_foreign] FOREIGN KEY ([trip_id]) REFERENCES [trips] ([id]));
CREATE INDEX [ix_activities_user_date] ON [activities] ([user_id], [work_date])
GO
CREATE TABLE [trip_participants] ([id] int identity(1,1) not null primary key, [trip_id] int not null, [user_id] int not null, [role] nvarchar(20) not null CONSTRAINT [trip_participants_role_default] DEFAULT 'participant', [status] nvarchar(20) not null CONSTRAINT [trip_participants_status_default] DEFAULT 'pending', [responded_at] datetime2, [note] nvarchar(500), [activity_id] int, CONSTRAINT [trip_participants_trip_id_foreign] FOREIGN KEY ([trip_id]) REFERENCES [trips] ([id]) ON DELETE CASCADE, CONSTRAINT [trip_participants_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]));
CREATE UNIQUE INDEX [ux_trip_participants] ON [trip_participants] ([trip_id], [user_id]) WHERE [trip_id] IS NOT NULL AND [user_id] IS NOT NULL;
CREATE INDEX [ix_trip_participants_user] ON [trip_participants] ([user_id], [status])
GO
CREATE TABLE [leave_requests] ([id] int identity(1,1) not null primary key, [user_id] int not null, [leave_type] nvarchar(50) not null, [start_date] date not null, [end_date] date not null, [hours] nvarchar(5), [days] decimal(5, 2), [status] nvarchar(20) not null CONSTRAINT [leave_requests_status_default] DEFAULT 'pending', [reason] nvarchar(500), [created_at] datetime2 not null CONSTRAINT [leave_requests_created_at_default] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [leave_requests_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]));
CREATE INDEX [ix_leave_user_date] ON [leave_requests] ([user_id], [start_date])
GO
CREATE TABLE [reminder_log] ([id] int identity(1,1) not null primary key, [user_id] int not null, [reminder_key] nvarchar(30) not null, [sent_at] datetime2 not null CONSTRAINT [reminder_log_sent_at_default] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [reminder_log_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]));
CREATE UNIQUE INDEX [ux_reminder_log] ON [reminder_log] ([user_id], [reminder_key]) WHERE [user_id] IS NOT NULL AND [reminder_key] IS NOT NULL
GO
insert into [activity_types] ([name], [sort_order]) values ('Intervento tecnico', 0), ('Installazione', 1), ('Manutenzione', 2), ('Assistenza remota', 3), ('Collaudo', 4), ('Formazione', 5), ('Riunione', 6), ('Attività interna', 7)
GO
-- migration 002_web_push
GO
CREATE TABLE [push_subscriptions] ([id] int identity(1,1) not null primary key, [user_id] int not null, [endpoint] nvarchar(max) not null, [endpoint_hash] nvarchar(64) not null, [p256dh] nvarchar(200) not null, [auth] nvarchar(100) not null, [user_agent] nvarchar(300), [created_at] datetime2 not null CONSTRAINT [push_subscriptions_created_at_default] DEFAULT CURRENT_TIMESTAMP, CONSTRAINT [push_subscriptions_user_id_foreign] FOREIGN KEY ([user_id]) REFERENCES [users] ([id]));
CREATE UNIQUE INDEX [push_subscriptions_endpoint_hash_unique] ON [push_subscriptions] ([endpoint_hash]) WHERE [endpoint_hash] IS NOT NULL;
CREATE INDEX [ix_push_subscriptions_user] ON [push_subscriptions] ([user_id])
GO
ALTER TABLE [user_preferences] ADD [push_reminders] bit not null CONSTRAINT [user_preferences_push_reminders_default] DEFAULT '1'
GO
-- migration 003_backoffice
GO
ALTER TABLE [users] ADD [role] nvarchar(20) not null CONSTRAINT [users_role_default] DEFAULT 'employee'
GO
ALTER TABLE [leave_requests] ADD [decided_by] int, [decided_at] datetime2, [decision_note] nvarchar(500);
ALTER TABLE [leave_requests] ADD CONSTRAINT [leave_requests_decided_by_foreign] FOREIGN KEY ([decided_by]) REFERENCES [users] ([id])
GO

