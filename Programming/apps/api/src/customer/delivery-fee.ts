export interface PricedLine { unitPriceExVAT: number; quantity: number; weight: number }
export interface DeliveryFee { baseDeliveryFee: number; shippingPromotion: number; deliveryFee: number }
export interface InvoiceTotals extends DeliveryFee {
  subtotalExVAT: number; vatAmount: number; subtotalIncVAT: number; weight: number; totalAmount: number;
}

/** Một vùng giao hàng: giá cho khối lượng đầu, sau đó mỗi 0,5 kg cộng thêm ADDITIONAL_FEE. */
interface ShippingZone { cities?: readonly string[]; initialWeightKg: number; initialFee: number }
/** Thêm vùng mới thì thêm một dòng trước dòng cuối; dòng cuối áp dụng cho mọi nơi còn lại. */
const SHIPPING_ZONES: readonly ShippingZone[] = [
  { cities: ['hanoi', 'hochiminh', 'tphochiminh', 'hcm', 'tphcm'], initialWeightKg: 3, initialFee: 22_500 },
  { initialWeightKg: 1.5, initialFee: 40_000 },
];
const ADDITIONAL_FEE = 3_500, ADDITIONAL_STEP_KG = 0.5;
const FREE_SHIPPING_THRESHOLD = 200_000; // Q7: strictly greater than, before VAT.
const MAX_SHIPPING_SUPPORT = 25_000;

function zoneOf(province: string): ShippingZone {
  const city = province.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[.\s]/g, '');
  return SHIPPING_ZONES.find(zone => !zone.cities || zone.cities.includes(city))!;
}
/** Khối lượng tính phí của một dòng hàng. Đổi cách tính (ví dụ theo độ cồng kềnh dài x rộng x cao / 6000) chỉ sửa hàm này. */
const chargeableWeight = (line: PricedLine) => line.weight * line.quantity;

/**
 * Activity PlaceOrderController_calculateDeliveryFee (Lab 06, OTH-09..13): first 3 kg (metropolitan)
 * or 1.5 kg (other) at a flat price, each started 0.5 kg after that +3,500 VND; support min(fee, 25,000)
 * when subtotal before VAT > 200,000.
 *
 * Lab 11 - Coupling: Data (tổng khối lượng, tỉnh, tạm tính). Cohesion: Functional.
 */
/**
 * Lab 12 - Design Principles (SOLID) · PIC: Dương Thanh Minh (UC08)
 *
 * [SRP] Đạt. Hàm thuần, chỉ tính phí theo khối lượng, tỉnh và tạm tính.
 * [OCP-04] ĐÃ SỬA. Vùng giao hàng là dữ liệu trong SHIPPING_ZONES nên thêm vùng không phải sửa công thức. Không dùng Strategy vì
 *   các vùng chỉ khác nhau về số liệu, không khác về thuật toán.
 */
export function calculateDeliveryFee(weight: number, province: string, subtotalExVAT: number): DeliveryFee {
  if (!Number.isFinite(weight) || weight <= 0) throw new Error('Tổng khối lượng không hợp lệ.');
  const zone = zoneOf(province), extraSteps = Math.max(0, Math.ceil((weight - zone.initialWeightKg - 1e-9) / ADDITIONAL_STEP_KG));
  const baseDeliveryFee = zone.initialFee + extraSteps * ADDITIONAL_FEE;
  if (!Number.isSafeInteger(baseDeliveryFee)) throw new Error('Phí giao hàng vượt giới hạn số nguyên an toàn.');
  const shippingPromotion = subtotalExVAT > FREE_SHIPPING_THRESHOLD ? Math.min(baseDeliveryFee, MAX_SHIPPING_SUPPORT) : 0;
  return { baseDeliveryFee, shippingPromotion, deliveryFee: baseDeliveryFee - shippingPromotion };
}

/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling - Data. Nhận đúng giá chưa VAT, số lượng, khối lượng từng dòng và tỉnh giao hàng.
 *
 * Cohesion - Sequential. Kiểm tra dòng → tạm tính → VAT → phí giao hàng → tổng; đầu ra bước trước
 * là đầu vào bước sau. Tính phí giao hàng là hàm riêng (functional) để tái sử dụng và kiểm thử.
 */
export function calculateInvoiceTotals(lines: PricedLine[], province: string): InvoiceTotals {
  if (!lines.length) throw new Error('Giỏ hàng trống.');
  for (const line of lines) {
    if (!Number.isSafeInteger(line.unitPriceExVAT) || line.unitPriceExVAT < 0 || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isFinite(line.weight) || line.weight <= 0) throw new Error('Dữ liệu giá, số lượng hoặc khối lượng không hợp lệ.');
  }
  const subtotalExVAT = lines.reduce((sum, line) => sum + line.unitPriceExVAT * line.quantity, 0);
  if (!Number.isSafeInteger(subtotalExVAT) || subtotalExVAT > 1_000_000_000_000) throw new Error('Giá trị giỏ hàng vượt giới hạn.');
  // Monetary arithmetic is integer VND; VAT rounds half up to the nearest dong.
  const vatAmount = Math.round(subtotalExVAT / 10);
  const weight = lines.reduce((sum, line) => sum + chargeableWeight(line), 0);
  const fee = calculateDeliveryFee(weight, province, subtotalExVAT);
  const totalAmount = subtotalExVAT + vatAmount + fee.deliveryFee;
  if (!Number.isSafeInteger(totalAmount)) throw new Error('Tổng phí vượt giới hạn số nguyên an toàn.');
  return { subtotalExVAT, vatAmount, subtotalIncVAT: subtotalExVAT + vatAmount, weight, ...fee, totalAmount };
}
