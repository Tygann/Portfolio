export function studioBuildLabel(metadata) {
  if (!metadata || typeof metadata !== 'object') return 'Build unavailable';
  const tag = typeof metadata.tag === 'string' ? /^studio-build-([1-9]\d{0,8})(?:-([a-f0-9]{7,12}))?$/.exec(metadata.tag) : null;
  if (tag) return 'Build ' + tag[1] + (tag[2] ? ' · ' + tag[2] : '');
  const timestamp = metadata.timestamp;
  if (typeof timestamp !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(timestamp)) return 'Build unavailable';
  const date = new Date(timestamp);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,19) !== timestamp.slice(0,19)) return 'Build unavailable';
  const stamp = date.toISOString().slice(0,19).replaceAll('-','').replaceAll(':','').replace('T','.');
  return 'Build ' + stamp;
}
