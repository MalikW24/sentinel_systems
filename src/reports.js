const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const REPORTS_ENABLED =
  import.meta.env.VITE_REPORTS_ENABLED !== 'false' && Boolean(SB_URL && SB_KEY);
const MAX_AGE_MS = 3 * 60 * 60 * 1000; // reports expire after 3 hours

const headers = {
  apikey: SB_KEY,
  ...(SB_KEY && SB_KEY.startsWith('eyJ')
    ? { Authorization: `Bearer ${SB_KEY}` }
    : {}),
  'Content-Type': 'application/json',
};

export async function fetchReports() {
  if (!REPORTS_ENABLED) return []; // app still works without keys
  const since = new Date(Date.now() - MAX_AGE_MS).toISOString();
  const res = await fetch(
    `${SB_URL}/rest/v1/reports?select=id,lat,lng,severity,created_at&created_at=gte.${since}&order=created_at.desc&limit=500`,
    { headers }
  );
  if (!res.ok) throw new Error(`Reports returned ${res.status}`);
  return res.json();
}

export async function submitReport(lat, lng, severity) {
  const res = await fetch(`${SB_URL}/rest/v1/reports`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify({ lat, lng, severity }),
  });
  if (!res.ok) throw new Error(`Submit returned ${res.status}`);
}
