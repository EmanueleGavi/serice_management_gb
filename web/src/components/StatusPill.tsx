const LABELS: Record<string, string> = {
  pending: "In attesa",
  approved: "Approvata",
  rejected: "Rifiutata",
  confirmed: "Confermata",
  partially_confirmed: "Parz. confermata",
  cancelled: "Annullata",
};

export const statusLabel = (s?: string | null) => (s ? (LABELS[s] ?? s) : "—");

function tone(s?: string | null): string {
  if (!s) return "neutral";
  if (s === "partially_confirmed" || s === "pending") return "warn";
  if (s === "approved" || s === "confirmed") return "ok";
  if (s === "rejected" || s === "cancelled") return "bad";
  return "neutral";
}

export function StatusPill({ status, label }: { status?: string | null; label?: string }) {
  return <span className={`pill pill-${tone(status)}`}>{label ?? statusLabel(status)}</span>;
}

export function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "accent" }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}
