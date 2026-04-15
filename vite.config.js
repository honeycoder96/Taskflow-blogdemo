import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Worker files (src/workers/*.worker.js) are identical to the vanilla build —
  // React only changes the integration layer, not the threading model.
});
