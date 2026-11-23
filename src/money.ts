export interface PricedLine { unitPriceExVAT: number; quantity: number; weight: number }
export function calculateTotals(lines: PricedLine[], province: string) {
  if (!lines.length) throw new Error('Giỏ hàng trống.');
  for (const line of lines) {
    if (!Number.isSafeInteger(line.unitPriceExVAT) || line.unitPriceExVAT < 0 || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isFinite(line.weight) || line.weight <= 0) throw new Error('Dữ liệu giá, số lượng hoặc khối lượng không hợp lệ.');
  }
  const subtotalExVAT = lines.reduce((sum, line) => sum + line.unitPriceExVAT * line.quantity, 0);
  if (!Number.isSafeInteger(subtotalExVAT) || subtotalExVAT > 1_000_000_000_000) throw new Error('Giá trị giỏ hàng vượt giới hạn.');
  // Monetary arithmetic is integer VND; VAT rounds half up to the nearest dong.
  const vatAmount = Math.round(subtotalExVAT / 10);
  const weight = lines.reduce((sum, line) => sum + line.weight * line.quantity, 0);
  if (!Number.isFinite(weight) || weight <= 0) throw new Error('Tổng khối lượng không hợp lệ.');
  const city = province.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[.\s]/g, '');
  const metropolitan = ['hanoi', 'hochiminh', 'tphochiminh', 'hcm', 'tphcm'].includes(city);
  const initialWeight = metropolitan ? 3 : 1.5;
  const baseDeliveryFee = (metropolitan ? 22_500 : 40_000) + Math.max(0, Math.ceil((weight - initialWeight - 1e-9) / 0.5)) * 3_500;
  const shippingPromotion = subtotalExVAT > 200_000 ? Math.min(baseDeliveryFee, 25_000) : 0;
  const deliveryFee = baseDeliveryFee - shippingPromotion;
  if (!Number.isSafeInteger(baseDeliveryFee) || !Number.isSafeInteger(subtotalExVAT + vatAmount + deliveryFee)) throw new Error('Tổng phí vượt giới hạn số nguyên an toàn.');
  return { subtotalExVAT, vatAmount, subtotalIncVAT: subtotalExVAT + vatAmount, weight, baseDeliveryFee, shippingPromotion, deliveryFee, totalAmount: subtotalExVAT + vatAmount + deliveryFee };
}
export function money(value: string | number): number {
  if (typeof value === 'string' && !/^\d+(?:\.0+)?$/.test(value)) throw new Error('Invalid stored monetary amount');
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error('Invalid stored monetary amount');
  return result;
}
