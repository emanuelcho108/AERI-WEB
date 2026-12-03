// Cliente mínimo de la API de Nave (documentación: navenegocios.ar/home/developers).
// Los archivos que empiezan con "_" no se publican como endpoints en Vercel.
//
// Variables de entorno (Vercel → Settings → Environment Variables):
//   NAVE_CLIENT_ID, NAVE_CLIENT_SECRET, NAVE_AUDIENCE, NAVE_POS_ID
//   NAVE_ENV = "sandbox" (pruebas) | "production" (cobros reales)

const ENVIRONMENTS = {
  sandbox: {
    auth: "https://homoservices.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate",
    api: "https://api-sandbox.ranty.io",
  },
  production: {
    auth: "https://services.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate",
    api: "https://api.ranty.io",
  },
};

export const naveEnv = () => (process.env.NAVE_ENV === "production" ? "production" : "sandbox");
const urls = () => ENVIRONMENTS[naveEnv()];

export const isConfigured = () =>
  ["NAVE_CLIENT_ID", "NAVE_CLIENT_SECRET", "NAVE_AUDIENCE", "NAVE_POS_ID"].every(k => process.env[k]);

// El token dura 24 h; se reutiliza mientras la función siga "caliente".
let cached = { token: null, expiresAt: 0 };

async function getToken() {
  if (cached.token && Date.now() < cached.expiresAt) return cached.token;
  const res = await fetch(urls().auth, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.NAVE_CLIENT_ID,
      client_secret: process.env.NAVE_CLIENT_SECRET,
      audience: process.env.NAVE_AUDIENCE,
    }),
  });
  if (!res.ok) throw new Error(`Nave auth ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const ttl = Number(data.expires_in) || 3600;
  cached = { token: data.access_token, expiresAt: Date.now() + (ttl - 300) * 1000 };
  return cached.token;
}

async function call(method, path, body) {
  const token = await getToken();
  const res = await fetch(urls().api + path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Nave ${method} ${path} ${res.status}: ${text}`);
  return text ? JSON.parse(text) : {};
}

export const createPaymentRequest = body => call("POST", "/integrations/payment_requests/ecommerce", body);
export const getPaymentRequest = id => call("GET", `/integrations/payment_requests/${encodeURIComponent(id)}`);
export const getPayment = id => call("GET", `/integrations/payments/${encodeURIComponent(id)}`);

// --- utilidades HTTP para las funciones de Vercel ---
export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

export function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}
