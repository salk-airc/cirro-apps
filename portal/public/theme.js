// salk-ui's theme (the salk-theme cookie every AIRC site shares), applied before the first paint.
// A file rather than an inline script so the Content Security Policy can stay script-src 'self'.
(() => {
  let saved = null;
  try { saved = document.cookie.match(/(?:^|; )salk-theme=(light|dark|system)/)?.[1] ?? null; } catch { /* cookies blocked */ }
  const dark = saved === 'dark'
    || (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.add(dark ? 'dark' : 'light');
})();
