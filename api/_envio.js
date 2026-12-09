// Datos de envío firmados.
// Nave no devuelve la dirección del comprador cuando consultamos el pago, así que al crear
// el pedido firmamos los datos de envío (HMAC) y se los damos al navegador. La página de
// gracias los devuelve al confirmar el pago y el servidor verifica la firma antes de usarlos
// en los mails, así nadie puede cambiar la dirección de un pedido ajeno.
import crypto from "node:crypto";
import { env } from "./_nave.js";

const key = () => env("ENVIO_SECRET") || env("NAVE_CLIENT_SECRET");
const b64 = buf => Buffer.from(buf).toString("base64url");
const sign = data => crypto.createHmac("sha256", key()).update(data).digest();

export function signEnvio(datos) {
  const body = b64(JSON.stringify(datos));
  return `${body}.${b64(sign(body))}`;
}

// Devuelve los datos si la firma es válida y corresponden a ese pedido; si no, null.
export function verifyEnvio(token, pedido) {
  if (typeof token !== "string" || !key()) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = sign(body);
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const datos = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return datos && datos.pedido === pedido ? datos : null;
  } catch {
    return null;
  }
}

export const envioDireccion = e =>
  e ? [[e.calle, e.piso].filter(Boolean).join(" "), e.ciudad, e.provincia, e.cp && `CP ${e.cp}`].filter(Boolean).join(", ") : "";
