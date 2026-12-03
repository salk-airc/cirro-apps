// Files and images inside Cirro's Web Viewer. The same file is copied into every viewer in
// cirro-apps (pipelines/*/viewer/src/cirro.tsx); change them together.
//
// Cirro opens a dataset's index.html in an iframe on viewers.cirro.bio sandboxed with
// "allow-scripts allow-same-origin" (no allow-downloads, no allow-popups), so a download link or
// a link to a new tab does nothing there. Inside Cirro, files are named by their path in the
// dataset so people can find them in the dataset's Files list, and images open in the page.
import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@salk-airc/ui/dialog';
import { cn } from 'cn';

// `?in-cirro` on a local URL shows the Cirro behavior for testing.
export const inCirro = /(^|\.)cirro\.bio$/.test(location.hostname)
  || new URLSearchParams(location.search).has('in-cirro');

/** A file's path in the dataset. The viewer is data/index.html, so relative URLs sit under data/. */
export function datasetPath(href: string): string {
  return `data/${href.replace(/^\.?\//, '')}`;
}

const pathClass = 'font-mono text-xs font-normal text-muted-foreground select-all break-all';

/**
 * A download link outside Cirro; inside Cirro, the label and the file's path in the dataset.
 * `inline` (a file named in a sentence) shows only the path inside Cirro.
 */
export function FileLink({ href, className, inline, children }: {
  href: string; className?: string; inline?: boolean; children: ReactNode;
}) {
  if (!inCirro) {
    return (
      <a href={href} download
        className={cn('icon-text inline-flex gap-1.5 font-medium text-primary underline-offset-4 hover:underline', className)}>
        {children}
      </a>
    );
  }
  const path = datasetPath(href);
  const title = `Download it from Files on the dataset page: ${path}`;
  if (inline) return <code className={pathClass} title={title}>{path}</code>;
  return (
    <span title={title} className={cn('icon-text inline-flex gap-x-2 gap-y-0.5 font-medium [&_svg]:text-muted-foreground', className)}>
      {children}
      <code className={pathClass}>{path}</code>
    </span>
  );
}

/** One line above a list of FileLinks, saying where to download them in Cirro. */
export function FilesNote() {
  if (!inCirro) return null;
  return (
    <p className="mb-3 text-sm text-muted-foreground">
      To download a file, find it under <strong className="font-medium text-foreground">Files</strong> on this
      dataset&rsquo;s page (search for its name).
    </p>
  );
}

/** Saves an image: a download outside Cirro, or opens it in the page to right-click and save. */
export function saveImage(src: string, filename: string, show: (image: { src: string; name: string }) => void) {
  if (inCirro) { show({ src, name: filename }); return; }
  const link = document.createElement('a');
  link.href = src;
  link.download = filename;
  link.click();
}

/** An image over the page (salk-ui Dialog), closed with Escape, the close button or a click outside. */
export function ImageDialog({ src, name, hint, onClose }: { src: string; name: string; hint?: ReactNode; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-[min(92vw,1200px)] sm:max-w-[min(92vw,1200px)]">
        <DialogHeader>
          <DialogTitle className="break-all pr-8">{name}</DialogTitle>
          <DialogDescription>
            {hint ?? <>Right-click the image and choose <strong className="font-medium">Save Image As</strong>.</>}
          </DialogDescription>
        </DialogHeader>
        <img src={src} alt={name} className="mx-auto block max-h-[75vh] max-w-full rounded-md" />
      </DialogContent>
    </Dialog>
  );
}
