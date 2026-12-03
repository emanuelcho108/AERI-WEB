// GET /api/nave-estado?pr=<payment_request_id>
// Lo usa gracias.html para mostrarle al cliente si su pago se aprobó.
// Solo devuelve el estado, ningún dato personal.
import { getPaymentRequest, isConfigured, send } from "./_nave.js";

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
    if (payments.some(p => p.status === "APPROVED")) estado = "aprobado";
    else if (payments.length && payments[payments.length - 1].status === "REJECTED") estado = "rechazado";
    return send(res, 200, { estado });
  } catch (err) {
    console.error("No se pudo consultar la intención de pago", id, err);
    return send(res, 502, { estado: "desconocido" });
  }
}
