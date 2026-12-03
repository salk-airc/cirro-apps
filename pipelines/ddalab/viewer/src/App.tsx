import { useEffect, useState } from 'react';
import { DownloadIcon } from 'lucide-react';
import { Card } from '@salk-airc/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@salk-airc/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@salk-airc/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@salk-airc/ui/tabs';
import { FileLink, FilesNote } from './cirro';
import { Heatmap } from './Heatmap';
import { formatNumber } from './format';
import type { Index, Recording, View } from './types';
import { Page, PageHeader, Stats, Status } from './viewer-ui';

/** The theme salk-ui applied (the .dark or .light class on <html>), for the heatmap's canvas colors. */
function useResolvedTheme() {
  const read = () => document.documentElement.classList.contains('dark') ? 'dark' as const : 'light' as const;
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

function load<T>(url: string): Promise<T> {
  return fetch(url).then((r) => { if (!r.ok) throw new Error(`${url} could not be loaded.`); return r.json() as Promise<T>; });
}

function FileRow({ href, label, note }: { href: string; label: string; note: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <FileLink href={href} className="break-all"><DownloadIcon aria-hidden="true" />{label}</FileLink>
      <span className="text-xs text-muted-foreground">{note}</span>
    </li>
  );
}

function RecordingView({ rec, theme }: { rec: Recording; theme: 'light' | 'dark' }) {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<string>();
  const [variantId, setVariantId] = useState(rec.variants[0]?.id);

  useEffect(() => {
    setView(undefined); setError(undefined);
    setVariantId((id) => rec.variants.some((v) => v.id === id) ? id : rec.variants[0]?.id);
    load<View>(rec.view).then(setView).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [rec]);

  const variant = view?.variants.find((v) => v.id === variantId);
  const csv = rec.variants.find((v) => v.id === variantId)?.csv;

  return (
    <section>
      <Stats items={[
        { label: 'Duration', value: `${formatNumber((rec.end ?? 0) - (rec.start ?? 0))} s` },
        { label: 'Windows', value: rec.windows.toLocaleString() },
        { label: 'Channels', value: rec.channels.length.toLocaleString() },
        { label: 'Variants', value: rec.variants.length },
      ]} />
      <Tabs value={variantId ?? null} onValueChange={(v) => setVariantId(v as string)} className="mt-5 gap-4">
        <TabsList variant="line" aria-label="Variants">
          {rec.variants.map((v) => <TabsTrigger key={v.id} value={v.id}>{v.label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value={variantId ?? null}>
          {error && <Status error={error} />}
          {!view && !error && <Status loading={`Loading ${rec.name}…`} />}
          {variant && view && (
            <>
              <Card className="mb-4.5 min-w-0 gap-0 px-5.5">
                <h2 className="text-base font-semibold tracking-tight">{variant.label}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {rec.name}, {variant.rows.length} {variant.rows.length === 1 ? 'row' : 'rows'}
                  {rec.binned ? `, ${rec.windows.toLocaleString()} windows averaged into ${view.t.length.toLocaleString()} columns` : ''}
                </p>
                <Heatmap variant={variant} t={view.t} theme={theme} />
              </Card>
              {variant.meanAbs.length > 0 && (
                // The scroll box is this div, so the header row can stick to its top.
                <div className="max-h-[360px] overflow-auto rounded-lg border bg-card [&>[data-slot=table-container]]:overflow-visible">
                  <Table className="tabular-nums">
                    <TableHeader className="[&_tr]:border-b-0">
                      <TableRow className="hover:bg-transparent">
                        {['Row', 'Mean |value|', 'Peak |value|'].map((label, i) => (
                          <TableHead key={label}
                            className={`sticky top-0 bg-card px-3 text-muted-foreground shadow-[inset_0_-1px_var(--border)]${i ? ' text-right' : ''}`}>
                            {label}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {variant.rows.map((r, i) => (
                        <TableRow key={r + i}>
                          <TableCell className="px-3">{r}</TableCell>
                          <TableCell className="px-3 text-right">{formatNumber(variant.meanAbs[i], 4)}</TableCell>
                          <TableCell className="px-3 text-right">{formatNumber(variant.peakAbs[i], 4)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="mt-4.5">
                <FilesNote />
                <ul className="grid gap-2">
                  {csv && <FileRow href={csv} label={csv.split('/').pop() ?? csv} note="every window of this variant" />}
                  <FileRow href={rec.result} label={rec.result.split('/').pop() ?? rec.result}
                    note="DDALAB result, opens in DDALAB (Import) and records the exact settings" />
                </ul>
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>
    </section>
  );
}

export function App() {
  const [index, setIndex] = useState<Index>();
  const [error, setError] = useState<string>();
  const [stem, setStem] = useState<string>();
  const theme = useResolvedTheme();

  useEffect(() => {
    load<Index>('index.json')
      .then((i) => { setIndex(i); setStem(i.recordings[0]?.stem); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const rec = index?.recordings.find((r) => r.stem === stem);

  return (
    <Page>
      <PageHeader eyebrow={`DDALAB ${index?.ddalab ?? ''}`} title={index?.title ?? 'DDA results'} />
      {!index && <Status error={error} />}
      {index && (
        <>
          <div className="mt-4.5 mb-1 flex flex-wrap items-end gap-x-7 gap-y-3">
            {index.recordings.length > 1 && (
              <label className="grid gap-1 text-xs text-muted-foreground">Recording
                <Select value={stem} onValueChange={(v) => v && setStem(v)}
                  items={index.recordings.map((r) => ({ value: r.stem, label: r.name }))}>
                  <SelectTrigger className="max-w-full min-w-44 text-foreground"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {index.recordings.map((r) => <SelectItem key={r.stem} value={r.stem}>{r.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>
            )}
            <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-xs">
              {Object.entries(index.settings).filter(([, v]) => v !== null && v !== '').map(([k, v]) => (
                <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{v}</dd></div>
              ))}
            </dl>
          </div>
          {rec ? <RecordingView rec={rec} theme={theme} /> : <p className="mt-6 text-muted-foreground">This run has no recordings.</p>}
        </>
      )}
    </Page>
  );
}
