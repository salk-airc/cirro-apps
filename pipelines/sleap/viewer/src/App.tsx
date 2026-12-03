import { useEffect, useState } from 'react';
import { DownloadIcon, EyeIcon, EyeOffIcon } from 'lucide-react';
import { Button } from '@salk-airc/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@salk-airc/ui/toggle-group';
import { FileLink, FilesNote } from './cirro';
import { Player } from './Player';
import { trackColor } from './colors';
import type { Index, Poses, VideoMeta } from './types';
import { Page, PageHeader, Stats, Status } from './viewer-ui';

async function loadPoses(dir: string): Promise<Poses> {
  const meta: VideoMeta = await fetch(`${dir}/meta.json`).then((r) => {
    if (!r.ok) throw new Error(`${dir}/meta.json could not be loaded.`);
    return r.json();
  });
  const buffer = await fetch(`${dir}/poses.f32`).then((r) => {
    if (!r.ok) throw new Error(`${dir}/poses.f32 could not be loaded.`);
    return r.arrayBuffer();
  });
  return { meta, data: new Float32Array(buffer) };
}

export function App() {
  const [index, setIndex] = useState<Index>();
  const [selected, setSelected] = useState(0);
  const [poses, setPoses] = useState<Poses>();
  const [error, setError] = useState<string>();
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [showLabels, setShowLabels] = useState(true);
  const [showNodes, setShowNodes] = useState(false);
  const [minScore, setMinScore] = useState(0);

  useEffect(() => {
    fetch('index.json')
      .then((r) => { if (!r.ok) throw new Error('index.json could not be loaded.'); return r.json(); })
      .then(setIndex)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const video = index?.videos[selected];
  useEffect(() => {
    if (!video) return;
    setPoses(undefined);
    setHidden(new Set());
    loadPoses(video.dir).then(setPoses).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [video?.dir]);

  const toggleTrack = (slot: number) => {
    const next = new Set(hidden);
    if (next.has(slot)) next.delete(slot); else next.add(slot);
    setHidden(next);
  };

  const meta = poses?.meta;
  const heading = 'mb-2.5 text-sm font-semibold';
  return (
    <Page wide>
      <PageHeader
        eyebrow={<>SLEAP{index?.run['sleap-nn'] ? ` · sleap-nn ${index.run['sleap-nn']}` : ''}{index?.models.length ? ` · ${index.models.join(' + ')}` : ''}</>}
        title={index?.title ?? 'SLEAP pose tracking'} />
      {(error || !index) && <Status error={error} loading="Loading…" />}
      {index && (
        <>
          {index.videos.length > 1 && (
            <nav aria-label="Videos" className="mt-5">
              <ToggleGroup variant="outline" size="sm" className="flex-wrap" value={[String(selected)]}
                onValueChange={(value) => { if (value[0] !== undefined) setSelected(Number(value[0])); }}>
                {index.videos.map((v, i) => (
                  <ToggleGroupItem key={v.dir} value={String(i)} className="aria-pressed:border-primary aria-pressed:bg-primary/15 aria-pressed:font-semibold">
                    {v.name}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </nav>
          )}
          {meta && (
            <Stats className="mb-5" items={[
              { label: 'Frames', value: meta.frames.toLocaleString() },
              { label: 'With poses', value: `${Math.round((meta.framesWithPoses / Math.max(1, meta.frames)) * 100)}%` },
              { label: meta.tracked ? 'Tracks' : 'Instances (max)', value: meta.slots },
              { label: 'Body parts', value: meta.nodes.length },
              { label: 'Mean score', value: meta.meanScore === null ? '—' : meta.meanScore.toFixed(2) },
            ]} />
          )}
          {!poses && !error && <Status loading="Loading poses…" />}
          {poses && meta && video && (
            <div className="grid items-start gap-5 min-[860px]:grid-cols-[minmax(0,1fr)_280px]">
              <Player poses={poses} src={`${video.dir}/preview.mp4`} hidden={hidden}
                showLabels={showLabels} showNodes={showNodes} minScore={minScore} />
              <aside className="grid gap-5.5">
                <section>
                  <h2 className={heading}>{meta.tracked ? 'Tracks' : 'Instances'}</h2>
                  <ul className="grid max-h-80 gap-0.5 overflow-auto">
                    {meta.tracks.map((t, s) => (
                      <li key={s}>
                        <button type="button" aria-pressed={!hidden.has(s)} onClick={() => toggleTrack(s)}
                          title={hidden.has(s) ? `Show ${t.name}` : `Hide ${t.name}`}
                          className="group grid w-full grid-cols-[12px_minmax(0,1fr)_auto_16px] items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-[pressed=false]:text-muted-foreground">
                          <i className="size-3 rounded-[3px] group-aria-[pressed=false]:opacity-30" style={{ background: trackColor(s) }} />
                          <span className="truncate">{t.name}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">{Math.round((t.frames / Math.max(1, meta.frames)) * 100)}%</span>
                          {hidden.has(s)
                            ? <EyeOffIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                            : <EyeIcon aria-hidden="true" className="size-4 text-muted-foreground" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {meta.slots > 8 && <p className="mt-1.5 text-xs text-muted-foreground">Tracks after the eighth are drawn in gray; their labels still name them.</p>}
                  <div className="mt-1.5 flex gap-3.5">
                    <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setHidden(new Set())}>Show all</Button>
                    <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setHidden(new Set(meta.tracks.map((_, i) => i)))}>Hide all</Button>
                  </div>
                </section>
                <section className="grid gap-2 text-sm">
                  <h2 className="mb-0.5 text-sm font-semibold">Display</h2>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-primary" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> Track labels
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-primary" checked={showNodes} onChange={(e) => setShowNodes(e.target.checked)} /> Body part names
                  </label>
                  <label className="mt-1 grid gap-1 text-xs text-muted-foreground">
                    <span>Hide points scored below <strong className="font-semibold text-foreground tabular-nums">{minScore.toFixed(2)}</strong></span>
                    <input type="range" className="accent-primary" min={0} max={1} step={0.05} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} />
                  </label>
                </section>
                <section>
                  <h2 className={heading}>Downloads</h2>
                  <FilesNote />
                  <ul className="grid gap-2 text-sm">
                    {[
                      [meta.files.slp, 'Predictions (.slp)', 'open in SLEAP to proofread'],
                      [meta.files.h5, 'Analysis HDF5', 'tracks × parts × xy × frames'],
                      [meta.files.csv, 'CSV', 'one row per frame and animal'],
                    ].map(([file, label, note]) => (
                      <li key={label} className="grid">
                        <FileLink href={`${video.dir}/${file}`}><DownloadIcon aria-hidden="true" />{label}</FileLink>
                        <span className="text-xs text-muted-foreground">{note}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </aside>
            </div>
          )}
        </>
      )}
    </Page>
  );
}
