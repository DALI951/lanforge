import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import AdmZip from 'adm-zip';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const {
  applyHotDeltaPatch,
  computeDepsHash,
  computeManifestDiff,
  readJsonSafe
} = require(path.join(root, 'dist-electron', 'electron', 'hotUpdater.js'));
const { PeerUpdateServer } = require(path.join(root, 'dist-electron', 'electron', 'peerUpdateServer.js'));

const releaseDir = path.join(root, 'release');
const zipPath = path.join(releaseDir, 'lanforge-hot-patch.zip');
const manifestPath = path.join(releaseDir, 'delta-manifest.json');

assert.ok(fs.existsSync(zipPath), 'Missing release/lanforge-hot-patch.zip — run build:hot-patch first');
assert.ok(fs.existsSync(manifestPath), 'Missing release/delta-manifest.json — run build:hot-patch first');

const pkg = readJsonSafe(path.join(root, 'package.json'));
const expectedDepsHash = computeDepsHash(pkg);
const manifest = readJsonSafe(manifestPath);

assert.equal(manifest.schema, 1, 'Manifest schema must be 1');
assert.equal(manifest.depsHash, expectedDepsHash, 'Manifest depsHash must match runtime dependencies');
assert.ok(manifest.fileCount >= 4, 'Manifest must include built renderer + electron + package.json');

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'lanforge-hot-test-'));
const liveDir = path.join(tmpBase, 'app-live');
const fakeNodeModules = path.join(root, 'node_modules');

try {
  // Seed a stale hashed Vite asset to verify pruning
  const staleAsset = path.join(liveDir, 'dist', 'assets', 'stale-old-hash-12345.js');
  fs.mkdirSync(path.dirname(staleAsset), { recursive: true });
  fs.writeFileSync(staleAsset, 'console.log("stale");');

  // 1. Apply valid hot-delta patch
  const result = applyHotDeltaPatch({
    zipPath,
    remoteManifest: manifest,
    liveDir,
    currentRootDir: liveDir,
    expectedDepsHash,
    bundledNodeModulesDir: fakeNodeModules,
    source: 'github'
  });

  assert.ok(result.appliedFiles > 0, 'Should apply changed files');
  assert.equal(fs.existsSync(staleAsset), false, 'Stale Vite hashed asset must be pruned');
  assert.ok(fs.existsSync(path.join(liveDir, '.hot-ready.json')), '.hot-ready.json must exist');
  assert.ok(fs.lstatSync(path.join(liveDir, 'node_modules')).isSymbolicLink(), 'node_modules junction must be created');

  // 2. Re-running computeManifestDiff against app-live must report 0 changed files
  const diff = computeManifestDiff(manifest, liveDir, readJsonSafe(path.join(liveDir, 'delta-manifest.json')));
  assert.equal(diff.changedFiles.length, 0, 'Diff after apply must report 0 changed files');

  // 3. Mismatched depsHash must throw
  assert.throws(() => {
    applyHotDeltaPatch({
      zipPath,
      remoteManifest: { ...manifest, depsHash: 'deadbeef0000000000000000' },
      liveDir,
      currentRootDir: liveDir,
      expectedDepsHash,
      bundledNodeModulesDir: fakeNodeModules,
      source: 'github'
    });
  }, /DEPS_HASH_MISMATCH/);

  // 4. Tampered SHA-256 must throw in staging WITHOUT mutating app-live
  const tamperedZip = path.join(tmpBase, 'tampered.zip');
  const z = new AdmZip(zipPath);
  z.updateFile('package.json', Buffer.from('{"name":"tampered"}\n'));
  z.writeZip(tamperedZip);

  const beforePkg = fs.readFileSync(path.join(liveDir, 'package.json'), 'utf8');
  assert.throws(() => {
    applyHotDeltaPatch({
      zipPath: tamperedZip,
      remoteManifest: manifest,
      liveDir,
      currentRootDir: liveDir,
      expectedDepsHash,
      bundledNodeModulesDir: fakeNodeModules,
      source: 'peer'
    });
  }, /SHA256_MISMATCH|PATCH_SIZE_MISMATCH/);
  assert.equal(
    fs.readFileSync(path.join(liveDir, 'package.json'), 'utf8'),
    beforePkg,
    'app-live must remain unmutated after tampered patch rejection'
  );

  // 5. Verify Peer-to-Peer LAN Update Server serves manifest & patch over HTTP
  const peerServer = new PeerUpdateServer({
    activeRoot: root,
    appVersion: pkg.version,
    depsHash: expectedDepsHash,
    getPeerName: () => 'Test-Host-PC',
    isSharingEnabled: () => true
  });
  const port = await peerServer.start();
  try {
    const manifestJson = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/lan-update/manifest`, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      }).on('error', reject);
    });
    assert.equal(manifestJson.version, pkg.version);
    assert.equal(manifestJson.depsHash, expectedDepsHash);

    const zipBytes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/lan-update/patch.zip`, (res) => {
        assert.equal(res.statusCode, 200);
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).length));
      }).on('error', reject);
    });
    assert.ok(zipBytes > 1000, 'Peer patch.zip must stream valid archive');
    assert.equal(peerServer.getServedCount(), 1, 'Served counter must increment');
  } finally {
    peerServer.stop();
  }

  console.log('ALL_HOT_DELTA_AND_PEER_UPDATE_TESTS_PASSED');
} finally {
  fs.rmSync(tmpBase, { recursive: true, force: true });
}
