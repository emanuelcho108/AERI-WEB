// GET /api/nave-estado?pr=<payment_request_id>
// Lo usa gracias.html para mostrarle al cliente si su pago se aprobó.
// Solo devuelve el estado, ningún dato personal.
//
// Si el pago está aprobado, dispara los avisos (a AERÍ y al cliente). notificarPago()
// garantiza que cada mail salga una sola vez aunque también lo detecten el webhook
// o la revisión automática.
import { isConfigured, send } from "./_nave.js";
import { estadoIntencion, notificarPago } from "./_pedidos.js";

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
    const { estado, paymentId } = await estadoIntencion(id);
    if (estado === "aprobado") {
      try {
        await notificarPago(paymentId, { envioToken: req.headers["x-aeri-envio"] });
      } catch (err) {
        console.error("No se pudo mandar el aviso de venta", paymentId, err);
      }
    }
    return send(res, 200, { estado });
  } catch (err) {
    console.error("No se pudo consultar la intención de pago", id, err);
    return send(res, 502, { estado: "desconocido" });
  }
}
