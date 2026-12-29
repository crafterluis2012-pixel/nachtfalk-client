import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useStore } from '../state';
import { IconButton } from './controls';

export function Toasts({ inline }: { inline?: boolean }): ReactNode {
  const { toasts, dismiss } = useStore();
  return <div className={`toasts ${inline ? 'inline' : ''}`} aria-live="polite">
    {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
      <div><strong>{t.title}</strong>{t.text && <p>{t.text}</p>}</div>
      <IconButton label="Meldung schließen" onClick={() => dismiss(t.id)}><X size={16} /></IconButton>
    </div>)}
  </div>;
}
