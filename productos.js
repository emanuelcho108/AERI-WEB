// Catálogo de AERÍ. Lo usan la tienda (navegador) y el servidor de pagos (api/).
// El servidor cobra SIEMPRE el precio de esta lista, nunca el que manda el navegador.
// price = precio en pesos argentinos (ARS). was = precio anterior tachado (opcional).
export const products = [
  { id: "akira", name: "Akira", rating: "4,87", count: 189, price: 275, was: 360, badge: true, bg: "e9e6e1/9a948c" },
  { id: "hana", name: "Hana", rating: "4,88", count: 219, price: 275, was: 359, badge: true, colours: 2, bg: "8a7a6c/c4b6a8" },
  { id: "maia", name: "Maia", rating: "4,8", count: 226, price: 175, badge: true, colours: 8, bg: "a8a29a/d8d2ca" },
  { id: "tomo", name: "Tomo", rating: "4,89", count: 209, price: 239, was: 275, badge: true, colours: 2, bg: "b39a78/dccbb0" },
  { id: "miru", name: "Miru", rating: "4,92", count: 159, price: 59, was: 147, colours: 5, bg: "4a4540/8f8780" },
  { id: "pillow-negro", name: "Pillow Negro", rating: "4,87", count: 86, price: 282, was: 369, bg: "e8e6e3/a7a39d" },
  { id: "kura", name: "Kura", rating: "4,55", count: 29, price: 129, colours: 3, bg: "8e8a83/c8c2b8" },
  { id: "noku", name: "Noku", rating: "4,88", count: 112, price: 89, was: 149, colours: 6, bg: "ffffff/b07850" },
];

export const findProduct = id => products.find(p => p.id === id);

export const imageFor = (p, w = 600, h = 750) =>
  `https://placehold.co/${w}x${h}/${p.bg}?text=${encodeURIComponent(p.name)}`;

export const formatPrice = n =>
  "$" + Number(n).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
