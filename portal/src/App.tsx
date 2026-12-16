import { useEffect, useState, type MouseEvent } from 'react';
import type { DataService } from '@cirrobio/sdk';
import { Status as DatasetStatus, type Dataset } from '@cirrobio/api-client';
import { Button, buttonVariants } from '@salk-airc/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@salk-airc/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@salk-airc/ui/table';
import { APPS, type PortalApp } from './apps';
import { config } from './config';
import { Page, PageHeader, Status } from './viewer-ui';

type Row = Dataset & { projectName: string };
type Loaded = { rows: Row[]; unreadable: string[] };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cirroLink = (d: Row) => `${config.url}/project/${d.projectId}/dataset/${d.id}`;
// Cirro's Web Viewer page for the dataset; our pipelines write their viewer to data/index.html.
const viewerLink = (d: Row) => `${cirroLink(d)}/render?page=${encodeURIComponent('data/index.html')}`;

// Every completed dataset in every project the user belongs to. A project that refuses
// (a 403 for this user) is named instead of failing the whole page.
// Cirro rate-limits bursts (429, sometimes surfacing as a failed CORS preflight), so retry those.
async function retrying<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      const err = e as { name?: string; errorCode?: number };
      const limited = err.errorCode === 429 || err.name === 'FetchError';
      if (!limited || attempt === 4) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
}

// Tenant admins see every project, so read a few at a time rather than all at once.
async function settledInBatches<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>) {
  const results: PromiseSettledResult<R>[] = [];
  for (let i = 0; i < items.length; i += size) {
    results.push(...await Promise.allSettled(items.slice(i, i + size).map(fn)));
  }
  return results;
}

async function loadDatasets(data: DataService): Promise<Loaded> {
  const projects = await data.projects.getProjects();
  const results = await settledInBatches(projects, 6, async (p) => {
    const rows: Row[] = [];
    let nextToken: string | undefined;
    do {
      const page = await retrying(() => data.datasets.getDatasets({ projectId: p.id, limit: 1000, nextToken }));
      rows.push(...page.data.map((d) => ({ ...d, projectName: p.name })));
      nextToken = page.nextToken || undefined;
    } while (nextToken);
    return rows;
  });
  const rows = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const unreadable = projects.filter((_, i) => results[i].status === 'rejected').map((p) => p.name);
  return {
    rows: rows
      .filter((d) => d.status === DatasetStatus.Completed)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    unreadable,
  };
}

const datasetsFor = (app: PortalApp, rows: Row[]) => rows.filter((d) => app.processIds.includes(d.processId));

type AppProps = { dataService: DataService; username: string; onSignOut: () => void };

export function App({ dataService, username, onSignOut }: AppProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    loadDatasets(dataService).then(setLoaded).catch((e) => setError(errorText(e)));
  }, [dataService]);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // In-page navigation, so moving between pages doesn't repeat the sign-in and loading.
  const go = (to: string) => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    window.history.pushState(null, '', to);
    setPath(to);
    window.scrollTo(0, 0);
  };

  const app = APPS.find((a) => path === `/${a.slug}`);

  return (
    <Page>
      <PageHeader eyebrow="Salk Institute" title={app ? app.name : 'Cirro apps'}>
        <span className="hidden text-sm text-muted-foreground sm:inline">{username}</span>
        <Button variant="outline" onClick={onSignOut}>Sign out</Button>
      </PageHeader>

      {loaded && loaded.unreadable.length > 0 && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Couldn't read these projects, so their datasets aren't counted: {loaded.unreadable.join(', ')}.
        </p>
      )}

      {app
        ? <AppPage app={app} loaded={loaded} error={error} go={go} />
        : <Home loaded={loaded} error={error} go={go} />}
    </Page>
  );
}

type Go = (to: string) => (e: MouseEvent) => void;

function Home({ loaded, error, go }: { loaded: Loaded | null; error: string; go: Go }) {
  return (
    <>
      <p className="mt-6 max-w-[62ch] text-muted-foreground">
        Apps for looking at your lab's data in Cirro. Each one lists the datasets you can open with it, from every
        Cirro project you belong to.
      </p>
      {error && <Status error={`Couldn't load your datasets: ${error}`} />}
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {APPS.map((app) => {
          const count = loaded ? datasetsFor(app, loaded.rows).length : null;
          return (
            <Card key={app.slug}>
              <CardHeader>
                <CardTitle>{app.name}</CardTitle>
                <CardDescription>{app.summary}</CardDescription>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {app.pending ?? (count === null ? (error ? '' : 'Counting your datasets…') : `${count} ${count === 1 ? 'dataset' : 'datasets'}`)}
              </CardContent>
              <CardFooter>
                <a href={`/${app.slug}`} onClick={go(`/${app.slug}`)} className={buttonVariants({ variant: 'outline' })}>
                  Open
                </a>
              </CardFooter>
            </Card>
          );
        })}
        <Card>
          <CardHeader>
            <CardTitle>Cirro</CardTitle>
            <CardDescription>Upload data, run pipelines and manage your projects.</CardDescription>
          </CardHeader>
          <CardFooter className="mt-auto">
            <a href={config.url} className={buttonVariants({ variant: 'outline' })}>Open Cirro</a>
          </CardFooter>
        </Card>
      </div>
    </>
  );
}

function AppPage({ app, loaded, error, go }: { app: PortalApp; loaded: Loaded | null; error: string; go: Go }) {
  const rows = loaded ? datasetsFor(app, loaded.rows) : [];
  return (
    <>
      <p className="mt-4">
        <a href="/" onClick={go('/')} className={buttonVariants({ variant: 'link' })}>All apps</a>
      </p>
      <p className="mt-2 max-w-[62ch] text-muted-foreground">{app.summary}</p>
      {app.pending ? (
        <p className="mt-6">{app.pending}</p>
      ) : error ? (
        <Status error={`Couldn't load your datasets: ${error}`} />
      ) : !loaded ? (
        <Status loading="Loading your datasets…" />
      ) : rows.length === 0 ? (
        <p className="mt-6">
          You don't have any {app.name} results yet. Run it on your data in{' '}
          <a href={config.url} className="text-primary underline-offset-4 hover:underline">Cirro</a>.
        </p>
      ) : (
        <>
          <p className="mt-6 text-sm text-muted-foreground">
            Open shows the dataset in Cirro's web viewer. The dataset's name goes to its page in Cirro.
          </p>
          <Table className="mt-3">
            <TableHeader>
              <TableRow>
                <TableHead>Dataset</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Created</TableHead>
                <TableHead><span className="sr-only">Open</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="whitespace-normal">
                    <a href={cirroLink(d)} className="text-primary underline-offset-4 hover:underline">{d.name}</a>
                  </TableCell>
                  <TableCell>{d.projectName}</TableCell>
                  <TableCell className="tabular-nums">{new Date(d.createdAt).toLocaleDateString()}</TableCell>
                  <TableCell className="text-right">
                    <a href={viewerLink(d)} className={buttonVariants({ variant: 'outline', size: 'sm' })}>Open</a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </>
  );
}
