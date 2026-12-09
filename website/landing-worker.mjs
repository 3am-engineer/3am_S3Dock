// Only explicit product names identify a client. Ordinary browser requests use the general prompt.
const clients = [
  ['claude', /\bclaude(?:[-_ ](?:code|cli|desktop|user))?\b/i],
  ['codex', /\bcodex(?:[_ -](?:cli(?:_rs)?|exec|desktop|app(?:_server)?|vscode))?\b/i],
  ['cursor', /\bcursor(?:[-_ ](?:cli|agent))?\b/i],
  ['hermes', /\bhermes(?:[-_ ]?agent)?\b/i],
  ['gemini', /\bgemini[-_ ]?cli\b/i],
  ['copilot', /\b(?:github[-_ ]?copilot(?:[-_ ]?(?:cli|chat))?|copilot[-_ ]?(?:cli|chat))\b/i],
];

export function preferences(agent) {
  const client = clients.find(([, pattern]) => pattern.test(agent))?.[0] ?? 'general';
  let os;
  if (!/android|iphone|ipad|ipod|mobile/i.test(agent)) {
    if (/windows|win32|win64/i.test(agent)) os = 'windows';
    else if (/macintosh|mac os x|macos|darwin/i.test(agent)) os = 'macos';
    else if (/linux/i.test(agent)) os = 'linux';
  }
  return { client, os };
}

export default {
  async fetch(request, env) {
    const asset = await env.ASSETS.fetch(request);
    if (!asset.ok || request.method !== 'GET' || !asset.headers.get('content-type')?.includes('text/html')) return asset;
    const { client, os } = preferences(request.headers.get('User-Agent') ?? '');
    const response = new HTMLRewriter()
      .on('input[name="build-client"]', {
        element(el) {
          if (el.getAttribute('value') === client) el.setAttribute('checked', '');
          else el.removeAttribute('checked');
        },
      })
      .on('details[data-build-os]', {
        element(el) {
          if (el.getAttribute('data-build-os') === os) el.setAttribute('open', '');
        },
      })
      .transform(asset);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.append('Vary', 'User-Agent');
    response.headers.delete('ETag');
    return response;
  },
};
