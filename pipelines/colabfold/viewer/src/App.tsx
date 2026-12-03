import { useEffect, useState } from 'react';
import { DownloadIcon, TriangleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@salk-airc/ui/alert';
import { Button } from '@salk-airc/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@salk-airc/ui/table';
import { FileLink, FilesNote } from './cirro';
import { getResults } from './api';
import { ResultView } from './results/ResultView';
import type { JobSummary, Results } from './types';
import { Page, PageHeader, Stats, Status } from './viewer-ui';

function jobFromHash(): string | undefined {
  const match = /^#job=(.+)$/.exec(window.location.hash);
  return match ? decodeURIComponent(match[1]!) : undefined;
}

function JobList({ data, onOpen }: { data: Results; onOpen: (id: string) => void }) {
  const best = (job: JobSummary) => job.models[0];
  const failed = data.failed ?? [];
  return (
    <>
      <PageHeader eyebrow="ColabFold · AlphaFold2" title={data.title} />
      <Stats items={[
        { label: 'Predictions', value: data.jobs.length.toLocaleString() },
        ...(failed.length > 0 ? [{ label: 'No model', value: failed.length.toLocaleString() }] : []),
      ]} />
      <div className="mt-6 overflow-hidden rounded-lg border bg-card">
        <Table className="tabular-nums">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="px-3 text-muted-foreground">Name</TableHead>
              <TableHead className="px-3 text-muted-foreground">Kind</TableHead>
              <TableHead className="px-3 text-right text-muted-foreground">Residues</TableHead>
              <TableHead className="px-3 text-right text-muted-foreground">Mean pLDDT</TableHead>
              <TableHead className="px-3 text-right text-muted-foreground">pTM</TableHead>
              <TableHead className="px-3 text-right text-muted-foreground">ipTM</TableHead>
              <TableHead className="px-3 text-right text-muted-foreground">Max PAE</TableHead>
              <TableHead className="px-3"><span className="sr-only">Open</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.jobs.map((job) => {
              const model = best(job);
              return (
                <TableRow key={job.id}>
                  <TableCell className="px-3 font-medium">{job.name}</TableCell>
                  <TableCell className="px-3 text-muted-foreground">{job.kind}</TableCell>
                  <TableCell className="px-3 text-right">{job.chains.map((chain) => chain.length).join(' + ')}</TableCell>
                  <TableCell className="px-3 text-right">{model ? model.meanPlddt.toFixed(1) : '—'}</TableCell>
                  <TableCell className="px-3 text-right">{model ? model.ptm.toFixed(2) : '—'}</TableCell>
                  <TableCell className="px-3 text-right">{model?.iptm != null ? model.iptm.toFixed(2) : '—'}</TableCell>
                  <TableCell className="px-3 text-right">{model ? `${model.maxPae.toFixed(1)} Å` : '—'}</TableCell>
                  <TableCell className="px-3 text-right">
                    <Button variant="link" size="sm" className="h-auto px-0" onClick={() => onOpen(job.id)}>View</Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {failed.length > 0 && (
        <Alert className="mt-4">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>{failed.length} {failed.length === 1 ? 'sequence' : 'sequences'} did not produce a model</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">{failed.map((item) => <li key={item.id}>{item.name}: {item.reason}</li>)}</ul>
          </AlertDescription>
        </Alert>
      )}
      <section className="mt-6 border-t pt-5" aria-label="Downloads">
        <FilesNote />
        <FileLink href="results.json"><DownloadIcon aria-hidden="true" />Summary JSON</FileLink>
      </section>
    </>
  );
}

export function App() {
  const [data, setData] = useState<Results>();
  const [error, setError] = useState<string>();
  const [jobId, setJobId] = useState(jobFromHash());

  useEffect(() => {
    getResults().then(setData).catch((err) => setError(err instanceof Error ? err.message : String(err)));
    const onHash = () => setJobId(jobFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const open = (id: string | undefined) => {
    window.location.hash = id ? `job=${encodeURIComponent(id)}` : '';
    setJobId(id);
  };

  const job = data?.jobs.find((candidate) => candidate.id === jobId);
  return (
    <Page>
      {!data && (
        <>
          <PageHeader eyebrow="ColabFold · AlphaFold2" title="ColabFold results" />
          <Status error={error} />
        </>
      )}
      {data && job && <ResultView job={job} run={data.run} onBack={() => open(undefined)} />}
      {data && !job && <JobList data={data} onOpen={open} />}
    </Page>
  );
}
