// Pedidos pendientes y avisos de venta, guardados en Vercel Blob (store privado "aeri-pedidos").
//
// - Al crear el pedido se guarda en pendientes.json con su intención de pago y los datos de envío.
// - Cualquier camino que detecte el pago aprobado (página de gracias, webhook de Nave o la
//   revisión automática cada ~10 min) llama a notificarPago(). Antes de cada mail se "reclama"
//   un archivo avisos/<pedido>-<destino>: solo el primero lo logra, así nunca sale un mail dos veces.
// - Cuando ambos mails salieron, el pedido se saca de pendientes.json.
//
// Se usa un único archivo de pendientes (y no un archivo por pedido + list()) para gastar
// la menor cantidad de operaciones del plan gratuito.
import { del, get, head, put } from "@vercel/blob";
import { getPayment, getPaymentRequest, naveEnv } from "./_nave.js";
import { sendSaleEmail } from "./_email.js";
import { gmailConfigured, sendCustomerEmail } from "./_gmail.js";
import { verifyEnvio } from "./_envio.js";

const INDEX = "pendientes.json";
const HOUR = 60 * 60 * 1000;
const SIN_PAGO_MAX = 3 * HOUR;   // la intención de pago vence a los 50 min; damos margen
const AVISO_MAX = 24 * HOUR;     // no avisar ventas de hace más de un día

export const blobConfigured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

async function readIndex() {
  const r = await get(INDEX, { access: "private", useCache: false });
  if (!r || r.statusCode !== 200) return { data: {}, etag: null };
  try {
    return { data: JSON.parse(await new Response(r.stream).text()) || {}, etag: r.blob.etag };
  } catch {
    return { data: {}, etag: r.blob.etag };
  }
}

// Modifica pendientes.json sin pisar cambios simultáneos (escritura condicional por ETag).
async function updateIndex(change) {
  for (let intento = 0; intento < 5; intento++) {
    const { data, etag } = await readIndex();
    if (change(data) === false) return data;
    try {
      await put(INDEX, JSON.stringify(data), {
        access: "private", contentType: "application/json", addRandomSuffix: false,
        ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
      });
      return data;
    } catch (err) {
      if (intento === 4) throw err;
      await new Promise(r => setTimeout(r, 150 + Math.random() * 300));
    }
  }
}

export const listarPendientes = async () => (await readIndex()).data;

export function guardarPendiente(pedido, datos) {
  return updateIndex(d => { d[pedido] = datos; });
}

export function quitarPendiente(pedido) {
  return updateIndex(d => {
    if (!(pedido in d)) return false;
    delete d[pedido];
  });
}

// Crea el archivo solo si no existe. true = lo reclamamos nosotros.
async function reclamar(clave) {
  const path = `avisos/${clave}`;
  try {
    await put(path, new Date().toISOString(), { access: "private", addRandomSuffix: false, allowOverwrite: false });
    return true;
  } catch (err) {
    const existe = await head(path).then(() => true, () => false);
    if (existe) return false;
    throw err;
  }
}
const liberar = clave => del(`avisos/${clave}`).catch(() => {});

async function avisoUnico(clave, enviar) {
  if (!(await reclamar(clave))) return "ya enviado";
  try {
    await enviar();
    return "enviado";
  } catch (err) {
    await liberar(clave); // para que se reintente en la próxima revisión
    throw err;
  }
}

// Manda los dos mails de un pago aprobado (una sola vez cada uno).
// envioToken: respaldo por si el pedido no quedó guardado (datos de envío firmados que trae la página de gracias).
export async function notificarPago(paymentId, { envioToken = null } = {}) {
  const payment = await getPayment(paymentId);
  if (payment?.status?.name !== "APPROVED") return { listo: false };
  const pedido = payment.external_payment_id;
  const when = Date.parse(payment.updated_date || payment.creation_date || "");
  if (!(Date.now() - when < AVISO_MAX)) {
    if (pedido) await quitarPendiente(pedido);
    return { listo: true };
  }

  const pendientes = await listarPendientes();
  payment.envio = pendientes[pedido]?.envio || verifyEnvio(envioToken, pedido);
  if (!payment.envio) console.warn("Pago sin datos de envío", { paymentId, pedido });

  const opts = { sandbox: naveEnv() === "sandbox" };
  const [aeri, cliente] = await Promise.allSettled([
    avisoUnico(`${pedido}-aeri`, () => sendSaleEmail(payment, opts)),
    avisoUnico(`${pedido}-cliente`, () =>
      gmailConfigured() ? sendCustomerEmail(payment, opts) : Promise.reject(new Error("Gmail no configurado"))),
  ]);
  if (aeri.status === "fulfilled") console.log("Aviso de venta:", aeri.value, { paymentId, pedido });
  else console.error("No se pudo mandar el aviso de venta", paymentId, aeri.reason);
  if (cliente.status === "fulfilled") console.log("Confirmación al cliente:", cliente.value, { paymentId, pedido });
  else console.error("No se pudo mandar la confirmación al cliente", paymentId, cliente.reason);

  const listo = aeri.status === "fulfilled" && cliente.status === "fulfilled";
  if (listo) await quitarPendiente(pedido);
  return { listo };
}

// Lee el estado de una intención de pago en Nave.
export async function estadoIntencion(prId) {
  const pr = await getPaymentRequest(prId);
  const payments = pr?.payment_attempts?.payments || [];
  const approved = payments.find(p => p.status === "APPROVED");
  if (approved) return { estado: "aprobado", paymentId: approved.payment_id };
  if (payments.length && payments[payments.length - 1].status === "REJECTED") return { estado: "rechazado" };
  return { estado: "pendiente" };
}

// Revisión automática: busca pagos aprobados que no se avisaron y limpia pedidos abandonados.
export async function revisarPendientes() {
  const pendientes = await listarPendientes();
  const resumen = { revisados: 0, avisados: 0, vencidos: 0, errores: 0 };
  for (const [pedido, datos] of Object.entries(pendientes)) {
    resumen.revisados++;
    try {
      const { estado, paymentId } = await estadoIntencion(datos.pr);
      if (estado === "aprobado") {
        const { listo } = await notificarPago(paymentId);
        if (listo) resumen.avisados++;
      } else if (Date.now() - Date.parse(datos.creado) > SIN_PAGO_MAX) {
        await quitarPendiente(pedido);
        resumen.vencidos++;
      }
    } catch (err) {
      resumen.errores++;
      console.error("No se pudo revisar el pedido", pedido, err);
    }
  }
  return resumen;
}
