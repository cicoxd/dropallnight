import { type ReactNode, useEffect, useState } from 'react';
import type { OrderFlag, OrderStatus } from '@dropallnight/shared';
import { Inbox } from 'lucide-react';
import { routeStep, statusLabel, statusTone } from '@/lib/format';

export function StatusPill({ status, note }: { status: OrderStatus; note?: string | null }) {
  const tone = statusTone[status];
  return (
    <span className={`pill ${tone}`} title={note ?? undefined}>
      {status === 'purchasing' ? <span className="spin" /> : <span className="dot" />}
      {statusLabel[status]}
    </span>
  );
}

export function Flag({ flag }: { flag: OrderFlag }) {
  if (!flag) return <span className="muted">—</span>;
  return <span><span className={`flag ${flag}`} /> <span className="sec">{flag}</span></span>;
}

/** The signature: amazon.com → warehouse → UK customer, with the parcel's position. */
export function RouteLine({ status, large = false }: { status: OrderStatus; large?: boolean }) {
  const { step, moving, bad } = routeStep(status);
  const stop = (i: number) => `stop${i < step ? ' done' : ''}${i === step ? (bad ? ' bad' : moving ? ' done' : ' here') : ''}`;
  const seg = (i: number) => `seg${i < step ? ' done' : ''}${i === step && moving ? (bad ? ' bad' : ' here') : ''}`;
  return (
    <span className={`route${large ? ' route-lg' : ''}`} aria-label={`Rota adımı ${step + 1}/4`}>
      <i className={stop(0)} /><i className={seg(0)} /><i className={stop(1)} /><i className={seg(1)} /><i className={stop(2)} />
    </span>
  );
}

export function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return <div className="empty"><Inbox /> <span>{text}</span>{children}</div>;
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span className="track" />
      {label && <span>{label}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="tablist">
      {options.map(o => <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

let toastListener: ((t: string) => void) | null = null;
export function toast(text: string) { toastListener?.(text); }
export function Toaster() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    toastListener = (t) => { setText(t); setTimeout(() => setText(null), 2800); };
    return () => { toastListener = null; };
  }, []);
  return text ? <div className="toast" role="status">{text}</div> : null;
}
