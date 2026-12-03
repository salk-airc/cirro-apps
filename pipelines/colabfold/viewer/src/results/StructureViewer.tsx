import { useEffect, useMemo, useRef, useState } from 'react';
import { ImageDownIcon, MoonIcon, SunIcon } from 'lucide-react';
import type { AtomSpec, GLViewer } from '3dmol';
import { Button } from '@salk-airc/ui/button';
import { getStructure } from '../api';
import { ImageDialog, saveImage as savePng } from '../cirro';
import { Legend } from './Legend';
import { StructureControls, viewActionForKey, type ViewAction } from './StructureControls';
import { paeResidueMarkers, type PaePoint } from './paeSelection';

// AlphaFold DB pLDDT palette (the same colors are --plddt-* in styles.css).
const PLDDT = { veryHigh: '#0053d6', high: '#65cbf3', low: '#ffdb13', veryLow: '#ff7d45' };

function confidenceColor(value: number): string {
  if (value >= 90) return PLDDT.veryHigh;
  if (value >= 70) return PLDDT.high;
  if (value >= 50) return PLDDT.low;
  return PLDDT.veryLow;
}

function backgroundColor(element: HTMLElement): string {
  // Let the browser convert CSS colors to the hex format accepted by 3Dmol.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser could not prepare the structure background.');
  context.fillStyle = getComputedStyle(element).backgroundColor;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
  return `#${((red! << 16) | (green! << 8) | blue!).toString(16).padStart(6, '0')}`;
}

// The pLDDT colors (AlphaFold DB palette) are made for a white background; dark blue ribbons
// fade into a dark one. Let people pick, and remember the choice.
type Backdrop = 'white' | 'dark';
const BACKDROP_KEY = 'fold-structure-backdrop';

function savedBackdrop(): Backdrop {
  try {
    return localStorage.getItem(BACKDROP_KEY) === 'dark' ? 'dark' : 'white';
  } catch {
    return 'white';
  }
}

