'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');
const legacyPublic = path.join(root, 'public');
const frontendDist = path.join(root, 'dist');
const runtimeIndex = path.join(root, 'server', 'index.cjs');

const sourceOverlay = {
  name: 'unique-pos-local-runtime-overlays',
  setup(buildContext) {
    buildContext.onResolve({ filter: /^\.\/backup$/ }, (args) => {
      if (!args.importer.includes(path.sep + 'src' + path.sep + 'lib' + path.sep)) return undefined;
      const local = path.resolve(args.resolveDir, 'backup.local.ts');
      return fs.existsSync(local) ? { path: local } : undefined;
    });
    buildContext.onResolve({ filter: /objectStorage$/ }, (args) => {
      if (!args.importer.includes(path.sep + 'src' + path.sep)) return undefined;
      const local = path.resolve(args.resolveDir, 'objectStorage.local.ts');
      return fs.existsSync(local) ? { path: local } : undefined;
    });
  },
};

async function main() {
  // Build the exact backend entrypoint loaded by app.js / npm start / Docker.
  // The output is generated in CI from TypeScript; it is never hand-patched
  // here and is not a source-controlled artifact.
  await build({
    entryPoints: [path.join(root, 'src', 'index.ts')],
    outfile: runtimeIndex,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    packages: 'external',
    sourcemap: false,
    logLevel: 'info',
    banner: { js: '/* UNIQUEPOS_TYPESCRIPT_BUILD_SOURCE: src/index.ts */' },
    plugins: [sourceOverlay],
  });
  console.log('[build] production backend generated from src/index.ts');

  // Vite owns dist/index.html. Copy legacy static assets without restoring the
  // obsolete public/index.html as the SPA entrypoint.
  if (fs.existsSync(legacyPublic)) {
    fs.cpSync(legacyPublic, frontendDist, {
      recursive: true,
      force: true,
      filter: (src) => path.basename(src) !== 'index.html',
    });
  }

  const required = [
    'app.js', 'scripts/assert-production-bundle.cjs', 'dist/index.html', 'public/app.js',
    'public/live-data-sanity.js', 'public/data-authority-guard.js',
    'server/quotations-v2.cjs', 'server/quotations-v2-ui.cjs',
    'server/pdf/bundle-loader.cjs', 'server/pdf/index.cjs',
    'server/pdf/a4-renderer.cjs', 'server/pdf/professional-a4-renderer.cjs',
    'server/pdf/receipt.cjs', 'server/pdf/document-adapter.cjs',
    'assets/fonts/DejaVuSans.ttf', 'assets/fonts/DejaVuSans-Bold.ttf',
    'main.tsx', 'App.tsx', 'Router.tsx', 'vite.config.mjs',
    'frontend/api-client.ts', 'server/index.cjs',
  ];
  for (const file of required) {
    const full = path.join(root, file);
    if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
      throw new Error('[build] missing required ' + file);
    }
  }

  for (const stale of [
    'public/bulk-import-v2.js', 'public/bulk-import-v2-launcher.js',
    'server/bulk-import-v2.cjs', 'server/bulk-import-v2-router.cjs',
  ]) {
    if (fs.existsSync(path.join(root, stale))) {
      throw new Error('[build] legacy component remains: ' + stale);
    }
  }

  const runtimeSource = fs.readFileSync(runtimeIndex, 'utf8');
  const requiredRuntimeRoutes = [
    ['/inventory/set', 'exact stock quantity route'],
    ['/inventory/receive', 'add-stock route'],
    ['/products', 'product create and product-code route'],
    ['/products/generate-barcodes', 'product-code/barcode route'],
    ['inventory_product_identifier_seq', 'server-side product-code sequence'],
  ];
  for (const item of requiredRuntimeRoutes) {
    if (!runtimeSource.includes(item[0])) {
      throw new Error('[build] generated backend is missing ' + item[1] + ': ' + item[0]);
    }
    console.log('[build] bundle contains ' + item[1] + ': ' + item[0]);
  }
  if (!runtimeSource.includes('UNIQUEPOS_TYPESCRIPT_BUILD_SOURCE')) {
    throw new Error('[build] generated backend source marker is missing');
  }

  for (const file of [
    'app.js', 'scripts/assert-production-bundle.cjs', 'server/index.cjs', 'server/quotations-v2.cjs',
    'server/quotations-v2-ui.cjs', 'server/pdf/bundle-loader.cjs',
    'server/pdf/index.cjs', 'server/pdf/a4-renderer.cjs',
    'server/pdf/professional-a4-renderer.cjs', 'server/pdf/receipt.cjs',
    'server/pdf/document-adapter.cjs',
  ]) {
    const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
  }

  const pdf = require(path.join(root, 'server/pdf/index.cjs'));
  if (typeof pdf.renderPdfBuffer !== 'function') {
    throw new Error('Build: PDF renderer is unavailable');
  }
  console.log('[build] PDF subsystem verified');

  const html = fs.readFileSync(path.join(root, 'dist/index.html'), 'utf8');
  const match = html.match(/\/assets\/(index-[^"']+\.js)/);
  if (!match) throw new Error('Build: frontend bundle is not referenced by dist/index.html');
  if (!fs.existsSync(path.join(root, 'dist/assets', match[1]))) {
    throw new Error('Build: referenced frontend bundle missing: ' + match[1]);
  }
  console.log('[build] prebuilt frontend bundle verified: ' + match[1]);
  console.log('[build] PASS: production app bundle is generated from TypeScript source');
}

main().catch((error) => {
  console.error('[build] FAILED', error);
  process.exit(1);
});
