import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The portal owns the root of apps.salk.dev, so its Cirro callback URL is the bare origin
// (https://apps.salk.dev, http://localhost:5173). Apps added later get their own path.
export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  // @salk-airc/ui ships .tsx: prebundle it with the rest so there is one React.
  optimizeDeps: { extensions: ['.tsx'] },
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
