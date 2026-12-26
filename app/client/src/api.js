/** Thin fetch wrapper: same-origin cookies, JSON in/out, errors carry the server's message and field details. */
export class ApiError extends Error {
  constructor(status, message, details = []) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data.details?.map((d) => `${d.field}: ${d.message}`).join('; ');
    throw new ApiError(res.status, detail || data.error || 'Something went wrong', data.details ?? []);
  }
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b ?? {}),
  patch: (p, b) => request('PATCH', p, b),
  put: (p, b) => request('PUT', p, b),
  del: (p) => request('DELETE', p),
};

export const toQuery = (params) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== '' && v != null && v !== false) q.set(k, v);
  });
  return q.toString();
};

/** { field: message } from an ApiError's details, for showing errors next to inputs. */
export const fieldErrors = (err) =>
  Object.fromEntries((err?.details ?? []).map((d) => [d.field, d.message]));

/** ₹ with Indian digit grouping (12,34,567). */
export const inr = (n) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const num = (n, dp = 2) => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: dp });

/** 'YYYY-MM-DD' (or ISO timestamp) -> '12 Nov 2026' without timezone shifting plain dates. */
export const formatDay = (s) => {
  if (!s) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const STRAW_LABEL = { paddy: 'Paddy straw', wheat: 'Wheat straw', other: 'Other residue' };
export const STATUS_LABEL = { open: 'Open', sold_out: 'Sold out', closed: 'Closed' };

// GeolocationPositionError codes -> messages that say what actually went wrong and what to do.
const GEO_ERRORS = {
  1: 'Location access is blocked for this site. Click the lock icon in the address bar, set Location to Allow, and try again. On a Mac, also check System Settings → Privacy & Security → Location Services for your browser. Or choose a district instead.',
  2: "Your device couldn't work out where you are. Check that Location Services and Wi-Fi are on, or choose a district instead.",
  3: 'Finding your location took too long. Press the button once more, or choose a district instead.',
};

/** Promise wrapper around the browser Geolocation API. */
export const getLocation = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(new Error('This browser does not support location. Please choose a district instead.'));
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }),
      (err) => reject(new Error(GEO_ERRORS[err.code] ?? 'Could not get your location. Please choose a district instead.')),
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 10 * 60 * 1000 },
    );
  });
