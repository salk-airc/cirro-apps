import { useEffect, useState } from 'react';
import { DownloadIcon, TriangleAlertIcon } from 'lucide-react';
import { Card } from '@salk-airc/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@salk-airc/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@salk-airc/ui/tabs';
import { FileLink, FilesNote } from './cirro';
import { CompareHeatmap, LfcBars } from './charts';
import { formatNumber } from './format';
import type { Compare, GeneRow, Index, Prediction, View } from './types';
import { Page, PageHeader, Stats, Status } from './viewer-ui';

/** The theme salk-ui applied (the .dark or .light class on <html>), for the charts' colors. */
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

const stickyHead = 'sticky top-0 bg-card px-3 text-muted-foreground shadow-[inset_0_-1px_var(--border)]';

function GeneTable({ rows }: { rows: GeneRow[] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">None.</p>;
  const cols = ['Gene', 'Predicted LFC', 'SD across samples', 'Control (log1p)', 'Predicted (log1p)', 'Model rank'];
  return (
    <div className="max-h-[420px] overflow-auto rounded-lg border bg-card [&>[data-slot=table-container]]:overflow-visible">
      <Table className="tabular-nums">
        <TableHeader className="[&_tr]:border-b-0">
          <TableRow className="hover:bg-transparent">
            {cols.map((c, i) => <TableHead key={c} className={`${stickyHead}${i ? ' text-right' : ''}`}>{c}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.gene}>
              <TableCell className="px-3 font-medium">{r.gene}</TableCell>
              <TableCell className="px-3 text-right">{formatNumber(r.lfc, 3)}</TableCell>
              <TableCell className="px-3 text-right">{formatNumber(r.sd, 2)}</TableCell>
              <TableCell className="px-3 text-right">{formatNumber(r.control, 3)}</TableCell>
              <TableCell className="px-3 text-right">{formatNumber(r.predicted, 3)}</TableCell>
              <TableCell className="px-3 text-right" title={r.modelRank ? undefined : 'Changed only by the dataset mean shift, not by the model\'s residual'}>
                {r.modelRank === null ? '—' : r.modelRank > 0 ? `+${r.modelRank}` : r.modelRank}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PredictionView({ pred, theme }: { pred: Prediction; theme: 'light' | 'dark' }) {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    setView(undefined); setError(undefined);
    load<View>(pred.view).then(setView).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [pred]);

  return (
    <Card className="mt-4.5 min-w-0 gap-0 px-5.5">
      <p className="text-xs text-muted-foreground">{pred.control}</p>
      <h2 className="text-lg font-semibold tracking-tight">{pred.perturbation}</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {pred.type}; the model ranked {pred.upGenes} genes up and {pred.downGenes} down beyond the dataset mean shift
        {!pred.finished && ' (stopped at the token limit before the list ended)'}.
      </p>
      {error && <Status error={error} />}
      {!view && !error && <Status loading="Loading prediction…" />}
      {view && (
        <>
          <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
            <LfcBars up={view.up} down={view.down} theme={theme} />
            <div className="min-w-0 text-sm">
              <h3 className="mb-1.5 font-semibold">Model output (first sample, in rank order)</h3>
              <p className="mb-1 text-xs text-muted-foreground">Up beyond the mean shift</p>
              <p className="gene-list">{view.modelUp.slice(0, 60).join(' ') || '—'}</p>
              <p className="mt-3 mb-1 text-xs text-muted-foreground">Down beyond the mean shift</p>
              <p className="gene-list">{view.modelDown.slice(0, 60).join(' ') || '—'}</p>
              <details className="mt-3">
                <summary className="cursor-pointer text-muted-foreground">Perturbation as the model saw it</summary>
                <pre className="raw">{view.perturbationText}</pre>
              </details>
              <details className="mt-2">
                <summary className="cursor-pointer text-muted-foreground">Raw text of {view.samples.length === 1 ? 'the sample' : `all ${view.samples.length} samples`}</summary>
                {view.samples.map((s, i) => (
                  <pre key={i} className="raw">{`# sample ${i + 1}: ${s.tokens} tokens${s.finished ? '' : ', hit the token limit'}\n${s.text}`}</pre>
                ))}
              </details>
            </div>
          </div>
          <Tabs defaultValue="up" className="mt-5 gap-3">
            <TabsList variant="line" aria-label="Genes">
              <TabsTrigger value="up">Most increased ({view.up.length})</TabsTrigger>
              <TabsTrigger value="down">Most decreased ({view.down.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="up"><GeneTable rows={view.up} /></TabsContent>
            <TabsContent value="down"><GeneTable rows={view.down} /></TabsContent>
          </Tabs>
        </>
      )}
    </Card>
  );
}

/** The run's settings as a two-column table, styled like the predictions table. */
function SettingsTable({ settings }: { settings: Index['settings'] }) {
  const rows = Object.entries(settings).filter(([, v]) => v !== null && v !== '');
  return (
    <Card className="mt-4.5 min-w-0 gap-0 px-5.5">
      <h2 className="mb-2 text-base font-semibold tracking-tight">Run settings</h2>
      <div className="overflow-hidden rounded-lg border">
        <Table className="tabular-nums">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-56 px-3 text-muted-foreground">Setting</TableHead>
              <TableHead className="px-3 text-muted-foreground">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([k, v]) => (
              <TableRow key={k} className="hover:bg-transparent">
                <TableCell className="px-3 text-muted-foreground">{k}</TableCell>
                <TableCell className="px-3 font-medium break-all whitespace-normal">{v}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

function FileRow({ href, label, note }: { href: string; label: string; note: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <FileLink href={href} className="break-all"><DownloadIcon aria-hidden="true" />{label}</FileLink>
      <span className="text-xs text-muted-foreground">{note}</span>
    </li>
  );
}

export function App() {
  const [index, setIndex] = useState<Index>();
  const [compare, setCompare] = useState<Compare>();
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const theme = useResolvedTheme();

  useEffect(() => {
    load<Index>('index.json')
      .then((i) => { setIndex(i); setSelected(i.predictions[0]?.id); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    load<Compare>('compare.json').then(setCompare).catch(() => undefined);
  }, []);

  const pred = index?.predictions.find((p) => p.id === selected);
  const perturbations = new Set(index?.predictions.map((p) => p.perturbation)).size;

  return (
    <Page wide>
      <PageHeader eyebrow="CellGemma" title={index?.title ?? 'CellGemma predictions'} />
      {!index && <Status error={error} />}
      {index && (
        <>
          <Stats items={[
            { label: 'Predictions', value: index.predictions.length.toLocaleString() },
            { label: 'Controls', value: index.controls.length.toLocaleString() },
            { label: 'Perturbations', value: perturbations.toLocaleString() },
            { label: 'Genes', value: index.genes.toLocaleString() },
            { label: 'GPU time', value: `${formatNumber(index.generateSeconds / 60, 2)} min` },
          ]} />
          <p className="mt-3 flex gap-2 text-sm text-muted-foreground">
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>Model predictions, not measurements: research use only, to rank hypotheses for the bench. Each value is the
              predicted change in log1p expression of a pseudobulk control (all its cells summed), not of single cells.</span>
          </p>
          <SettingsTable settings={index.settings} />
          {index.warnings.map((w) => <p key={w} role="alert" className="mt-2 text-sm text-destructive">{w}</p>)}

          <div className="mt-5 max-h-[340px] overflow-auto rounded-lg border bg-card [&>[data-slot=table-container]]:overflow-visible">
            <Table className="tabular-nums">
              <TableHeader className="[&_tr]:border-b-0">
                <TableRow className="hover:bg-transparent">
                  {['Control', 'Perturbation', 'Type', 'Top increased', 'Top decreased', 'Mean |LFC|'].map((c, i) => (
                    <TableHead key={c} className={`${stickyHead}${i === 5 ? ' text-right' : ''}`}>{c}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {index.predictions.map((p) => (
                  <TableRow key={p.id} data-state={p.id === selected ? 'selected' : undefined} className="cursor-pointer"
                    onClick={() => setSelected(p.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(p.id); } }}
                    tabIndex={0} aria-selected={p.id === selected}>
                    <TableCell className="px-3">{p.control}</TableCell>
                    <TableCell className="px-3 font-medium">{p.perturbation}</TableCell>
                    <TableCell className="px-3 text-muted-foreground">{p.type}</TableCell>
                    <TableCell className="px-3">{p.topUp.join(', ')}</TableCell>
                    <TableCell className="px-3">{p.topDown.join(', ')}</TableCell>
                    <TableCell className="px-3 text-right">{formatNumber(p.meanAbsLfc, 3)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {pred && <PredictionView pred={pred} theme={theme} />}

          {compare && compare.predictions.length > 1 && compare.genes.length > 0 && (
            <Card className="mt-4.5 min-w-0 gap-0 px-5.5">
              <h2 className="text-base font-semibold tracking-tight">Compare predictions</h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                The {compare.genes.length} genes with the largest predicted change in any prediction; one column per prediction, in the table&rsquo;s order.
              </p>
              <CompareHeatmap data={compare} theme={theme} selected={selected} onSelect={setSelected} />
            </Card>
          )}

          <div className="mt-6">
            <h2 className="mb-2 text-base font-semibold tracking-tight">Files</h2>
            <FilesNote />
            <ul className="grid gap-2">
              <FileRow href="predictions.h5ad" label="predictions.h5ad" note="AnnData, one row per prediction: X predicted log1p expression, layers lfc and lfc_sd" />
              <FileRow href="tables/predicted_lfc.csv" label="predicted_lfc.csv" note="every gene × prediction, predicted LFC vs the control" />
              <FileRow href="tables/predicted_expression.csv" label="predicted_expression.csv" note="every gene × prediction, predicted log1p expression" />
              <FileRow href="tables/top_genes.csv" label="top_genes.csv" note="the most increased and decreased genes of each prediction" />
              <FileRow href="raw/prompts.jsonl" label="prompts.jsonl" note="the exact prompt of each prediction" />
              <FileRow href="raw/predictions.jsonl" label="predictions.jsonl" note="the model's raw text, every sample" />
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">
              CellGemma (Google DeepMind, Apache 2.0); torch {index.versions.torch}, transformers {index.versions.transformers}.
            </p>
          </div>
        </>
      )}
    </Page>
  );
}
