import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// base './' so the built files work from any folder (a Cirro dataset's web viewer path).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  // @salk-airc/ui ships .tsx: prebundle it with the rest so there is one React.
  optimizeDeps: { extensions: ['.tsx'] },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
