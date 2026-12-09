// Confirmación de compra al cliente, enviada desde el Gmail de AERÍ.
// Variables de entorno:
//   AERI_EMAIL          → la cuenta de Gmail que envía (y a la que responde el cliente)
//   GMAIL_APP_PASSWORD  → contraseña de aplicación de esa cuenta (myaccount.google.com/apppasswords)
import nodemailer from "nodemailer";
import { envioDireccion } from "./_envio.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = a => (a && a.value != null ? "$" + Number(a.value).toLocaleString("es-AR", { minimumFractionDigits: 2 }) : "—");
const addressText = a => (a ? [a.street_1 || a.street, a.street_2, a.city, a.region || a.state, a.zipcode || a.zip_code].filter(Boolean).join(", ") : "");

export const gmailConfigured = () => Boolean(process.env.AERI_EMAIL && process.env.GMAIL_APP_PASSWORD);

export function buildCustomerEmail(p, { sandbox = false } = {}) {
  const tx = (p.transactions && p.transactions[0]) || {};
  const products = tx.products || [];
  const buyer = p.buyer || {};
  const pedido = p.external_payment_id || p.id;
  const total = tx.total_amount || tx.amount || p.available_balance?.total_amount;
  const envio = p.envio || {};
  const nombre = (envio.nombre || buyer.name || "").split(" ")[0];
  const direccion = envioDireccion(p.envio) || addressText(buyer.billing_address) || addressText(p.shipping?.address) || addressText(buyer.address);

  const rows = products.map(pr => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #eee">${esc(pr.name || pr.description)} × ${esc(pr.quantity)}</td>
      <td style="padding:10px 0;border-bottom:1px solid #eee;text-align:right">${money(pr.unit_price)}</td>
    </tr>`).join("");

  const subject = `${sandbox ? "[PRUEBA] " : ""}Recibimos tu compra · Pedido ${pedido}`;
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#000;max-width:560px;margin:0 auto;line-height:1.6">
    ${sandbox ? `<p style="background:#fff4d6;padding:10px 12px;font-size:13px">Compra de prueba: no se cobró nada.</p>` : ""}
    <p style="font-family:Georgia,serif;color:#68122B;font-size:28px;margin:0 0 24px">AERÍ</p>
    <h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;margin:0 0 8px">Gracias por tu compra${nombre ? `, ${esc(nombre)}` : ""}</h1>
    <p style="margin:0 0 24px;color:#444">Tu pago fue aprobado. Te vamos a escribir para coordinar el envío.</p>

    <p style="margin:0 0 6px;font-size:13px;color:#666">Pedido ${esc(pedido)}</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px">
      ${rows}
      <tr><td style="padding-top:12px;font-weight:bold">Total</td><td style="padding-top:12px;text-align:right;font-weight:bold">${money(total)}</td></tr>
      <tr><td colspan="2" style="padding-top:4px;font-size:13px;color:#666">Envío incluido</td></tr>
    </table>

    ${direccion ? `<p style="margin:24px 0 4px;font-size:13px;color:#666">Enviamos a</p><p style="margin:0">${esc(direccion)}</p>` : ""}

    <p style="margin:32px 0 0;font-size:13px;color:#666">¿Alguna consulta? Respondé este mail y te contestamos.</p>
  </div>`;

  const text = [
    subject, "",
    `Gracias por tu compra${nombre ? `, ${nombre}` : ""}. Tu pago fue aprobado. Te vamos a escribir para coordinar el envío.`, "",
    ...products.map(pr => `${pr.quantity} x ${pr.name || pr.description} — ${money(pr.unit_price)}`),
    `Total: ${money(total)} (envío incluido)`,
    direccion ? `\nEnviamos a: ${direccion}` : "",
    "\n¿Alguna consulta? Respondé este mail.",
  ].join("\n");

  return { to: envio.email || buyer.user_email, subject, html, text };
}

let transporter;
export async function sendCustomerEmail(payment, opts) {
  if (!gmailConfigured()) throw new Error("Faltan AERI_EMAIL o GMAIL_APP_PASSWORD");
  const { to, subject, html, text } = buildCustomerEmail(payment, opts);
  if (!to) throw new Error("El pago no tiene email del comprador");
  transporter ||= nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.AERI_EMAIL.trim(), pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, "") },
  });
  await transporter.sendMail({ from: `"AERÍ" <${process.env.AERI_EMAIL.trim()}>`, to, subject, html, text });
}
