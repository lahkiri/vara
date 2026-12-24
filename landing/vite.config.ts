import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths let the built page run from a domain root or a GitHub Pages subpath alike.
  base: './',
  plugins: [react()],
  server: { host: '0.0.0.0', port: 5173 },
});
