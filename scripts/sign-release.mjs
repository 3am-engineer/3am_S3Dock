// Run locally after reviewing the tag build. The update key stays off CI.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const { version, license, name } = JSON.parse(read('package.json'));
const config = JSON.parse(read('src-tauri/tauri.conf.json'));
const repo = '3am-engineer/3am_S3Dock';
const tag = 'v' + version;
const [folder, key] = process.argv.slice(2);
if (!folder || !key) throw Error('Usage: node scripts/sign-release.mjs <verified installer folder> <private key path>');
if (name !== '3am-s3dock' || license !== 'MIT' || config.identifier !== 'engineer.threeam.dock' ||
    config.version !== version || !read('LICENSE').startsWith('MIT License\n')) {
  throw Error('Only MIT-licensed 3am_S3Dock builds can use this signing path.');
}
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
if (git('rev-parse', tag + '^{commit}') !== git('rev-parse', 'HEAD') || git('status', '--porcelain')) {
  throw Error('Use a clean checkout of the release tag.');
}
if (readFileSync(key + '.pub', 'utf8').trim() !== config.plugins.updater.pubkey) {
  throw Error('The selected key does not match S3Dock.');
}
const files = {
  ['3am_S3Dock_' + version + '_amd64.deb']: ['linux-x86_64-deb'],
  ['3am_S3Dock_' + version + '_amd64.AppImage']: ['linux-x86_64-appimage'],
  ['3am_S3Dock_' + version + '_x64-setup.exe']: ['windows-x86_64'],
};
const names = readdirSync(folder);
if (names.length !== Object.keys(files).length || names.some(file => !Object.hasOwn(files, file))) {
  throw Error('Use a fresh folder containing only the expected release binaries.');
}
const manifest = {version, platforms: {}};
for (const file of names) {
  const path = resolve(folder, file);
  if (!lstatSync(path).isFile()) throw Error('Expected a regular file: ' + file);
  execFileSync(join(root, 'node_modules/.bin/tauri'), [
    'signer', 'sign', '--private-key-path', resolve(key), '--app-version', version, path,
  ], {cwd: root, stdio: ['inherit', 'ignore', 'inherit']});
  const signature = readFileSync(path + '.sig', 'utf8').trim();
  const url = 'https://github.com/' + repo + '/releases/download/' + tag + '/' + file;
  for (const target of files[file]) manifest.platforms[target] = {signature, url};
}
writeFileSync(join(folder, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n');
const hashes = readdirSync(folder).sort().map(file => {
  const digest = createHash('sha256').update(readFileSync(join(folder, file))).digest('hex');
  return digest + '  ' + file;
});
writeFileSync(join(folder, 'SHA256SUMS.txt'), hashes.join('\n') + '\n');
