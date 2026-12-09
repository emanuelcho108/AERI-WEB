// POST /api/revisar-pedidos
// Lo llama una tarea automática de GitHub cada ~10 minutos (.github/workflows/revisar-pedidos.yml).
// Busca pagos aprobados que todavía no se avisaron (por ejemplo, si el cliente cerró la ventana
// antes de volver a la página de gracias) y manda los mails. Requiere la clave CRON_SECRET.
import crypto from "node:crypto";
import { env, isConfigured, send } from "./_nave.js";
import { blobConfigured, revisarPendientes } from "./_pedidos.js";

function autorizado(req) {
  const secret = env("CRON_SECRET");
  const given = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!secret || !given) return false;
  const a = crypto.createHash("sha256").update(secret).digest();
  const b = crypto.createHash("sha256").update(given).digest();
  return crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { error: "Método no permitido" });
  }
  if (!autorizado(req)) return send(res, 401, { error: "No autorizado" });
  if (!isConfigured() || !blobConfigured()) return send(res, 503, { error: "No configurado" });

  try {
    const resumen = await revisarPendientes();
    if (resumen.revisados) console.log("Revisión de pedidos", resumen);
    return send(res, 200, resumen);
  } catch (err) {
    console.error("Falló la revisión de pedidos", err);
    return send(res, 500, { error: "Falló la revisión" });
  }
}
