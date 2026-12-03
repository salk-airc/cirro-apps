// Files and images inside Cirro's Web Viewer. The same file is copied into every viewer in
// cirro-apps (pipelines/*/viewer/src/cirro.tsx); change them together.
//
// Cirro opens a dataset's index.html in an iframe on viewers.cirro.bio sandboxed with
// "allow-scripts allow-same-origin" (no allow-downloads, no allow-popups), so a download link or
// a link to a new tab does nothing there. Inside Cirro, files are named by their path in the
// dataset so people can find them in the dataset's Files list, and images open in the page.
import { useEffect, useRef, type ReactNode } from 'react';

// `?in-cirro` on a local URL shows the Cirro behavior for testing.
export const inCirro = /(^|\.)cirro\.bio$/.test(location.hostname)
  || new URLSearchParams(location.search).has('in-cirro');

/** A file's path in the dataset. The viewer is data/index.html, so relative URLs sit under data/. */
export function datasetPath(href: string): string {
  return `data/${href.replace(/^\.?\//, '')}`;
}

/**
 * A download link outside Cirro; inside Cirro, the label and the file's path in the dataset.
 * `inline` (a file named in a sentence) shows only the path inside Cirro.
 */
export function FileLink({ href, className, inline, children }: {
  href: string; className?: string; inline?: boolean; children: ReactNode;
}) {
  if (!inCirro) return <a className={className} href={href} download>{children}</a>;
  const path = datasetPath(href);
  const title = `Download it from Files on the dataset page: ${path}`;
  if (inline) return <code className="file-path" title={title}>{path}</code>;
  return (
    <span className={['file-ref', className].filter(Boolean).join(' ')} title={title}>
      {children}
      <code className="file-path">{path}</code>
    </span>
  );
}

/** One line above a list of FileLinks, saying where to download them in Cirro. */
export function FilesNote() {
  if (!inCirro) return null;
  return (
    <p className="files-note">
      To download a file, find it under <strong>Files</strong> on this dataset&rsquo;s page (search for its name).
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

/** An image shown over the page, closed with Escape, the close button or a click outside it. */
export function ImageDialog({ src, name, hint, onClose }: { src: string; name: string; hint?: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="image-dialog" aria-label={name} onClose={onClose}
      onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <div className="image-dialog-head">
        <span>{hint ?? <>Right-click the image and choose <strong>Save Image As</strong>.</>}</span>
        <button type="button" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <img src={src} alt={name} />
    </dialog>
  );
}
