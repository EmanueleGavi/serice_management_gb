import { useEffect, useState } from "react";
import type { Colleague } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Modal } from "./Modal";

export function ColleaguePicker({
  selected,
  onChange,
  onClose,
}: {
  selected: Colleague[];
  onChange: (c: Colleague[]) => void;
  onClose: () => void;
}) {
  const { api } = useSession();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Colleague[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .colleagues(query)
        .then((r) => !cancelled && setResults(r))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [api, query]);

  const toggle = (c: Colleague) =>
    onChange(selected.some((s) => s.id === c.id) ? selected.filter((s) => s.id !== c.id) : [...selected, c]);

  return (
    <Modal
      title="Colleghi in trasferta"
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={onClose}>
          Fatto ({selected.length})
        </button>
      }
    >
      <input
        className="input"
        autoFocus
        placeholder="Cerca per nome o email"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {loading && <div className="progress" />}
      <ul className="check-list">
        {results.map((c) => (
          <li key={c.id}>
            <label>
              <input type="checkbox" checked={selected.some((s) => s.id === c.id)} onChange={() => toggle(c)} />
              <span>
                {c.name}
                <small>{c.email}</small>
              </span>
            </label>
          </li>
        ))}
        {!loading && results.length === 0 && <li className="muted">Nessun collega trovato</li>}
      </ul>
    </Modal>
  );
}
