import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

const icons = { info: Info, success: CircleCheck, error: CircleAlert, warning: TriangleAlert };
const labels = { info: 'Informação', success: 'Sucesso', error: 'Erro', warning: 'Atenção' };
export function Notice({
  children,
  tone = 'info',
  className = '',
  action,
}: {
  children: ReactNode;
  tone?: keyof typeof icons;
  className?: string;
  action?: ReactNode;
}) {
  const Icon = icons[tone];
  return (
    <div
      className={`noel-notice ${className}`}
      role={tone === 'error' ? 'alert' : 'status'}
      data-tone={tone}
    >
      <Icon size={19} aria-hidden="true" />
      <div className="min-w-0">
        <span className="sr-only">{labels[tone]}. </span>
        {children}
      </div>
      {action}
    </div>
  );
}
export function Loading({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div role="status" className={`noel-loading ${className}`}>
      <span className="noel-spinner" aria-hidden="true" />
      {children}
    </div>
  );
}
