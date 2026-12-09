// Mail a AERÍ por cada venta aprobada, enviado con Resend (resend.com, plan gratuito).
// Variables de entorno:
//   RESEND_API_KEY  → la API key de Resend
//   AERI_EMAIL      → casilla donde llegan los avisos (la misma con la que creaste la cuenta de Resend)
//   EMAIL_FROM      → opcional; por defecto "AERÍ Tienda <onboarding@resend.dev>"

import { envioDireccion } from "./_envio.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = a => (a && a.value != null ? "$" + Number(a.value).toLocaleString("es-AR", { minimumFractionDigits: 2 }) : "—");

function addressText(a) {
  if (!a) return "";
  return [
    a.street_1 || a.street, a.street_2, a.city, a.region || a.state, a.zipcode || a.zip_code,
  ].filter(Boolean).join(", ");
}

export function buildSaleEmail(p, { sandbox = false } = {}) {
  const tx = (p.transactions && p.transactions[0]) || {};
  const products = tx.products || [];
  const buyer = p.buyer || {};
  const shipping = p.shipping || {};
  const pedido = p.external_payment_id || p.id;
  const total = tx.total_amount || tx.amount || p.available_balance?.total_amount;
  const envio = p.envio || {};
  const direccion = envioDireccion(p.envio) || addressText(buyer.billing_address) || addressText(shipping.address) || addressText(buyer.address);
  const metodo = [p.payment_method?.card_brand, p.payment_method?.card_last4 && `terminada en ${p.payment_method.card_last4}`]
    .filter(Boolean).join(" ") || p.payment_method?.type || "";

  const rows = products.map(pr => `
    <tr>
      <td style="padding:8px 0;border-bottom:1px solid #eee">${esc(pr.name || pr.description)}</td>
      <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:center">${esc(pr.quantity)}</td>
      <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right">${money(pr.unit_price)}</td>
    </tr>`).join("");

  const field = (label, value) => value
    ? `<tr><td style="padding:4px 12px 4px 0;color:#666;vertical-align:top">${label}</td><td style="padding:4px 0">${esc(value)}</td></tr>` : "";

  const subject = `${sandbox ? "[PRUEBA] " : ""}Nueva venta ${pedido} · ${money(total)}`;
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#000;max-width:560px;margin:0 auto">
    ${sandbox ? `<p style="background:#fff4d6;padding:10px 12px;font-size:13px">Pago de prueba (sandbox). No entró plata real.</p>` : ""}
    <h1 style="font-family:Georgia,serif;font-weight:normal;color:#68122B;font-size:26px;margin:0 0 4px">Nueva venta</h1>
    <p style="margin:0 0 24px;color:#666">Pedido ${esc(pedido)} · pago aprobado por Nave</p>

    <table style="width:100%;border-collapse:collapse;font-size:14px">
      <tr><th style="text-align:left;padding-bottom:6px">Producto</th><th style="padding-bottom:6px">Cant.</th><th style="text-align:right;padding-bottom:6px">Precio</th></tr>
      ${rows}
      <tr><td colspan="2" style="padding-top:10px;font-weight:bold">Total cobrado</td><td style="padding-top:10px;text-align:right;font-weight:bold">${money(total)}</td></tr>
    </table>

    <h2 style="font-family:Georgia,serif;font-weight:normal;font-size:19px;margin:28px 0 8px">Enviar a</h2>
    <table style="font-size:14px;border-collapse:collapse">
      ${field("Nombre", envio.nombre || shipping.receiver_name || buyer.name)}
      ${field("Dirección", direccion || "No la recibimos: pedísela al cliente respondiendo este mail")}
      ${field("Notas", envio.notas)}
      ${field("Teléfono", envio.telefono || shipping.receiver_phone || buyer.phone)}
      ${field("Email", envio.email || buyer.user_email)}
      ${field("DNI", envio.dni || buyer.doc_number)}
    </table>

    <h2 style="font-family:Georgia,serif;font-weight:normal;font-size:19px;margin:28px 0 8px">Pago</h2>
    <table style="font-size:14px;border-collapse:collapse">
      ${field("Medio", metodo)}
      ${field("Código Nave", p.payment_code)}
      ${field("ID de pago", p.id)}
    </table>
  </div>`;

  const text = [
    subject, "",
    ...products.map(pr => `${pr.quantity} x ${pr.name || pr.description} — ${money(pr.unit_price)}`),
    `Total: ${money(total)}`, "",
    `Enviar a: ${envio.nombre || shipping.receiver_name || buyer.name || ""}`,
    `Dirección: ${direccion || "No la recibimos: pedísela al cliente"}`,
    envio.notas ? `Notas: ${envio.notas}` : "",
    `Teléfono: ${envio.telefono || shipping.receiver_phone || buyer.phone || ""}`,
    `Email: ${envio.email || buyer.user_email || ""}`,
    `DNI: ${envio.dni || buyer.doc_number || ""}`, "",
    `ID de pago: ${p.id || ""}`,
  ].join("\n");

  return { subject, html, text, replyTo: envio.email || buyer.user_email };
}

export async function sendSaleEmail(payment, opts) {
  const { RESEND_API_KEY, AERI_EMAIL } = process.env;
  if (!RESEND_API_KEY || !AERI_EMAIL) throw new Error("Faltan RESEND_API_KEY o AERI_EMAIL");
  const { subject, html, text, replyTo } = buildSaleEmail(payment, opts);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
      // Evita mails duplicados si Nave reintenta el mismo aviso (Resend lo respeta por 24 h)
      // El aviso con datos de envío usa otra clave, para que no lo bloquee uno previo sin dirección (webhook)
      "Idempotency-Key": `venta-${payment.id}${payment.envio ? "-envio" : ""}`,
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || "AERÍ Tienda <onboarding@resend.dev>",
      to: [AERI_EMAIL],
      reply_to: replyTo || undefined,
      subject, html, text,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}
