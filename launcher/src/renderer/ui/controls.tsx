import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useStore } from '../state';

export function Button({ variant = 'plain', busy, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'plain' | 'ghost' | 'danger'; busy?: boolean }): ReactNode {
  return <button type="button" {...rest} disabled={rest.disabled || busy} className={`btn btn-${variant} ${rest.className ?? ''}`}>{busy && <span className="spinner" />}{children}</button>;
}

export function IconButton({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }): ReactNode {
  return <button type="button" aria-label={label} title={label} {...rest} className={`icon-btn ${rest.className ?? ''}`}>{children}</button>;
}

export function Row({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }): ReactNode {
  return <div className="row"><div className="row-text"><div className="row-title">{title}</div>{hint && <div className="hint">{hint}</div>}</div><div className="row-control">{children}</div></div>;
}

export function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }): ReactNode {
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} className="toggle" onClick={() => onChange(!checked)}><span /></button>;
}

export function Slider({ label, value, min, max, step = 1, format, onChange, onCommit }: {
  label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange: (v: number) => void; onCommit?: (v: number) => void;
}): ReactNode {
  return <div className="slider">
    <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={(e) => onCommit?.(Number(e.currentTarget.value))} onKeyUp={(e) => onCommit?.(Number(e.currentTarget.value))} />
    <output>{format ? format(value) : value}</output>
  </div>;
}

export function Select<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean }): ReactNode {
  return <select aria-label={label} className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
    {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>;
}

/** Textfeld, das erst beim Verlassen oder mit Enter speichert. */
export function CommitInput({ label, value, placeholder, onCommit, type = 'text' }: { label: string; value: string; placeholder?: string; type?: string; onCommit: (value: string) => void }): ReactNode {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <input className="input" aria-label={label} type={type} spellCheck={false} placeholder={placeholder} value={draft}
    onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== value) onCommit(draft); }}
    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }): ReactNode {
  return <div className="tabs" role="tablist" aria-label={label}>
    {options.map((o) => <button type="button" role="tab" key={o.value} aria-selected={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
  </div>;
}

export function Dialog({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode }): ReactNode {
  const { setOverlays } = useStore();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    // Der eingebettete Browser liegt über der Seite und muss für Dialoge weichen.
    setOverlays((n) => n + 1);
    ref.current?.showModal();
    return () => setOverlays((n) => n - 1);
  }, [setOverlays]);
  return <dialog ref={ref} className="dialog" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}
    onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="dialog-body">
      <header><h2 id={id}>{title}</h2><IconButton label="Schließen" onClick={onClose}><X size={18} /></IconButton></header>
      <div className="dialog-content">{children}</div>
      <footer>{actions}</footer>
    </div>
  </dialog>;
}

export function Confirm({ title, text, action, onConfirm, onClose }: { title: string; text: string; action: string; onConfirm: () => void; onClose: () => void }): ReactNode {
  return <Dialog title={title} onClose={onClose} actions={<><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="danger" onClick={() => { onConfirm(); onClose(); }}>{action}</Button></>}><p>{text}</p></Dialog>;
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', ' ': 'Space', Enter: 'Enter', Tab: 'Tab',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete',
};

/** Übersetzt einen Tastendruck in die Schreibweise von Electron. Liefert null, solange nur Umschalttasten gedrückt sind. */
export function toAccelerator(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'>): string | null {
  let key: string | undefined;
  const letter = /^Key([A-Z])$/.exec(e.code), digit = /^Digit(\d)$/.exec(e.code), pad = /^Numpad(\d)$/.exec(e.code);
  if (/^F\d{1,2}$/.test(e.key)) key = e.key;
  else if (letter) key = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : letter[1];
  else if (digit) key = digit[1];
  else if (pad) key = `num${pad[1]}`;
  else key = KEY_NAMES[e.key];
  if (!key) return null;
  return [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}
export const prettyKey = (accelerator: string): string => accelerator.replace('Control', 'Strg').replace('Shift', 'Umschalt').replace(/num(\d)/, 'Num $1').replaceAll('+', ' + ');

export function HotkeyInput({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }): ReactNode {
  const [recording, setRecording] = useState(false);
  const [warning, setWarning] = useState('');
  return <div className="hotkey">
    <button type="button" aria-label={label} className={`input hotkey-field ${recording ? 'recording' : ''}`} onClick={() => setRecording(true)} onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        if (e.key === 'Escape') { setRecording(false); return; }
        const next = toAccelerator(e.nativeEvent);
        if (!next) return;
        // Eine einzelne Buchstabentaste wäre im ganzen System gesperrt, auch beim Laufen und Chatten.
        if (!next.includes('+') && !/^(F\d|num\d)/.test(next)) { setWarning('Bitte mit Strg, Alt oder Umschalt kombinieren, sonst fehlt dir die Taste beim Schreiben.'); return; }
        setWarning(''); setRecording(false); onChange(next);
      }}>{recording ? 'Taste drücken …' : value ? prettyKey(value) : 'Keine'}</button>
    {value && <IconButton label="Tastenkürzel entfernen" onClick={() => onChange('')}><X size={16} /></IconButton>}
    {warning && <div className="hint warn">{warning}</div>}
  </div>;
}

export function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }): ReactNode {
  return <div className="empty"><h3>{title}</h3><p>{text}</p>{children}</div>;
}

export const formatTime = (ms: number): string => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
