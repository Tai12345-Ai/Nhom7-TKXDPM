/**
 * Kiểu dữ liệu phía client, ánh xạ 1-1 với entity trong PackageEntities và hợp đồng REST của
 * các boundary *Api phía server.
 *
 * Lab 11 - Cohesion Functional: chỉ khai báo cấu trúc dữ liệu, không có hành vi.
 * Lab 11 - Coupling Data: các lớp khác chỉ phụ thuộc vào các kiểu này, không phụ thuộc lẫn nhau.
 */

export type MediaCategory = 'BOOK' | 'CD' | 'DVD' | 'NEWSPAPER';
export type ProductStatus = 'AVAILABLE' | 'OUT_OF_STOCK' | 'DEACTIVATED';

/** MediaProduct (+ Book/CD/DVD/Newspaper qua details). */
export interface MediaProduct {
  productId: number;
  title: string;
  category: MediaCategory;
  description: string;
  currentPrice: number;
  originalValue: number;
  stockQuantity: number;
  status: ProductStatus;
  height: number;
  width: number;
  length: number;
  weight: number;
  barcode: string;
  authors?: string[];
  artists?: string[];
  sections?: string[];
  tracks?: Track[];
  details?: Record<string, string | number | null>;
}
export interface Track { title: string; length: number }

export interface CatalogCriteria {
  q?: string;
  category?: MediaCategory | '';
  minPrice?: number;
  maxPrice?: number;
  sort: CatalogSort;
  page: number;
  sample: string;
}
export type CatalogSort = 'random' | 'price-asc' | 'price-desc' | 'title';
export interface Page<T> { items: T[]; total?: number; page: number; pageSize: number }

/** Cart / CartItem. */
export interface CartItem extends MediaProduct {
  quantity: number;
  unitPriceExVAT: number;
  lineAmount: number;
  available: boolean;
  availableStockQuantity: number;
}
export interface Cart { items: CartItem[]; subtotalExVAT: number; totalQuantity: number; hasStockIssue: boolean }

/** DeliveryInfo. */
export interface DeliveryInfo {
  receiverName: string;
  phoneNumber: string;
  email: string;
  province: string;
  address: string;
  shippingInstructions: string;
}

/** Kết quả PlaceOrderController.calculateDeliveryFee. */
export interface InvoiceTotals {
  subtotalExVAT: number;
  vatAmount: number;
  subtotalIncVAT: number;
  baseDeliveryFee: number;
  shippingPromotion: number;
  deliveryFee: number;
  totalAmount: number;
  weight: number;
}

export type InvoiceStatus = 'PENDING' | 'PAID' | 'CANCELLED';
export type FinalizationState = 'NOT_STARTED' | 'QUEUED' | 'COMPLETED' | 'NEEDS_REVIEW';
export interface InvoiceItem { productId: number; title: string; quantity: number; unitPriceExVAT: number; lineAmount: number }
export interface Invoice {
  invoiceId: number;
  status: InvoiceStatus;
  finalizationState: FinalizationState;
  delivery: DeliveryInfo;
  totals: InvoiceTotals;
  items: InvoiceItem[];
}

export type Gateway = 'VIETQR' | 'PAYPAL';
export type AttemptState = 'INITIATING' | 'PENDING' | 'SUCCESS' | 'FAILED' | 'SUPERSEDED' | 'UNKNOWN' | 'EXPIRED';
export interface PaymentMethods {
  vietqr: { enabled: boolean; state: string };
  paypal: { enabled: boolean; state: string };
  sandboxTestCallback: boolean;
}
export interface PaymentAttempt {
  state: AttemptState;
  paymentReference: string;
  gateway: Gateway;
  providerOrderId?: string;
  approvalUrl?: string;
  qrCode?: string;
  content?: string;
  bankAccount?: string;
  amountVnd: number;
  providerAmount: string;
  currency: string;
  quoteSource: string;
  vndPerUnit: string;
  quotedAt: string;
}
export interface PaymentTransaction { providerTransactionId: string; content: string; transactionDateTime: string }
export interface PaymentStatus {
  state: AttemptState;
  invoiceStatus: InvoiceStatus;
  finalizationState: FinalizationState;
  attempt: PaymentAttempt | null;
  transaction: PaymentTransaction | null;
  order: { orderId: number; status: OrderStatus } | null;
  emailState: 'NOT_QUEUED' | 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';
}

/* ---------- Nhân viên ---------- */
export type RoleName = 'ADMIN' | 'PRODUCT_MANAGER';
export type AccountStatus = 'ACTIVE' | 'BLOCKED' | 'DEACTIVATED';
export interface StaffUser { userId: number; email: string; roleName: RoleName }
export interface UserAccount { userId: number; email: string; roleName: RoleName; status: AccountStatus }

/** Dữ liệu gửi lên ProductManagementController.addProduct/updateProduct. */
export interface ProductInput {
  title: string;
  category: MediaCategory;
  description: string;
  height: number;
  width: number;
  length: number;
  weight: number;
  barcode: string;
  originalValue: number;
  currentPrice: number;
  stockQuantity: number;
  details: Record<string, string | number>;
  authors?: string[];
  artists?: string[];
  tracks?: Track[];
  sections?: string[];
}

export interface ProductHistory {
  historyId: number;
  productIdSnapshot: number;
  userId: number;
  operationType: 'ADD' | 'EDIT' | 'DELETE' | 'DEACTIVATE' | string;
  changedAt: string;
  changeDetails: string | null;
}

export type OrderStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export interface OrderSummary {
  orderId: number;
  invoiceId: number;
  status: OrderStatus;
  createdAt: string;
  totalAmount: number | string;
  receiverName: string;
  province: string;
}
export interface OrderDetails extends OrderSummary {
  reviewedAt: string | null;
  rejectionReason: string | null;
  delivery: DeliveryInfo;
  items: { invoiceItemId: number; productId: number | null; productIdSnapshot: number; productTitleSnapshot: string; unitPriceExVAT: number | string; quantity: number; lineAmount: number | string }[];
  payment: { gateway: Gateway; providerTransactionId: string; amount: number | string; currency: string; providerAmount: string } | null;
  refund: { status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'UNKNOWN'; providerRefundId: string | null } | null;
}
