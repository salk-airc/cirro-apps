import { useEffect, useMemo, useState } from 'react';
import { ArrowDownIcon, ArrowUpIcon, DownloadIcon, XIcon } from 'lucide-react';
import { Button } from '@salk-airc/ui/button';
import { Card } from '@salk-airc/ui/card';
import { Input } from '@salk-airc/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@salk-airc/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@salk-airc/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@salk-airc/ui/tabs';
import { cn } from 'cn';
import { Histogram } from './Histogram';
import { formatNumber, prettyColumn } from './format';
import type { ImageSet, Results, Table as ResultTable } from './types';
import { FileLink, FilesNote, ImageDialog, datasetPath, inCirro } from './cirro';
import { Page, PageHeader, Stats, Status } from './viewer-ui';

const PAGE = 100;

function ImagesView({ data }: { data: Results }) {
  const metaKeys = useMemo(() => [...new Set(data.images.flatMap((i) => Object.keys(i.metadata)))], [data]);
  const countKeys = useMemo(() => [...new Set(data.images.flatMap((i) => Object.keys(i.counts)))], [data]);
  const firstChannel = useMemo(() => Object.keys(data.images[0]?.files ?? {})[0], [data]);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: '#', dir: 1 });
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<ImageSet>();
  const [full, setFull] = useState<string>();

  const value = (img: ImageSet, key: string): string | number => {
    if (key === '#') return img.number;
    if (key.startsWith('count:')) return img.counts[key.slice(6)] ?? -Infinity;
    if (key.startsWith('meta:')) return img.metadata[key.slice(5)] ?? '';
    return firstChannel ? img.files[firstChannel] ?? '' : '';
  };
  const sorted = useMemo(() => [...data.images].sort((a, b) => {
    const x = value(a, sort.key), y = value(b, sort.key);
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir;
  }), [data, sort]);
  const rows = sorted.slice(page * PAGE, (page + 1) * PAGE);
  const pages = Math.ceil(sorted.length / PAGE);

  const header = (key: string, label: string, numeric = false) => (
    <TableHead key={key} className={cn('px-3 text-muted-foreground', numeric && 'text-right')}
      aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="icon-text inline-flex gap-1 font-medium hover:text-foreground"
        onClick={() => setSort({ key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 })}>
        {label}
        {sort.key === key && (sort.dir === 1 ? <ArrowUpIcon aria-hidden="true" /> : <ArrowDownIcon aria-hidden="true" />)}
      </button>
    </TableHead>
  );

  return (
    <section>
      {full && <ImageDialog src={full} name={full.split('/').pop() ?? full}
        hint={<>Full size: <code className="font-mono text-xs">{datasetPath(full)}</code>. Right-click the image to save it.</>}
        onClose={() => setFull(undefined)} />}
      {open && (
        <Card role="region" aria-label={`Image set ${open.number}`} className="mb-5 gap-3 px-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Image set {open.number}</h2>
            <Button variant="ghost" size="icon-sm" aria-label="Close" title="Close" onClick={() => setOpen(undefined)}>
              <XIcon aria-hidden="true" />
            </Button>
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-1.5 text-xs">
            {Object.entries(open.files).map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="break-all">{v}</dd></div>)}
            {Object.entries(open.counts).map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="tabular-nums">{formatNumber(v)}</dd></div>)}
          </dl>
          {open.thumbs.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2.5">
              {open.thumbs.map((t) => {
                const full = data.saved.find((s) => s.thumb === t)?.file ?? t;
                const alt = `Saved image ${full.split('/').pop()}`;
                const img = <img src={t} alt={alt} className="block w-full rounded-md bg-black" />;
                // Cirro's Web Viewer blocks new tabs, so there the full image opens in the page.
                return inCirro
                  ? <button key={t} type="button" className="cursor-zoom-in rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 outline-none" onClick={() => setFull(full)}>{img}</button>
                  : <a key={t} href={full} target="_blank" rel="noreferrer">{img}</a>;
              })}
            </div>
          ) : <p className="text-sm text-muted-foreground">The pipeline saved no images for this set. Add a SaveImages module (for example after OverlayOutlines) to see overlays here.</p>}
        </Card>
      )}
      <div className="overflow-hidden rounded-lg border bg-card">
        <Table className="tabular-nums">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {header('#', '#', true)}
              {metaKeys.map((k) => header(`meta:${k}`, k))}
              {firstChannel && header('file', firstChannel)}
              {countKeys.map((k) => header(`count:${k}`, k, true))}
              <TableHead className="px-3"><span className="sr-only">Preview</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((img) => (
              <TableRow key={img.number} data-state={open?.number === img.number ? 'selected' : undefined}
                aria-current={open?.number === img.number ? 'true' : undefined}>
                <TableCell className="px-3 text-right">{img.number}</TableCell>
                {metaKeys.map((k) => <TableCell key={k} className="px-3">{img.metadata[k] ?? ''}</TableCell>)}
                {firstChannel && <TableCell className="px-3 font-mono text-xs text-muted-foreground">{img.files[firstChannel]}</TableCell>}
                {countKeys.map((k) => <TableCell key={k} className="px-3 text-right">{formatNumber(img.counts[k])}</TableCell>)}
                <TableCell className="px-3">
                  <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setOpen(img)}>
                    {img.thumbs.length ? 'View' : 'Details'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {pages > 1 && (
        <nav className="mt-3 flex items-center justify-end gap-3 text-sm" aria-label="Pages">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} of {pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</Button>
        </nav>
      )}
    </section>
  );
}

