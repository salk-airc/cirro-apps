import { useEffect, useId, useState, type ReactNode } from 'react';
import { CheckIcon, ChevronRightIcon, DownloadIcon } from 'lucide-react';
import { Badge } from '@salk-airc/ui/badge';
import { Button } from '@salk-airc/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@salk-airc/ui/card';
import { Table, TableBody, TableCell, TableRow } from '@salk-airc/ui/table';
import { cn } from 'cn';
import { FileLink, FilesNote } from './cirro';
import { LossChart, type Point } from './LossChart';
import { PartAccuracy, type PartScore } from './PartAccuracy';
import { Page, PageHeader, Stats, Status } from './viewer-ui';

interface Part {
  name: string;
  dir: string;
  epochs: number;
  bestValLoss: number | null;
  bestEpoch: number | null;
  curve: Point[];
  nodes: string[];
  files: string[];
  hasCheckpoint: boolean;
  evaluation: {
    frames: number;
    errorMedian: number | null;
    errorP90: number | null;
    mOKS: number | null;
    oksMAP: number | null;
    mPCK: number | null;
    visibleRecall: number | null;
    pckParts: PartScore[];
  } | null;
}

interface Summary {
  title: string;
  modelType: string;
  generatedAt: string;
  run: Record<string, string>;
  parts: Part[];
}

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);
const px = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)} px`);

const PART_LABEL: Record<string, string> = {
  single_instance: 'Single instance',
  centroid: 'Centroid (finds each animal)',
  centered_instance: 'Centered instance (poses each animal)',
  bottomup: 'Bottom-up',
};
const TYPE_LABEL: Record<string, string> = {
  single_instance: 'Single animal',
  topdown: 'Top-down (multi-animal)',
  bottomup: 'Bottom-up (multi-animal)',
};

function fmt(v: number | null): string {
  if (v === null) return '—';
  return Math.abs(v) < 1e-3 ? v.toExponential(2) : Number(v.toPrecision(3)).toString();
}

/** A section that opens and closes (salk-ui has no collapsible, so a ghost Button toggles it). */
function Disclosure({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className={className}>
      <Button variant="ghost" size="sm" className="-ml-2.5 text-muted-foreground" aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>
        <ChevronRightIcon data-icon="inline-start" aria-hidden="true" className={cn('transition-transform', open && 'rotate-90')} />
        {label}
      </Button>
      <div id={id} hidden={!open} className="pt-2">{children}</div>
    </div>
  );
}

function Metric({ label, value, note, big }: { label: ReactNode; value: ReactNode; note?: ReactNode; big?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('font-semibold tabular-nums', big && 'text-xl')}>{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function PartCard({ p }: { p: Part }) {
  return (
    <Card className="gap-5">
      <CardHeader className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2.5">
        <CardTitle className="text-base font-semibold">{PART_LABEL[p.name] ?? p.name}</CardTitle>
        <dl className="flex flex-wrap gap-x-6 gap-y-1.5">
          <Metric label="Best validation loss" value={fmt(p.bestValLoss)} />
          <Metric label="at epoch" value={p.bestEpoch ?? '—'} />
          <Metric label="Epochs run" value={p.epochs} />
        </dl>
      </CardHeader>
      <CardContent className="grid gap-5">
        {p.evaluation && (
          <div className="border-b pb-5">
            <h3 className="mb-3 text-sm font-semibold">How well it does on {p.evaluation.frames} held-out frames</h3>
            <dl className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-5 gap-y-3">
              <Metric big label="Typical error" value={px(p.evaluation.errorMedian)} note="median distance from the label" />
              <Metric big label="Worst 10%" value={px(p.evaluation.errorP90)} note="90th percentile error" />
              <Metric big label="Points found" value={pct(p.evaluation.visibleRecall)} note="of labeled, visible points" />
              <Metric big label="mOKS" value={p.evaluation.mOKS === null ? '—' : p.evaluation.mOKS.toFixed(2)}
                note="0–1, pose similarity (1 = perfect)" />
            </dl>
            <PartAccuracy parts={p.evaluation.pckParts} />
          </div>
        )}
        <div>
          <h3 className="mb-2 text-sm font-semibold">Training curves</h3>
          <LossChart points={p.curve} bestEpoch={p.bestEpoch} />
          <p className="mt-2 text-xs text-muted-foreground">
            Lower is better. Validation loss flattening while training loss keeps falling means more labels would
            help more than more epochs. Training stops early when validation stops improving.
          </p>
        </div>
        <Disclosure label={<>Files in <code className="font-mono text-xs">{p.dir}</code></>}>
          <FilesNote />
          <ul className="grid gap-1.5 text-sm">
            {p.files.map((f) => (
              <li key={f}><FileLink href={`${p.dir}/${f}`}><DownloadIcon aria-hidden="true" />{f}</FileLink></li>
            ))}
          </ul>
        </Disclosure>
      </CardContent>
    </Card>
  );
}

export function App() {
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetch('summary.json')
      .then((r) => { if (!r.ok) throw new Error('summary.json could not be loaded.'); return r.json(); })
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const nodes = data?.parts.find((p) => p.nodes.length)?.nodes ?? [];
  return (
    <Page>
      <PageHeader
        eyebrow={<>SLEAP training{data?.run['sleap-nn'] ? ` · sleap-nn ${data.run['sleap-nn']}` : ''}</>}
        title={data?.title ?? 'SLEAP model training'} />
      {!data && <Status error={error} />}
      {data && (
        <>
          <Stats className="mb-5" items={[
            { label: 'Model', value: TYPE_LABEL[data.modelType] ?? data.modelType },
            { label: 'Parts trained', value: data.parts.length },
            { label: 'Epochs', value: Math.max(...data.parts.map((p) => p.epochs)) },
            { label: 'Body parts', value: nodes.length || '—' },
          ]} />

          <Card className="mb-5 bg-primary/5 ring-primary/35">
            <CardHeader>
              <CardTitle className="icon-text flex gap-2 text-base font-semibold">
                <CheckIcon aria-hidden="true" className="text-primary" />Use this model
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <p>
                Run <strong className="font-semibold">Track Animal Poses (SLEAP)</strong> on your videos and,
                under <em>Trained model folder(s)</em>, pick {data.parts.length > 1 ? 'both of these folders' : 'this folder'} from
                this dataset:
              </p>
              <ul className="grid list-disc gap-1 pl-5">
                {data.parts.map((p) => <li key={p.name}><code className="font-mono text-[0.8rem]">{p.dir}</code></li>)}
              </ul>
              {nodes.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="mr-1">Skeleton</span>
                  {nodes.map((n) => <Badge key={n} variant="secondary">{n}</Badge>)}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-5">
            {data.parts.map((p) => <PartCard key={p.name} p={p} />)}
          </div>

          <Disclosure label="Run details" className="mt-5">
            <div className="overflow-hidden rounded-lg border bg-card">
              <Table>
                <TableBody>
                  {Object.entries(data.run).map(([k, v]) => (
                    <TableRow key={k} className="hover:bg-transparent">
                      <TableCell className="w-1/3 px-3 text-muted-foreground">{k}</TableCell>
                      <TableCell className="px-3 whitespace-normal break-all">{v}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Disclosure>
        </>
      )}
    </Page>
  );
}
