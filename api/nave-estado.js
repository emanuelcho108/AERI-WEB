// GET /api/nave-estado?pr=<payment_request_id>
// Lo usa gracias.html para mostrarle al cliente si su pago se aprobó.
// Solo devuelve el estado, ningún dato personal.
//
// Cuando el pago está aprobado:
//  - manda el aviso de venta a AERÍ (respaldo por si el webhook de Nave no llega;
//    Resend descarta el duplicado porque ambos usan la misma clave por pago)
//  - manda la confirmación al cliente desde el Gmail de AERÍ. Solo se manda desde acá,
//    no desde el webhook, para que el cliente reciba un único mail. La página de gracias
//    deja de consultar apenas ve "aprobado".
import { getPayment, getPaymentRequest, isConfigured, naveEnv, send } from "./_nave.js";
import { sendSaleEmail } from "./_email.js";
import { gmailConfigured, sendCustomerEmail } from "./_gmail.js";
import { verifyEnvio } from "./_envio.js";

const DAY = 24 * 60 * 60 * 1000;

async function notifySale(paymentId, envioToken) {
  const payment = await getPayment(paymentId);
  if (payment?.status?.name !== "APPROVED") return;
  // No reenviar ventas viejas (la protección contra duplicados de Resend dura 24 h)
  const when = Date.parse(payment.updated_date || payment.creation_date || "");
  if (!(Date.now() - when < DAY)) return;
  const opts = { sandbox: naveEnv() === "sandbox" };
  const pedido = payment.external_payment_id;
  // Datos de envío firmados que manda la página de gracias (Nave no devuelve la dirección)
  payment.envio = verifyEnvio(envioToken, pedido);
  if (!payment.envio) console.warn("Pago sin datos de envío verificados", { paymentId, pedido });
  const [aeri, cliente] = await Promise.allSettled([
    sendSaleEmail(payment, opts),
    gmailConfigured() ? sendCustomerEmail(payment, opts) : Promise.reject(new Error("Gmail no configurado")),
  ]);
  if (aeri.status === "fulfilled") console.log("Aviso de venta enviado", { paymentId, pedido });
  else console.error("No se pudo mandar el aviso de venta", paymentId, aeri.reason);
  if (cliente.status === "fulfilled") console.log("Confirmación enviada al cliente", { paymentId, pedido });
  else console.error("No se pudo mandar la confirmación al cliente", paymentId, cliente.reason);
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
        await notifySale(approved.payment_id, req.headers["x-aeri-envio"]);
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
