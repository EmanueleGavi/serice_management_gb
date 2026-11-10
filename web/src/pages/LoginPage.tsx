export function LoginPage({ onLogin, error, busy }: { onLogin: () => void; error: string | null; busy: boolean }) {
  return (
    <div className="login">
      <div className="login-card">
        <img src="/icons/icon.svg" alt="" width={72} height={72} />
        <h1>GB Attività</h1>
        <p className="muted">
          Compila i rapportini tecnici anche a voce, conferma le trasferte con i colleghi e consulta lo storico di
          attività, ferie e permessi.
        </p>
        <button className="btn primary block ms" onClick={onLogin} disabled={busy}>
          <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true">
            <rect x="1" y="1" width="9" height="9" fill="#f25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
            <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
            <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
          </svg>
          {busy ? "Accesso in corso…" : "Accedi con Microsoft"}
        </button>
        {error && <p className="error-text">{error}</p>}
      </div>
    </div>
  );
}
