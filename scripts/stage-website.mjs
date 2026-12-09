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
const clients = [
  ['general', 'Other clients'], ['claude', 'Claude Code'], ['codex', 'Codex'],
  ['cursor', 'Cursor'], ['hermes', 'Hermes Agent'], ['gemini', 'Gemini CLI'],
  ['copilot', 'GitHub Copilot'],
];
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const choices = clients.map(([id, label]) => {
  const prompt = git('show', commit + ':prompts/' + id + '.txt').toString().trim();
  const icon = id === 'general' ? '' : `<img src="./assets/clients/${id}.svg" alt="" width="20" height="20">`;
  return `<input class="prompt-choice" type="radio" name="build-client" id="client-${id}" value="${id}"${id === 'general' ? ' checked' : ''}>
    <label for="client-${id}">${icon}${label}</label>
    <div class="prompt-panel"><p class="prompt-text">${escapeHtml(prompt)}</p>
      <button type="button" class="btn btn-dark btn-sm copy-prompt" hidden>Copy prompt</button>
      <span class="copy-status" role="status"></span></div>`;
}).join('\n');
const landingPage = join(stage, 'index.html');
const landingHtml = readFileSync(landingPage, 'utf8');
const marker = '<!-- build-client-picker -->';
if (!landingHtml.includes(marker)) throw new Error('Missing prompt picker in website/index.html');
writeFileSync(landingPage, landingHtml.replace(marker,
  `<div class="prompt-picker" role="group" aria-label="AI client">${choices}</div>`));

const directory = join(stage, 'source');
mkdirSync(directory);
const archive = join(directory, '3am_S3Dock.zip');
git('archive', '--format=zip', '--prefix=3am_S3Dock/', '--output=' + archive, commit);
const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ commit, sha256 }) + '\n');
for (const name of ['build-from-source.mjs', 'build-desktop.sh', 'build-desktop.ps1']) {
  writeFileSync(join(directory, name), git('show', commit + ':scripts/' + name));
}
writeFileSync(join(directory, 'CONTRIBUTING.md'), git('show', commit + ':CONTRIBUTING.md'));
console.log(stage);
