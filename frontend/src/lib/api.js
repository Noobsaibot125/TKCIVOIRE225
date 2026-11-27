// Client HTTP : même origine (proxy Vite en dev), cookie de session httpOnly,
// en-tête anti-CSRF et messages d'erreur en français.
export class ApiError extends Error {
  constructor(message, status, fields) {
    super(message);
    this.status = status;
    this.fields = fields || {};
  }
}

async function request(method, path, body, { raw = false } = {}) {
  const headers = { 'X-Requested-With': 'tci' };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(
      navigator.onLine === false
        ? 'Tu es hors connexion. Cette action nécessite une connexion Internet.'
        : 'Impossible de joindre le serveur. Vérifie ta connexion et réessaie.',
      0,
    );
  }
  if (raw) {
    if (!res.ok) throw new ApiError('Téléchargement impossible.', res.status);
    return res;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* réponse vide */
  }
  if (!res.ok) {
    throw new ApiError(data?.error || `Erreur ${res.status}`, res.status, data?.fields);
  }
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b = {}) => request('POST', p, b),
  put: (p, b = {}) => request('PUT', p, b),
  patch: (p, b = {}) => request('PATCH', p, b),
  del: (p) => request('DELETE', p),
  upload: (p, formData) => request('POST', p, formData),
  download: async (p, filename) => {
    const res = await request('GET', p, undefined, { raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
};