export function StructureViewer({ jobId, rank, residueCount, selection }: {
  jobId: string; rank: number; residueCount: number; selection?: PaePoint;
}) {
  const container = useRef<HTMLDivElement>(null);
  const viewer = useRef<GLViewer | undefined>(undefined);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [residues, setResidues] = useState<AtomSpec[]>([]);
  const [backdrop, setBackdrop] = useState<Backdrop>(savedBackdrop);
  const [shown, setShown] = useState<{ src: string; name: string }>();
  const markers = useMemo(() => paeResidueMarkers(residues, selection, residueCount), [residues, selection, residueCount]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const updateBackground = () => {
      viewer.current
        ?.setBackgroundColor(backgroundColor(element), 1)
        .render();
    };
    const observer = new MutationObserver(updateBackground);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'], // salk-ui's .dark / .light on <html>
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    try { localStorage.setItem(BACKDROP_KEY, backdrop); } catch { /* storage blocked */ }
    const element = container.current;
    if (element) viewer.current?.setBackgroundColor(backgroundColor(element), 1).render();
  }, [backdrop]);

  useEffect(() => {
    const controller = new AbortController();
    const element = container.current;
    if (!element) return () => controller.abort();
    setLoading(true);
    setError(undefined);
    setResidues([]);
    void Promise.all([import('3dmol'), getStructure(jobId, rank, controller.signal)])
      .then(([mol, pdb]) => {
        if (controller.signal.aborted) return;
        element.replaceChildren();
        const nextViewer = mol.createViewer(element, {
          backgroundColor: backgroundColor(element),
          antialias: true,
        });
        nextViewer.addModel(pdb, 'pdb');
        nextViewer.setStyle({}, {
          cartoon: {
            colorfunc: (atom: { b?: number }) => confidenceColor(atom.b ?? 0),
          },
        });
        nextViewer.zoomTo();
        nextViewer.render();
        viewer.current = nextViewer;
        setResidues(nextViewer.selectedAtoms({ atom: 'CA' }));
        setLoading(false);
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(requestError instanceof Error ? requestError.message : 'The structure could not be displayed.');
          setLoading(false);
        }
      });
    return () => {
      controller.abort();
      viewer.current?.clear();
      viewer.current = undefined;
      element.replaceChildren();
    };
  }, [jobId, rank]);

  useEffect(() => {
    const active = viewer.current;
    if (!active || loading) return;
    const shapes = markers.map((marker) => active.addSphere({
      center: marker.position, radius: 1.1, color: marker.color,
    }));
    const labels = markers.map((marker) => active.addLabel(marker.label.split(' ')[0]!, {
      position: marker.position, font: getComputedStyle(container.current!).fontFamily,
      fontSize: 13, fontColor: '#f5f9f7', backgroundColor: '#1e2428',
      borderColor: marker.color, borderThickness: 1.5, inFront: true,
      alignment: marker.role === 'Aligned' ? 'bottomRight' : 'topLeft',
    }));
    active.render();
    return () => {
      for (const shape of shapes) active.removeShape(shape);
      for (const label of labels) active.removeLabel(label);
      active.render();
    };
  }, [loading, markers]);

  const saveImage = () => {
    const activeViewer = viewer.current;
    const element = container.current;
    if (!activeViewer || !element) return;
    const width = Math.max(1, Math.round(element.getBoundingClientRect().width));
    const height = Math.max(1, Math.round(element.getBoundingClientRect().height));
    activeViewer.setWidth(2400).setHeight(1800).render();
    const uri = activeViewer.pngURI();
    activeViewer.setWidth(width).setHeight(height).render();
    if (!uri) return;
    savePng(uri, `${jobId}-rank-${rank}.png`, setShown);
  };

  const changeView = (action: ViewAction) => {
    const active = viewer.current;
    if (!active || loading || error) return;
    switch (action) {
      case 'left': active.rotate(-15, 'y'); break;
      case 'right': active.rotate(15, 'y'); break;
      case 'up': active.rotate(-15, 'x'); break;
      case 'down': active.rotate(15, 'x'); break;
      case 'in': active.zoom(1.2); break;
      case 'out': active.zoom(1 / 1.2); break;
      case 'reset': active.setView([0, 0, 0, 0, 0, 0, 0, 1]); active.zoomTo(); break;
    }
    active.render();
  };

  const spinView = (degreesY: number, degreesX: number) => {
    const active = viewer.current;
    if (!active || loading || error) return;
    if (degreesY) active.rotate(degreesY, 'y');
    if (degreesX) active.rotate(degreesX, 'x');
    active.render();
  };

  const busy = loading || Boolean(error);
  return (
    <section className="min-w-0" aria-labelledby="structure-heading">
      {shown && <ImageDialog {...shown} onClose={() => setShown(undefined)} />}
      <div className="mb-3 flex min-h-14 items-start justify-between gap-4">
        <div>
          <h2 id="structure-heading" className="text-base font-semibold">Structure</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Blue is higher pLDDT; orange is lower.</p>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon-sm"
            onClick={() => setBackdrop(backdrop === 'white' ? 'dark' : 'white')}
            aria-label={`Background: ${backdrop === 'white' ? 'white' : 'dark'}. Switch to ${backdrop === 'white' ? 'dark' : 'white'}.`}
            title={backdrop === 'white' ? 'White background. Click for dark.' : 'Dark background. Click for white.'}>
            {backdrop === 'white' ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={busy} onClick={saveImage}
            aria-label="Save structure as PNG" title="Save PNG">
            <ImageDownIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="structure-stage" data-backdrop={backdrop}>
        <div
          ref={container}
          data-backdrop={backdrop}
          className="structure-canvas rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          role="group"
          tabIndex={busy ? -1 : 0}
          aria-label={`Rank ${rank} protein structure colored by pLDDT`}
          aria-describedby="structure-keyboard-help"
          onKeyDown={(event) => {
            const action = viewActionForKey(event.key);
            if (action) { event.preventDefault(); changeView(action); }
          }}
        />
        <StructureControls disabled={busy} onAction={changeView} onSpin={spinView} />
      </div>
      <p id="structure-keyboard-help" className="mt-2 text-xs text-muted-foreground">Drag the structure or the joystick to rotate; tap the joystick to reset. Arrow keys rotate, + and − zoom, Home resets.</p>
      <Legend label="pLDDT color key" items={[
        { key: 'very-high', color: 'var(--plddt-very-high)', label: '90–100' },
        { key: 'high', color: 'var(--plddt-high)', label: '70–89' },
        { key: 'low', color: 'var(--plddt-low)', label: '50–69' },
        { key: 'very-low', color: 'var(--plddt-very-low)', label: 'Below 50' },
      ]} />
      {selection && markers.length > 0 && (
        <div className="mt-3 text-xs text-muted-foreground" aria-live="polite">
          <Legend className="mt-0" items={markers.map((marker) => ({
            key: marker.role, color: marker.color, label: `${marker.role} ${marker.label}`,
          }))} />
          <p className="mt-1.5">{markers.length === 1
            ? `Both axes select the same residue. The diagonal does not assess placement between different residues.`
            : `Expected error at ${markers[1]!.label} when aligned on ${markers[0]!.label}: ${selection.value.toFixed(1)} Å.`}</p>
          <p className="mt-1.5">Markers locate the selected residues; ribbon colors still show pLDDT.</p>
        </div>
      )}
      {selection && !loading && !error && markers.length === 0 && (
        <p className="mt-3 text-sm text-destructive" role="alert">The selected PAE residues could not be matched to this structure.</p>
      )}
      {loading && <p className="mt-3 text-sm text-muted-foreground" role="status">Loading structure…</p>}
      {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
    </section>
  );
}
