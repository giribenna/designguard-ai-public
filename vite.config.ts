import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

/**
 * Writes the service worker at build time with the exact list of built files,
 * so the whole app is cached on the first visit and then works with no internet.
 */
function offlineServiceWorker(): Plugin {
  return {
    name: 'offline-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', 'index.html', 'manifest.webmanifest', 'favicon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'coffee.js', ...Object.keys(bundle)];
      const version = `designguard-${Date.now().toString(36)}`;
      const source = readFileSync('sw-template.js', 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Relative paths, so the build works from any folder (for example a GitHub Pages project URL).
  base: './',
  plugins: [react(), tailwindcss(), offlineServiceWorker()],
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 2000 },
});
