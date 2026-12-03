// Adapted from salk-airc/fold src/client/results/ResultView.tsx (MIT): the Fold API,
// retention and queue controls are removed; files are read from the dataset folder.
import { useState } from 'react';
import { ArrowLeftIcon, ChevronRightIcon, DownloadIcon } from 'lucide-react';
import { Button } from '@salk-airc/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@salk-airc/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@salk-airc/ui/table';
import { FileLink, FilesNote } from '../cirro';
import { PageHeader, Stats } from '../viewer-ui';
import { PaePlot } from './PaePlot';
import { StructureViewer } from './StructureViewer';
import type { PaePoint } from './paeSelection';
import type { JobSummary, Results } from '../types';

function ResultPanels({ jobId, rank, residueCount }: { jobId: string; rank: number; residueCount: number }) {
  const [selection, setSelection] = useState<PaePoint>();
  return (
    <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.72fr)]">
      <StructureViewer jobId={jobId} rank={rank} residueCount={residueCount} selection={selection} />
      <PaePlot jobId={jobId} rank={rank} selection={selection} onSelect={setSelection} />
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="mb-3 -ml-2.5 text-primary" onClick={onBack}>
      <ArrowLeftIcon aria-hidden="true" />All predictions
    </Button>
  );
}

export function ResultView({ job, run, onBack }: { job: JobSummary; run: Results['run']; onBack: () => void }) {
  const [rank, setRank] = useState(1);
  const model = job.models.find((candidate) => candidate.rank === rank) ?? job.models[0];
  const eyebrow = `${job.kind} · ${job.chains.map((chain) => chain.length).join(' + ')} residues`;
  if (!model) {
    return (
      <section>
        <BackButton onBack={onBack} />
        <PageHeader eyebrow={eyebrow} title={job.name} />
        <p role="alert" className="mt-6 text-destructive">No model was produced for {job.name}.</p>
      </section>
    );
  }

  const complex = job.kind === 'complex';
  return (
    <section>
      <BackButton onBack={onBack} />
      <PageHeader eyebrow={eyebrow} title={job.name}>
        {job.models.length > 1 && (
          <label className="grid gap-1 text-xs text-muted-foreground">Ranked model
            <Select value={model.rank} onValueChange={(value) => { if (value != null) setRank(value); }}
              items={job.models.map((candidate) => ({ value: candidate.rank, label: `Rank ${candidate.rank}` }))}>
              <SelectTrigger className="min-w-32 text-foreground"><SelectValue /></SelectTrigger>
              <SelectContent>
                {job.models.map((candidate) => (
                  <SelectItem key={candidate.rank} value={candidate.rank}>Rank {candidate.rank}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )}
      </PageHeader>
      <Stats items={[
        { label: 'Mean pLDDT', value: model.meanPlddt.toFixed(1) },
        { label: 'pTM', value: model.ptm.toFixed(2) },
        ...(complex ? [{ label: 'ipTM', value: model.iptm?.toFixed(2) ?? '—' }] : []),
        { label: 'Max PAE', value: `${model.maxPae.toFixed(1)} Å` },
      ]} />
      <p className="mt-3 text-sm text-muted-foreground">
        {complex
          ? 'pLDDT of 90 or more is very high local confidence; below 50 is very low. Use ipTM and PAE to judge chain placement.'
          : 'pLDDT of 90 or more is very high local confidence; below 50 is very low. Lower PAE supports relative domain placement.'}
      </p>
      {job.models.length > 1 && (
        <div className="mt-5 overflow-hidden rounded-lg border bg-card">
          <Table className="tabular-nums">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3 text-muted-foreground">Rank</TableHead>
                <TableHead className="px-3 text-right text-muted-foreground">Mean pLDDT</TableHead>
                <TableHead className="px-3 text-right text-muted-foreground">pTM</TableHead>
                {complex && <TableHead className="px-3 text-right text-muted-foreground">ipTM</TableHead>}
                <TableHead className="px-3 text-right text-muted-foreground">Max PAE</TableHead>
                <TableHead className="px-3"><span className="sr-only">Open</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {job.models.map((candidate) => {
                const current = candidate.rank === model.rank;
                return (
                  <TableRow key={candidate.rank} data-state={current ? 'selected' : undefined}
                    aria-current={current ? 'true' : undefined}>
                    <TableCell className="px-3 font-medium">{candidate.rank}</TableCell>
                    <TableCell className="px-3 text-right">{candidate.meanPlddt.toFixed(1)}</TableCell>
                    <TableCell className="px-3 text-right">{candidate.ptm.toFixed(2)}</TableCell>
                    {complex && <TableCell className="px-3 text-right">{candidate.iptm?.toFixed(2) ?? '—'}</TableCell>}
                    <TableCell className="px-3 text-right">{candidate.maxPae.toFixed(1)} Å</TableCell>
                    <TableCell className="px-3 text-right">
                      {current
                        ? <span className="text-xs text-muted-foreground">Showing</span>
                        : <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setRank(candidate.rank)}>View</Button>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      <ResultPanels key={`${job.id}:${model.rank}`} jobId={job.id} rank={model.rank}
        residueCount={job.chains.reduce((sum, chain) => sum + chain.length, 0)} />
      <section className="border-t pt-5" aria-label="Result downloads">
        <FilesNote />
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          <li><FileLink href={model.structure}><DownloadIcon aria-hidden="true" />Structure PDB</FileLink></li>
          <li><FileLink href={model.scores}><DownloadIcon aria-hidden="true" />Scores JSON</FileLink></li>
          {job.log && <li><FileLink href={job.log}><DownloadIcon aria-hidden="true" />Run log</FileLink></li>}
        </ul>
      </section>
      <details className="group mt-6 text-sm">
        <summary className="icon-text inline-flex cursor-pointer list-none gap-1 font-medium outline-none select-none focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon aria-hidden="true" className="transition-transform group-open:rotate-90" />Run details
        </summary>
        <dl className="mt-4 grid gap-x-7 gap-y-2.5 sm:grid-cols-2">
          {Object.entries(run).map(([key, value]) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{key}</dt>
              <dd className="break-words">{value === null ? 'Not reported' : String(value)}</dd>
            </div>
          ))}
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Model</dt>
            <dd><code className="font-mono text-xs break-all">{model.modelId}</code></dd>
          </div>
        </dl>
      </details>
    </section>
  );
}
