// Page pieces every cirro-apps viewer shares, built on salk-ui (@salk-airc/ui). The same file is
// copied into every viewer (pipelines/*/viewer/src/viewer-ui.tsx); change them together.
import type { ReactNode } from 'react';
import { ThemeButton } from '@salk-airc/ui/theme-button';
import { cn } from 'cn';

/** The page: a centered column with the salk-ui background. */
export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className={cn('mx-auto w-[min(1180px,100%-32px)] pt-8 pb-16', wide && 'w-[min(1440px,100%-32px)]')}>
      {children}
    </main>
  );
}

/** The title row: the tool and version above the dataset's name, and the shared theme button. */
export function PageHeader({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4 border-b pb-5">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1.5 text-sm font-semibold text-primary break-words">{eyebrow}</p>}
        <h1 className="text-[clamp(1.6rem,4vw,2.2rem)] leading-tight font-semibold tracking-tight">{title}</h1>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {children}
        <ThemeButton />
      </div>
    </header>
  );
}

/** A row of big numbers under the header. */
export function Stats({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn('flex flex-wrap border-b', className)}>
      {items.map((item, i) => (
        <div key={i} className="flex-[1_1_140px] px-4.5 pt-4 pb-3.5 shadow-[inset_1px_0_var(--border)] first:pl-0 first:shadow-none">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 text-2xl font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A loading or error line for the whole page. */
export function Status({ error, loading }: { error?: string; loading?: ReactNode }) {
  if (error) return <p role="alert" className="mt-6 text-destructive">{error}</p>;
  return <p role="status" className="mt-6 text-muted-foreground">{loading ?? 'Loading results…'}</p>;
}
