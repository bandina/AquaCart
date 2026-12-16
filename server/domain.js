import { minimum, productById, productPrice } from '../src/catalog.js';

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export function field(value, max, label, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max)
    fail(400, `Enter a valid ${label}.`);
  return value.trim();
}
export function addressData(input = {}) {
  const address = field(input.address, 350, 'delivery or service address', 8);
  const phone = field(input.phone, 10, '10-digit Indian mobile number');
  if (!/^[6-9]\d{9}$/.test(phone)) fail(400, 'Enter a 10-digit Indian mobile number.');
  const { lat, lng } = input;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    fail(400, 'Place a pin on the map.');
  return { address, phone, lat, lng };
}
export function quote(items, role) {
  if (!Array.isArray(items) || !items.length || items.length > 55) fail(400, 'Choose at least one product.');
  const seen = new Set();
  const lines = items.map(item => {
    const { id, quantity } = item || {};
    const product = productById.get(id);
    if (!product || seen.has(id) || !Number.isInteger(quantity) || quantity < minimum(role) || quantity > 100)
      fail(400, `Each product must have a quantity from ${minimum(role)} to 100.`);
    seen.add(id);
    const unitPrice = productPrice(product, role);
    return { id, name: product.name, quantity, unitPrice };
  });
  const amount = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity * 100, 0);
  if (amount > 50_000_000) fail(400, 'The checkout total exceeds ₹5,00,000. Split your order.');
  return { lines, amount };
}
export const orderTransitions = { paid: ['processing'], processing: ['shipped'], shipped: ['delivered'] };
export const serviceTransitions = { requested: ['scheduled','cancelled'], scheduled: ['completed','cancelled'] };
