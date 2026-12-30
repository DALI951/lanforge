import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const hotUpdaterPath = path.join(root, 'dist-electron', 'electron', 'hotUpdater.js');

if (!fs.existsSync(hotUpdaterPath)) {
  console.error('dist-electron not found. Run `npm run build` first.');
  process.exit(1);
}

const { buildHotPatchArchiveFromRoot } = require(hotUpdaterPath);
const releaseDir = path.join(root, 'release');
fs.mkdirSync(releaseDir, { recursive: true });

const outZipPath = path.join(releaseDir, 'lanforge-hot-patch.zip');
const outManifestPath = path.join(releaseDir, 'delta-manifest.json');

const manifest = buildHotPatchArchiveFromRoot({
  sourceRoot: root,
  outZipPath,
  outManifestPath
});

const zipSize = fs.statSync(outZipPath).size;
console.log(`[hot-patch] Built v${manifest.version} (depsHash=${manifest.depsHash})`);
console.log(`[hot-patch] Files: ${manifest.fileCount} | Raw: ${(manifest.totalRawBytes / 1024).toFixed(1)} KB | Zip: ${(zipSize / 1024).toFixed(1)} KB`);
console.log(`[hot-patch] -> ${outZipPath}`);
console.log(`[hot-patch] -> ${outManifestPath}`);
