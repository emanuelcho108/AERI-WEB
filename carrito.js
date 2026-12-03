// Carrito guardado en el navegador del cliente (localStorage).
import { findProduct } from "./productos.js";

const KEY = "aeri-carrito";
const MAX_QTY = 10;

const read = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(raw) ? raw.filter(i => findProduct(i.id) && i.qty > 0) : [];
  } catch (e) { return []; }
};
const write = items => {
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {}
  window.dispatchEvent(new CustomEvent("carrito:cambio"));
};

export const getCart = read;

export const addToCart = (id, qty = 1) => {
  const items = read();
  const item = items.find(i => i.id === id);
  if (item) item.qty = Math.min(MAX_QTY, item.qty + qty);
  else items.push({ id, qty: Math.min(MAX_QTY, qty) });
  write(items);
};

export const setQty = (id, qty) => {
  const items = read()
    .map(i => (i.id === id ? { ...i, qty: Math.min(MAX_QTY, qty) } : i))
    .filter(i => i.qty > 0);
  write(items);
};

export const clearCart = () => write([]);

export const cartCount = () => read().reduce((n, i) => n + i.qty, 0);

// Une el carrito con los datos del catálogo
export const cartLines = items =>
  items.map(i => ({ ...i, product: findProduct(i.id) })).filter(l => l.product);

export const cartTotal = lines => lines.reduce((t, l) => t + l.product.price * l.qty, 0);

export { MAX_QTY };
