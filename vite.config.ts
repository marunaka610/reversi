import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // CloudFront のルートに置くので base は '/'
  base: '/',
  worker: { format: 'es' },
});
