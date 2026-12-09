// POST /api/nave-crear-pago
// Recibe { items: [{ id, qty }], buyer: {...} } desde checkout.html,
// calcula el total con los precios del catálogo y crea la intención de pago en Nave.
// Devuelve { checkout_url } para redirigir al cliente al checkout de Nave.
import { findProduct } from "../productos.js";
import { createPaymentRequest, env, isConfigured, readJson, send } from "./_nave.js";
import { signEnvio } from "./_envio.js";
import { blobConfigured, guardarPendiente } from "./_pedidos.js";

const MAX_QTY = 10;
const SITE_URL = (process.env.SITE_URL || "https://aeri-web.vercel.app").replace(/\/$/, "");

const clean = (v, max = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function validateBuyer(b = {}) {
  const buyer = {
    nombre: clean(b.nombre, 80),
    email: clean(b.email, 120).toLowerCase(),
    dni: clean(b.dni, 12).replace(/\D/g, ""),
    telefono: clean(b.telefono, 30),
    calle: clean(b.calle, 120),
    piso: clean(b.piso, 60),
    ciudad: clean(b.ciudad, 80),
    provincia: clean(b.provincia, 80),
    cp: clean(b.cp, 10),
    notas: clean(b.notas, 300),
  };
  const errors = [];
  if (buyer.nombre.length < 3) errors.push("nombre");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email)) errors.push("email");
  if (!/^\d{7,8}$/.test(buyer.dni)) errors.push("dni");
  if (buyer.telefono.replace(/\D/g, "").length < 8) errors.push("telefono");
  if (buyer.calle.length < 3) errors.push("calle");
  if (buyer.ciudad.length < 2) errors.push("ciudad");
  if (buyer.provincia.length < 2) errors.push("provincia");
  if (!/^[A-Za-z]?\d{4}[A-Za-z]{0,3}$/.test(buyer.cp)) errors.push("cp");
  return { buyer, errors };
}

function buildLines(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 20) return null;
  const lines = [];
  for (const it of items) {
    const product = findProduct(String(it?.id));
    const qty = Math.floor(Number(it?.qty));
    if (!product || !(qty >= 1 && qty <= MAX_QTY)) return null;
    const existing = lines.find(l => l.product.id === product.id);
    if (existing) existing.qty = Math.min(MAX_QTY, existing.qty + qty);
    else lines.push({ product, qty });
  }
  return lines;
}

const money = n => ({ currency: "ARS", value: n.toFixed(2) });

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(res, 405, { error: "Método no permitido" });
  }
  if (!isConfigured()) {
    console.error("Faltan variables de entorno de Nave");
    return send(res, 503, { error: "Los pagos todavía no están habilitados. Probá de nuevo más tarde." });
  }

  let body;
  try { body = await readJson(req); } catch { return send(res, 400, { error: "Pedido inválido" }); }

  const lines = buildLines(body.items);
  if (!lines) return send(res, 400, { error: "Tu carrito tiene productos que ya no están disponibles. Actualizá la página." });

  const { buyer, errors } = validateBuyer(body.buyer);
  if (errors.length) return send(res, 400, { error: "Revisá los datos marcados.", fields: errors });

  const total = lines.reduce((t, l) => t + l.product.price * l.qty, 0);
  const orderId = "AERI-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  const direccion = [buyer.calle, buyer.piso].filter(Boolean).join(", ");

  const paymentRequest = {
    external_payment_id: orderId,
    seller: { pos_id: env("NAVE_POS_ID") },
    transactions: [{
      amount: money(total),
      products: lines.map(l => ({
        name: l.product.name,
        description: `Cartera ${l.product.name}`,
        quantity: l.qty,
        unit_price: money(l.product.price),
      })),
    }],
    buyer: {
      doc_type: "DNI",
      doc_number: buyer.dni,
      name: buyer.nombre,
      user_email: buyer.email,
      user_id: buyer.email,
      phone: buyer.telefono,
      billing_address: {
        street_1: direccion,
        street_2: buyer.notas || undefined,
        city: buyer.ciudad,
        region: buyer.provincia,
        country: "AR",
        zipcode: buyer.cp,
      },
    },
    additional_info: {
      callback_url: `${SITE_URL}/gracias.html?pedido=${encodeURIComponent(orderId)}`,
    },
    duration_time: 3000,
  };

  try {
    const pr = await createPaymentRequest(paymentRequest);
    if (!pr.checkout_url) throw new Error("Nave no devolvió checkout_url: " + JSON.stringify(pr));
    console.log("Intención de pago creada", { orderId, paymentRequestId: pr.id, total });
    const datosEnvio = {
      pedido: orderId, nombre: buyer.nombre, telefono: buyer.telefono, email: buyer.email, dni: buyer.dni,
      calle: buyer.calle, piso: buyer.piso, ciudad: buyer.ciudad, provincia: buyer.provincia, cp: buyer.cp, notas: buyer.notas,
    };
    // Se guarda el pedido para poder avisar la venta aunque el cliente cierre la ventana.
    // Si falla, el pago sigue igual: queda el respaldo del token firmado (página de gracias).
    if (blobConfigured()) {
      try {
        await guardarPendiente(orderId, { pr: pr.id, creado: new Date().toISOString(), envio: datosEnvio });
      } catch (err) {
        console.error("No se pudo guardar el pedido pendiente", orderId, err);
      }
    }
    const envio = signEnvio(datosEnvio);
    return send(res, 200, { checkout_url: pr.checkout_url, pedido: orderId, payment_request_id: pr.id, envio });
  } catch (err) {
    console.error("Error creando intención de pago", orderId, err);
    return send(res, 502, { error: "No pudimos conectar con Nave. Probá de nuevo en unos minutos." });
  }
}
