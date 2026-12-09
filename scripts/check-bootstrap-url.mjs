const value = process.env.VITE_DOCK_CONFIG_URL;
if (value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('VITE_DOCK_CONFIG_URL must be a valid HTTPS URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Managed builds require an HTTPS configuration URL without embedded credentials, query parameters, or fragments. Supply API tokens at runtime.');
  }
}
