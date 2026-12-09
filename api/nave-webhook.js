// POST /api/nave-webhook
// Nave avisa acá cada vez que un pago cambia de estado: { payment_id, payment_check_url, external_payment_id }.
// El aviso no trae firma, así que NO se confía en él: notificarPago() consulta el pago directo
// a Nave (por su id, contra el dominio oficial) y solo avisa si está APPROVED.
// Cada mail sale una sola vez aunque la página de gracias o la revisión automática lo vean también.
import { isConfigured, readJson, send } from "./_nave.js";
import { notificarPago } from "./_pedidos.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Método no permitido" });
  }

  let event;
  try { event = await readJson(req); } catch { return send(res, 400, { error: "JSON inválido" }); }

  const paymentId = String(event?.payment_id || "").trim();
  if (!/^[A-Za-z0-9-]{8,64}$/.test(paymentId)) return send(res, 400, { error: "payment_id inválido" });
  if (!isConfigured()) {
    console.error("Webhook recibido pero faltan variables de entorno de Nave");
    return send(res, 503, { error: "No configurado" });
  }

  console.log("Webhook Nave", { paymentId, pedido: event?.external_payment_id });
  try {
    await notificarPago(paymentId);
  } catch (err) {
    // Respondemos error para que Nave reintente (hasta 5 veces). La revisión automática también lo va a levantar.
    console.error("No se pudo procesar el webhook", paymentId, err);
    return send(res, 502, { error: "No se pudo procesar" });
  }
  return send(res, 200, { ok: true });
}
