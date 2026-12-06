// GET /api/nave-estado?pr=<payment_request_id>
// Lo usa gracias.html para mostrarle al cliente si su pago se aprobó.
// Solo devuelve el estado, ningún dato personal.
//
// Respaldo del aviso de venta: si el pago está aprobado, también manda el mail a AERÍ
// (por si el aviso de Nave al webhook no llega). Resend descarta el duplicado si ambos
// lo mandan, porque usan la misma clave por pago.
import { getPayment, getPaymentRequest, isConfigured, naveEnv, send } from "./_nave.js";
import { sendSaleEmail } from "./_email.js";

const DAY = 24 * 60 * 60 * 1000;

async function notifySale(paymentId) {
  const payment = await getPayment(paymentId);
  if (payment?.status?.name !== "APPROVED") return;
  // La protección contra duplicados de Resend dura 24 h: no reenviar ventas viejas
  const when = Date.parse(payment.updated_date || payment.creation_date || "");
  if (!(Date.now() - when < DAY)) return;
  await sendSaleEmail(payment, { sandbox: naveEnv() === "sandbox" });
  console.log("Aviso de venta enviado desde la página de gracias", { paymentId, pedido: payment.external_payment_id });
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return send(res, 405, { error: "Método no permitido" });
  }
  const id = new URL(req.url, "http://x").searchParams.get("pr") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return send(res, 400, { error: "Identificador inválido" });
  }
  if (!isConfigured()) return send(res, 503, { error: "No configurado" });

  try {
    const pr = await getPaymentRequest(id);
    const payments = pr?.payment_attempts?.payments || [];
    let estado = "pendiente";
    const approved = payments.find(p => p.status === "APPROVED");
    if (approved) {
      estado = "aprobado";
      try {
        await notifySale(approved.payment_id);
      } catch (err) {
        console.error("No se pudo mandar el aviso de venta", approved.payment_id, err);
      }
    } else if (payments.length && payments[payments.length - 1].status === "REJECTED") estado = "rechazado";
    return send(res, 200, { estado });
  } catch (err) {
    console.error("No se pudo consultar la intención de pago", id, err);
    return send(res, 502, { estado: "desconocido" });
  }
}
