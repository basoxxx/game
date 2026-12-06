import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));

// Fills the tokens of public/sw.js after the bundle is written (see the header of that file): a build id derived
// from the emitted file names (they carry content hashes), the app shell to precache and the hashed files list.
function swPlugin() {
  let outDir = 'dist'; const emitted = [];
  return {
    name: 'baso-sw',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    generateBundle(_, bundle) { for (const k of Object.keys(bundle)) emitted.push(k); },
    closeBundle() {
      const sw = join(outDir, 'sw.js'); if (!existsSync(sw)) return;
      const html = readFileSync(join(outDir, 'index.html'), 'utf8');
      const links = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map((m) => m[1]);
      const shell = ['./', 'index.html', ...links];
      const fonts = emitted.filter((f) => /\.woff2$/.test(f) && /latin-(?!ext)/.test(f));
      const covers = existsSync(join(outDir, 'covers')) ? readdirSync(join(outDir, 'covers')).filter((f) => /-480\.webp$/.test(f)).map((f) => 'covers/' + f) : [];
      const hashed = emitted.filter((f) => f !== 'index.html');
      const id = createHash('sha1').update(html).update(hashed.filter((f) => /\.(js|css)$/.test(f)).sort().join()).digest('hex').slice(0, 10);
      const out = readFileSync(sw, 'utf8').replace('__BUILD_ID__', id)
        .replace('/*__SHELL__*/[]', JSON.stringify([...new Set(shell)]))
        .replace('/*__WARM__*/[]', JSON.stringify([...fonts, ...covers, 'icon-192.png', 'icon-512.png']))
        .replace('/*__HASHED__*/[]', JSON.stringify(hashed));
      writeFileSync(sw, out);
    },
  };
}

export default defineConfig({
  plugins: [swPlugin()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    outDir: 'dist', assetsInlineLimit: 0, chunkSizeWarningLimit: 2400,
    // rapier3d-compat embeds its wasm as base64 (~2.3 MB): keep it in its own long-cacheable chunk, loaded only by Derby.
    rollupOptions: { output: { manualChunks(id) { if (id.includes('@dimforge/rapier3d-compat')) return 'rapier'; } } },
  },
  server: { port: 5173, host: '127.0.0.1' },
});
