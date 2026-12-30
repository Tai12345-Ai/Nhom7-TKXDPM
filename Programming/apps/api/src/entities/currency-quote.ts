/** Tỷ giá VND/USD kèm nguồn và thời hạn. Kiểu dữ liệu dùng chung của cấu hình (infrastructure) và thanh toán (payments). */
export interface CurrencyQuote { vndPerUsd: string; source: string; quotedAt: number; expiresAt: number }
