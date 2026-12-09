// Build the site and downloadable source from the same committed revision.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024 });
const commit = git('rev-parse', 'HEAD').toString().trim();
const stage = mkdtempSync(join(tmpdir(), 's3dock-site-'));
const files = git('ls-tree', '-rz', '--name-only', commit, 'website').toString().split('\0').filter(Boolean);
for (const path of files) {
  const destination = join(stage, path.slice('website/'.length));
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, git('show', commit + ':' + path));
}
const directory = join(stage, 'source');
mkdirSync(directory);
const archive = join(directory, '3am_S3Dock.zip');
git('archive', '--format=zip', '--prefix=3am_S3Dock/', '--output=' + archive, commit);
const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ commit, sha256 }) + '\n');
writeFileSync(join(directory, 'build-from-source.mjs'), git('show', commit + ':scripts/build-from-source.mjs'));
writeFileSync(join(directory, 'CONTRIBUTING.md'), git('show', commit + ':CONTRIBUTING.md'));
console.log(stage);
