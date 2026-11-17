# AIMS — Angular + NestJS + PostgreSQL

TypeScript 5.9, Angular 21, NestJS 11, PostgreSQL; test runner thực tế là `node:test`.

## Chạy local

Node.js 24, npm 11 và Docker Desktop. Tại `Programming/`:

```powershell
npm ci
# Chỉ copy khi chưa có .env; giữ cấu hình riêng đang dùng.
Copy-Item .env.example .env
npm run db:up
npm run db:backup
npm run db:setup
npm run dev
```

`db:setup` áp dụng migrations theo checksum và seed idempotent. Kiểm tra backup và dữ liệu legacy trước khi nâng database đang dùng. Database local đã được nâng đủ migrations001–006 sau khi sao lưu để khắc phục lỗi thiếu StockReservation; không reset hoặc seed lại trong lần sửa này. `npm run setup` hỗ trợ dependencies trên SSD qua junction khi repo trên USB. Docker/backup: [docker/README.md](docker/README.md).

Frontend http://localhost:4200; API http://127.0.0.1:3000/api. VietQR **`POST /bank/api/transaction-sync`** nằm ngoài global `/api` prefix; token AIMS cấp tại `POST /api/token_generate`. Cấu hình chính xác URL với VietQR trong Sandbox acceptance.

Khi `NODE_ENV=development`, `localhost` và `127.0.0.1` được chấp nhận cùng protocol/port của `APP_ORIGIN`, để thêm giỏ hoạt động với cả hai URL local. Port khác vẫn bị chặn. Production chỉ chấp nhận `APP_ORIGIN` được cấu hình; nếu đổi port frontend, cập nhật `.env` và restart API.

## Chức năng

- Catalog 20 sản phẩm ngẫu nhiên theo phiên, search literal title/category, lọc giá, bốn loại và nhiều authors/artists.
- Cart dùng cookie phiên ngẫu nhiên và token hash; checkout kiểm tra stock, delivery/email/phone, lưu invoice snapshots, cart version và idempotency key.
- `AIMSPaymentService` điều phối application; `IPaymentQRCode`/`ICardPayment` tách adapters VietQR/PayPal. Giữ stock trước khi expose payment. Verified payment lưu atomically với Paid invoice, Pending Processing order, stock deduction, xóa đúng purchased quantities và invoice-email outbox. Finalization lỗi giữ financial evidence để reconciliation.
- Product Manager: CUD một sản phẩm, delete tối đa 10/request và 20/ngày; zero-stock physical delete hoặc deactivate; stock reason/history; pending orders, approve/reject và full PayPal refund outbox.
- Staff/Admin: scrypt, session hash, role checks/lockout; account/role/email management; self password change và one-time reset. Thay đổi nhạy cảm có audit và notification outbox.

Rounding shipping phần 0.5kg, VAT-to-dong và ngưỡng trợ phí trước VAT giữ implementation assumptions kế thừa; cần chủ nghiệp vụ xác nhận.

## Payment/email configuration

Điền `.env` theo `.env.example`; không commit secrets. Thiếu credentials thì method bị disable. `CONFIGURED_UNVERIFIED` chỉ xác nhận cấu hình, không chứng minh Sandbox end-to-end.

VietQR dùng `dev.vietqr.org`; callback credentials độc lập outbound credentials, signing key >=32 bytes. Test callback chỉ bật khi flag=true và không phải production. Response của lệnh test không được xem là Paid; chỉ authenticated Transaction Sync qua validation mới được nhận.

PayPal dùng Sandbox OAuth, create/approve/capture, full refund theo **capture ID**. Adapter này chọn USD; invoice VND cần quote có source, rate VND/USD, quoted-at và expiry. Không có tỷ giá mặc định. Customer thấy USD và nguồn quote trước approval.

SMTP cần host/from và credentials phù hợp. Worker mặc định tắt; cấu hình xong mới chạy `npm run worker:once` hoặc bật `OUTBOX_AUTO_DELIVERY=true`. Worker có thể gửi email/refund thật. Email at-least-once, không bảo đảm exactly-once. Refund UNKNOWN không phát lại lệnh; có refund ID thì chỉ GET reconcile. Capture crash giữ lease local 60s rồi GET order, không blind capture lần hai. UNKNOWN giữ reservation, không tự bịa expiry của QR/hold.

Admin đầu tiên: cấp `AIMS_ADMIN_EMAIL` và `AIMS_ADMIN_PASSWORD` trong môi trường operator rồi `npm run staff:bootstrap`. Không có account/password mặc định. UI `/staff`. Đợt remediation không tạo account thật, gửi real email hoặc gọi payment thật.

## Kiểm chứng

```powershell
npm run build
npm run typecheck
npm run test:evidence
npm run test:integration:evidence
npm run db:validate
npm run test:ui:isolated
```

Unit Tests chặn fetch/TCP, dùng doubles; log/kết quả tại `tests/evidence/`. Integration dùng PostgreSQL schemas tạm. UI isolated tự dựng API/web, synthetic staff trong schema tạm và disable real adapters/email worker. Hai loại này được báo cáo riêng. `test:ui` dùng app đang chạy vẫn được giữ; ưu tiên `test:ui:isolated` để tránh đổi dữ liệu development.

Không có lint script; không có coverage/performance benchmark. Angular build có CommonJS warning từ thư viện QR.

Xem [Testing/TDD và phân công](TESTING.md). `../UnitTesting/` chỉ chứa TestPlan XLSX/PDF và6 ảnh nộp Lab10. Script tái sinh/kiểm tra nằm ở `scripts/unit-testing/`; snapshot schema đã validate ở `database/schema/`. Các tài liệu ngoài Programming/ và UnitTesting/ được giữ nguyên theo phạm vi hiện tại.

## Sandbox acceptance chưa chạy

1. Cấp merchant Sandbox credentials, quote thật và HTTPS callback routing; kiểm tra token/QR theo tài khoản được cấp.
2. Sandbox payer approve/capture; đối chiếu order ID, capture ID, quote và invoice/order/cart/stock.
3. Replay callback, wrong amount/account/reference, pending và network interruption; kiểm tra reconciliation thay vì tự chuyển UNKNOWN thành Failed.
4. Reject PayPal-paid order, kiểm tra full refund đúng capture, GET refund status và SMTP test inbox.
5. Lưu provider IDs/logs đã redacted, không commit PII/secrets. Mock tests pass không thay thế acceptance thật.
