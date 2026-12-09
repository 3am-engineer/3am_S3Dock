import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const source = 'https://s3dock.3am.engineer/source/';
const help = 'Usage: node build-from-source.mjs [--download-only]\nDownloads and verifies the source in a new folder under the current directory.';

async function download(name) {
  const response = await fetch(source + name, { cache: 'no-store' });
  if (!response.ok) throw new Error('Download failed for ' + name + ' (HTTP ' + response.status + ')');
  return response;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') return console.log(help);
  if (args.length > 1 || (args.length && args[0] !== '--download-only')) throw new Error(help);
  if (!['win32', 'darwin', 'linux'].includes(process.platform)) throw new Error('Use Windows, macOS, or Linux.');
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) throw new Error('Install Node.js 22.13 or newer.');

  const manifest = await (await download('manifest.json')).json();
  if (!/^[a-f0-9]{40}$/.test(manifest.commit) || !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
    throw new Error('Invalid source manifest.');
  }
  const zip = Buffer.from(await (await download('3am_S3Dock.zip')).arrayBuffer());
  if (createHash('sha256').update(zip).digest('hex') !== manifest.sha256) {
    throw new Error('Checksum mismatch. Download the source again.');
  }
  const folder = await mkdtemp(resolve('3am_S3Dock-build-'));
  const archive = join(folder, '3am_S3Dock.zip');
  await writeFile(archive, zip, { flag: 'wx' });
  const windows = process.platform === 'win32';
  execFileSync(windows ? 'tar.exe' : 'unzip', windows ? ['-xf', archive] : ['-q', archive], { cwd: folder, stdio: 'inherit' });
  const cwd = join(folder, '3am_S3Dock');
  console.log('Verified source ' + manifest.commit + '\nProject folder: ' + cwd);
  if (args[0] === '--download-only') return;
  for (const args of [['ci'], ['run', 'build:desktop']]) {
    if (windows) execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd', ...args], { cwd, stdio: 'inherit' });
    else execFileSync('npm', args, { cwd, stdio: 'inherit' });
  }
  console.log('Desktop packages are under ' + join(cwd, 'src-tauri', 'target', 'release', 'bundle'));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
