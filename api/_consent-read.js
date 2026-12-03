// Consent reporting must not treat a partial or failed read as an empty population.
// A complete single response is required; larger populations need verified pagination.
export async function readConsentRows(base, path, headers) {
  const response = await fetch(base + '/rest/v1/' + path, {
    headers: { ...headers, Prefer: 'count=exact' }
  });
  if (!response.ok) throw Error('consent_read_failed');
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw Error('invalid_consent_rows');
  }
  const expected = rows.length ? '0-' + (rows.length - 1) + '/' + rows.length : '*/0';
  if (response.headers.get('content-range') !== expected) throw Error('incomplete_consent_rows');
  return rows;
}