function MeasurementsView({ data }: { data: Results }) {
  const [tableName, setTableName] = useState(() => data.tables.find((t) => t.name !== 'Image')?.name ?? data.tables[0]?.name);
  const table: ResultTable | undefined = data.tables.find((t) => t.name === tableName);
  const [query, setQuery] = useState('');
  const [columnName, setColumnName] = useState<string>();
  useEffect(() => {
    const preferred = table?.columns.find((c) => c.name === 'AreaShape_Area') ?? table?.columns.find((c) => !c.name.startsWith('Location_')) ?? table?.columns[0];
    setColumnName(preferred?.name);
    setQuery('');
  }, [tableName]);
  if (!table) return <p className="text-muted-foreground">No measurement tables were written.</p>;
  const column = table.columns.find((c) => c.name === columnName);
  const matches = table.columns.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()));
  const unit = table.name === 'Image' ? 'image sets' : table.name.toLowerCase();

  return (
    <section>
      <div className="mb-3.5 flex flex-wrap gap-3">
        <label className="grid gap-1 text-xs text-muted-foreground">Objects
          <Select value={tableName} onValueChange={(v) => v && setTableName(v)}
            items={data.tables.map((t) => ({ value: t.name, label: `${t.name} (${t.rows.toLocaleString()})` }))}>
            <SelectTrigger className="min-w-44 text-foreground"><SelectValue /></SelectTrigger>
            <SelectContent>
              {data.tables.map((t) => <SelectItem key={t.name} value={t.name}>{t.name} ({t.rows.toLocaleString()})</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="grid flex-[1_1_260px] gap-1 text-xs text-muted-foreground">Measurement
          <Input type="search" className="text-foreground" placeholder={`Search ${table.columns.length} measurements`} value={query}
            onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      <div className="grid items-start gap-5 md:grid-cols-[minmax(220px,300px)_minmax(0,1fr)]">
        <ul aria-label="Measurements" className="max-h-56 overflow-auto rounded-lg border bg-card p-1 md:max-h-[520px]">
          {matches.map((c) => (
            <li key={c.name}>
              <button type="button" aria-pressed={c.name === columnName} onClick={() => setColumnName(c.name)}
                className="w-full rounded-md px-2 py-1.5 text-left text-xs break-words hover:bg-muted aria-pressed:bg-primary/15 aria-pressed:font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                {prettyColumn(c.name)}
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="p-2 text-xs text-muted-foreground">No measurement matches “{query}”.</li>}
        </ul>
        {column && (
          <Card className="min-w-0 gap-0 px-5.5">
            <h2 className="text-base font-semibold">{prettyColumn(column.name)}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">{table.name}, all image sets</p>
            <dl className="mt-4 mb-2.5 flex flex-wrap gap-x-7 gap-y-2">
              {[[unit, column.n.toLocaleString()], ['Mean', formatNumber(column.mean)], ['Min', formatNumber(column.min)], ['Max', formatNumber(column.max)]].map(([k, v]) => (
                <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
              ))}
            </dl>
            <Histogram column={column} unit={unit} />
            <p className="mt-2 text-xs text-muted-foreground">Every {unit.replace(/s$/, '')} in the run, in {column.bins.length} equal bins. The full values are in <FileLink inline href={table.file}>{table.file.split('/').pop()}</FileLink>.</p>
          </Card>
        )}
      </div>
    </section>
  );
}

function FileRow({ href, label, note }: { href: string; label: string; note: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <FileLink href={href}><DownloadIcon aria-hidden="true" />{label}</FileLink>
      <span className="text-xs text-muted-foreground">{note}</span>
    </li>
  );
}

function DownloadsView({ data }: { data: Results }) {
  return (
    <section>
      <FilesNote />
      <h2 className="mb-2 font-semibold">Merged tables</h2>
      <ul className="grid gap-2">
        {data.tables.map((t) => (
          <FileRow key={t.name} href={t.file} label={t.file.replace(/^tables\//, '')}
            note={`${t.rows.toLocaleString()} rows · ${t.columns.length} numeric columns`} />
        ))}
        {data.experiment && <FileRow href={data.experiment} label="Experiment.csv" note="pipeline settings and run info" />}
      </ul>
      <h2 className="mt-5 mb-2 font-semibold">Pipeline</h2>
      <ul className="grid gap-2">
        <FileRow href={`pipeline/${data.pipeline}`} label={data.pipeline} note="open in CellProfiler to reproduce" />
      </ul>
      <p className="mt-5 text-xs text-muted-foreground">
        Saved images are in <code className="font-mono">data/outputs/</code> and CellProfiler logs in <code className="font-mono">data/logs/</code> in this dataset.
      </p>
    </section>
  );
}

export function App() {
  const [data, setData] = useState<Results>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetch('data.json')
      .then((r) => { if (!r.ok) throw new Error('data.json could not be loaded.'); return r.json(); })
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <Page>
      <PageHeader
        eyebrow={<>CellProfiler{data?.run.CellProfiler ? ` ${data.run.CellProfiler}` : ''}{data?.pipeline ? ` · ${data.pipeline}` : ''}</>}
        title={data?.title ?? 'CellProfiler results'} />
      {!data && <Status error={error} />}
      {data && (
        <>
          <Stats items={[
            { label: 'Image sets', value: data.imageSets.toLocaleString() },
            ...data.tables.filter((t) => t.name !== 'Image').map((t) => ({ label: t.name, value: t.rows.toLocaleString() })),
          ]} />
          <Tabs defaultValue="images" className="mt-5 gap-4">
            <TabsList variant="line">
              <TabsTrigger value="images">Images</TabsTrigger>
              <TabsTrigger value="measurements">Measurements</TabsTrigger>
              <TabsTrigger value="downloads">Downloads</TabsTrigger>
            </TabsList>
            <TabsContent value="images"><ImagesView data={data} /></TabsContent>
            <TabsContent value="measurements"><MeasurementsView data={data} /></TabsContent>
            <TabsContent value="downloads"><DownloadsView data={data} /></TabsContent>
          </Tabs>
        </>
      )}
    </Page>
  );
}
