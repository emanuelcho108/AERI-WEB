// POST /api/nave-webhook
// Nave avisa acá cada vez que un pago cambia de estado: { payment_id, payment_check_url, external_payment_id }.
// El aviso no trae firma, así que NO se confía en él: se consulta el pago directo a Nave
// (por su id, siempre contra el dominio oficial) y solo si está APPROVED se manda el mail a AERÍ.
import { getPayment, isConfigured, naveEnv, readJson, send } from "./_nave.js";
import { sendSaleEmail } from "./_email.js";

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

  let payment;
  try {
    payment = await getPayment(paymentId);
  } catch (err) {
    // Respondemos error para que Nave reintente (hasta 5 veces).
    console.error("No se pudo consultar el pago", paymentId, err);
    return send(res, 502, { error: "No se pudo verificar el pago" });
  }

  const status = payment?.status?.name;
  console.log("Webhook Nave", { paymentId, pedido: payment?.external_payment_id, status });

  if (status === "APPROVED") {
    try {
      await sendSaleEmail(payment, { sandbox: naveEnv() === "sandbox" });
    } catch (err) {
      // Si el mail falla, pedimos reintento para no perder la venta.
      console.error("No se pudo enviar el mail de venta", paymentId, err);
      return send(res, 500, { error: "No se pudo notificar" });
    }
  }

  return send(res, 200, { ok: true });
}
