import { useId, useMemo, useRef, useState } from "react";

/** Searchable select: type to filter, arrows + Enter to choose. Works with mouse, touch and keyboard. */
export function Combobox<T>({
  label,
  items,
  value,
  onChange,
  itemLabel,
  itemDetail,
  placeholder = "Cerca…",
}: {
  label: string;
  items: T[];
  value: T | null;
  onChange: (v: T | null) => void;
  itemLabel: (t: T) => string;
  itemDetail?: (t: T) => string | null | undefined;
  placeholder?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? items.filter((i) => `${itemLabel(i)} ${itemDetail?.(i) ?? ""}`.toLowerCase().includes(q))
      : items;
    return list.slice(0, 100);
  }, [items, query, itemLabel, itemDetail]);

  const choose = (v: T | null) => {
    onChange(v);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div className="field combobox">
      <label htmlFor={id}>{label}</label>
      <div className="combobox-input">
        <input
          id={id}
          ref={inputRef}
          className="input"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          autoComplete="off"
          placeholder={value ? itemLabel(value) : placeholder}
          value={open ? query : value ? itemLabel(value) : ""}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && open && shown[active]) {
              e.preventDefault();
              choose(shown[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {value && (
          <button type="button" className="icon-btn clear" aria-label={`Svuota ${label}`} onClick={() => choose(null)}>
            ✕
          </button>
        )}
      </div>
      {open && (
        <ul className="combobox-list" id={`${id}-list`} role="listbox">
          {shown.map((item, i) => (
            <li
              key={i}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(item);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{itemLabel(item)}</span>
              {itemDetail?.(item) && <small>{itemDetail(item)}</small>}
            </li>
          ))}
          {shown.length === 0 && <li className="empty">Nessun risultato</li>}
        </ul>
      )}
    </div>
  );
}
