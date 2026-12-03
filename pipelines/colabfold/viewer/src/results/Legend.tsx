import type { ReactNode } from 'react';
import { cn } from 'cn';

/** A row of color swatches with labels (pLDDT key, PAE scale, selected residues). */
export function Legend({ items, label, className }: {
  items: { key: string; color: string; label: ReactNode }[]; label?: string; className?: string;
}) {
  return (
    <div className={cn('mt-2.5 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground', className)} aria-label={label}>
      {items.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1.5">
          <i className="size-2.5 rounded-full" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}
