import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Cross-origin isolation lets the in-browser speech models use multiple
// threads (several times faster). "credentialless" still allows loading the
// model files and fonts from other origins.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: 'es' },
  // The speech libraries are only imported inside workers. Pre-bundle them at
  // startup so Vite does not discover them mid-session and reload the page.
  optimizeDeps: { include: ['kokoro-js', '@huggingface/transformers', 'phonemizer'] },
  server: { headers: isolation },
  preview: { headers: isolation },
});
