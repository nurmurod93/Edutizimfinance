import type { ReactNode } from 'react';
import { sums } from './format';

export function Card({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="card-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Row({
  label,
  value,
  indent = 0,
  strong = false,
}: {
  label: string;
  value: number;
  indent?: number;
  strong?: boolean;
}) {
  return (
    <tr className={strong ? 'strong' : undefined}>
      <td style={{ paddingLeft: 12 + indent * 18 }}>{label}</td>
      <td className="num">{sums(value)}</td>
    </tr>
  );
}

export function GroupRow({ label }: { label: string }) {
  return (
    <tr className="group">
      <td colSpan={2}>{label}</td>
    </tr>
  );
}

export function Btn({
  children,
  onClick,
  kind = 'default',
  disabled,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return (
    <button className={`btn ${kind}`} onClick={onClick} disabled={disabled} type={type}>
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">
        {label}
        {hint && <em> {hint}</em>}
      </span>
      {children}
    </label>
  );
}

export function Msg({ kind, children }: { kind: 'ok' | 'error' | 'warn'; children: ReactNode }) {
  return <p className={`msg ${kind}`}>{children}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="muted empty">{children}</p>;
}
