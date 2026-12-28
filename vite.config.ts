import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // `npm run dev` serves the page; API calls go to `npm run dev:server`
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
