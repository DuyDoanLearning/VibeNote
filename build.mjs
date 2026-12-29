// Bundles the renderer and copies runtime assets (KaTeX, Mermaid) into dist/.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';

// ---------- draw.io editor (Apache-2.0, github.com/jgraph/drawio) ----------
// The web app is not in this repo: the pinned release is downloaded once into the user's cache folder, checked
// against its SHA-256, and unpacked into dist/drawio without the parts VibeNote doesn't use.
// Since v33.0.3 releases have no draw.war any more; the same built web app is in the tag's source, src/main/webapp.
// The checksum is of the unpacked .tar (`gunzip -c file | shasum -a 256`): GitHub may compress it differently one day.
const DRAWIO = { version: 'v33.0.9', sha256: 'a9c00b0f229c59ee2b5d657b81f6e3d0b2465027f52aa7f7c81dc26b9219d359' };
async function bundleDrawio() {
  const out = 'dist/drawio';
  const marker = path.join(out, '.vibenote-version');
  if (existsSync(marker) && readFileSync(marker, 'utf8') === DRAWIO.version) return;
  const cacheDir = path.join(os.homedir(), 'Library', 'Caches', 'VibeNote');
  const archive = path.join(cacheDir, `drawio-${DRAWIO.version}.tar.gz`);
  const matches = (f) => {
    try { return createHash('sha256').update(gunzipSync(readFileSync(f))).digest('hex') === DRAWIO.sha256; } catch { return false; } // cut-off download
  };
  if (!existsSync(archive) || !matches(archive)) {
    mkdirSync(cacheDir, { recursive: true });
    console.log(`Downloading the draw.io editor ${DRAWIO.version} (about 55 MB, once)…`);
    const res = await fetch(`https://codeload.github.com/jgraph/drawio/tar.gz/refs/tags/${DRAWIO.version}`);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
    if (!matches(archive)) { rmSync(archive); throw new Error('the downloaded file does not match the expected checksum'); }
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const webapp = `drawio-${DRAWIO.version.slice(1)}/src/main/webapp`;
  execFileSync('/usr/bin/tar', ['-xzf', archive, '-C', out, '--strip-components=4', webapp]);
  // Not needed for the embedded editor: server parts, dev sources, the stand-alone viewers, online integrations.
  for (const p of ['WEB-INF', 'META-INF', 'js/integrate.min.js', 'js/viewer.min.js', 'js/viewer-static.min.js', 'js/diagramly', 'js/grapheditor',
    'service-worker.js', 'service-worker.js.map', 'workbox-05b6c01b.js', 'workbox-05b6c01b.js.map', 'connect', 'teams.html', 'onedrive3.html', 'embed2.js',
    'monday-app-association.json']) rmSync(path.join(out, p), { recursive: true, force: true });
  for (const f of readdirSync(path.join(out, 'resources'))) {
    if (!/^dia(_vi|_en)?\.txt$/.test(f)) rmSync(path.join(out, 'resources', f), { force: true }); // keep English + Vietnamese
  }
  writeFileSync(marker, DRAWIO.version);
}
try { await bundleDrawio(); } catch (e) { console.warn(`⚠ draw.io editor not bundled (${e.message}). Diagrams will not open in this build.`); }


mkdirSync('dist/katex', { recursive: true });
cpSync('node_modules/katex/dist/katex.min.css', 'dist/katex/katex.min.css');
cpSync('node_modules/katex/dist/fonts', 'dist/katex/fonts', { recursive: true });
writeFileSync('dist/katex/version.txt', JSON.parse(readFileSync('node_modules/katex/package.json', 'utf8')).version);
cpSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/mermaid.min.js');
// Swagger UI (Apache-2.0) for API specs — loaded lazily like Mermaid.
mkdirSync('dist/swagger', { recursive: true });
cpSync('node_modules/swagger-ui-dist/swagger-ui-bundle.js', 'dist/swagger/swagger-ui-bundle.js');
cpSync('node_modules/swagger-ui-dist/swagger-ui.css', 'dist/swagger/swagger-ui.css');
cpSync('node_modules/swagger-ui-dist/LICENSE', 'dist/swagger/LICENSE');
// Scalar API reference (MIT) — the "Reference" view for API specs.
mkdirSync('dist/scalar', { recursive: true });
cpSync('node_modules/@scalar/api-reference/dist/browser/standalone.js', 'dist/scalar/standalone.js');
writeFileSync('dist/scalar/LICENSE.txt', 'Scalar API Reference (@scalar/api-reference): MIT License, https://github.com/scalar/scalar\n');

await build({
  entryPoints: ['src/renderer.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  outfile: 'dist/renderer.js',
  logLevel: 'info',
});

// Main-process agent host: the Claude Agent SDK bundled in (we use the user's installed Claude Code binary,
// so the SDK's own 300 MB platform binary is not shipped).
await build({
  entryPoints: ['src-main/agent.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/agent.mjs',
  external: ['electron'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});

// Main-process Atlassian connection (MCP client + OAuth), bundled the same way.
await build({
  entryPoints: ['src-main/atlassian.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'dist/atlassian.mjs',
  external: ['electron'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
