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

`db:setup` áp dụng migrations 001–008 theo checksum rồi nạp dữ liệu mẫu (chạy lại không tạo trùng). Database đang có dữ liệu thật thì dùng `npm run db:backup` rồi `npm run db:migrate`: lệnh này chỉ nâng cấu trúc, không nạp sản phẩm mẫu. Cổng PostgreSQL trên máy lấy từ `AIMS_DB_PORT` trong `.env`, nếu không có thì lấy theo `DATABASE_URL`, mặc định 55432. Docker/backup: [docker/README.md](docker/README.md).

Frontend http://localhost:4200; API http://127.0.0.1:3000/api. VietQR **`POST /bank/api/transaction-sync`** nằm ngoài global `/api` prefix; token AIMS cấp tại `POST /api/token_generate`. Cấu hình chính xác URL với VietQR trong Sandbox acceptance.

Khi `NODE_ENV=development`, `localhost` và `127.0.0.1` được chấp nhận cùng protocol/port của `APP_ORIGIN`, để thêm giỏ hoạt động với cả hai URL local. Port khác vẫn bị chặn. API mặc định chỉ nghe ở 127.0.0.1; đặt `HOST=0.0.0.0` khi chạy trong container hoặc sau reverse proxy, và khai báo proxy ở `TRUSTED_PROXIES` để lấy đúng địa chỉ người dùng. Production chỉ chấp nhận `APP_ORIGIN` được cấu hình; nếu đổi port frontend, cập nhật `.env` và restart API.

## Chức năng

- Danh mục hiển thị tối đa 20 sản phẩm mỗi trang theo thứ tự ngẫu nhiên ổn định trong phiên. Khách tìm theo tên hoặc loại, chọn số lượng và thêm sản phẩm vào giỏ.
- Theo đặc tả S01, UC03 mở rộng UC02 khi kết quả tìm kiếm đang hiển thị. Khi lọc, giữ từ khóa và thứ tự rồi về trang 1. Khi bỏ lọc, giữ lượt tìm. [Các tình huống nghiệm thu S01](TESTING.md#kiem-tra-s01) mô tả cả trường hợp tìm với từ khóa trống.
- Giao diện lưu `mode=search` trên URL để phân biệt lượt tìm từ khóa trống với trang duyệt. Link tìm có từ khóa `q` vẫn mở được. Lối tắt danh mục bắt đầu UC02 theo tên loại. URL chỉ có loại hoặc giá vẫn mở danh mục và bỏ qua các điều kiện lọc. UC01–03 dùng chung `GET /api/products`.
- Cart dùng cookie phiên ngẫu nhiên và token hash; checkout kiểm tra stock, delivery/email/phone, lưu invoice snapshots, cart version và idempotency key.
- `AIMSPaymentService` điều phối application; `IPaymentQRCode`/`IPaymentCard` tách adapters VietQR/PayPal, `PaymentMethodStrategy` chọn cách khởi tạo theo cổng. Giữ stock trước khi expose payment. Verified payment lưu atomically với Paid invoice, Pending Processing order, stock deduction, xóa đúng purchased quantities và invoice-email outbox. Finalization lỗi giữ financial evidence để reconciliation.
- Mã QR và giao dịch PayPal giữ hàng 15 phút. Khách quay lại hóa đơn, đổi cổng hoặc hết giờ thì hàng được trả về kho. Tiền VietQR về muộn vẫn được nhận nếu kho còn đủ hàng, hóa đơn chưa trả và không có lượt thanh toán nào khác đang mở; ngược lại mở hồ sơ đối soát.
- Product Manager: CUD một sản phẩm, delete tối đa 10/request và 20/ngày; zero-stock physical delete hoặc deactivate; stock reason/history; bán lại sản phẩm đã ngừng; danh sách đơn theo trạng thái, approve/reject và full PayPal refund outbox. Hai người cùng sửa một sản phẩm thì người lưu sau được báo (`version`).
- Product Manager có màn hình **Đối soát thanh toán** (`/staff/reconciliation`): khoản tiền không tự chốt được thì tạo đơn, hoàn qua PayPal, ghi nhận đã chuyển khoản hoàn (đơn VietQR bị từ chối) hoặc khép hồ sơ kèm lý do.
- Staff/Admin: scrypt, session hash, role checks; khóa đăng nhập tạm theo từng thiết bị/địa chỉ (`LoginThrottle`) để người lạ không khóa được tài khoản nhân viên; account/role/email management; tài khoản mới bắt buộc đổi mật khẩu ban đầu; self password change và one-time reset. Thay đổi nhạy cảm có notification outbox và audit, xem tại `/staff/audit-log`.

Rounding shipping phần 0.5kg, VAT-to-dong và ngưỡng trợ phí trước VAT giữ implementation assumptions kế thừa; cần chủ nghiệp vụ xác nhận.

## Payment/email configuration

Điền `.env` theo `.env.example`; không commit secrets. Thiếu credentials thì method bị disable. `CONFIGURED_UNVERIFIED` chỉ xác nhận cấu hình, không chứng minh Sandbox end-to-end.

VietQR dùng `dev.vietqr.org`; callback credentials độc lập outbound credentials, signing key >=32 bytes. Test callback chỉ bật khi flag=true và không phải production. Response của lệnh test không được xem là Paid; chỉ authenticated Transaction Sync qua validation mới được nhận.

PayPal dùng Sandbox OAuth, create/approve/capture, full refund theo **capture ID**. Adapter này chọn USD; invoice VND cần quote có source, rate VND/USD, quoted-at và expiry. Không có tỷ giá mặc định. Customer thấy USD và nguồn quote trước approval.

SMTP cần host/from và credentials phù hợp. Worker gửi email mặc định tắt; cấu hình xong mới chạy `npm run worker:once` hoặc bật `OUTBOX_AUTO_DELIVERY=true`. Worker có thể gửi email/refund thật. Email at-least-once, không bảo đảm exactly-once; gửi lỗi thì thử lại thưa dần (1, 2, 4… tối đa 360 phút) và dừng ở trạng thái `ABANDONED` sau 12 lần.

Tác vụ nền `PAYMENT_RECONCILIATION` (mặc định bật, độc lập với worker email) trả hàng của lượt hết hạn, hỏi lại PayPal về lượt chưa rõ kết quả và thử lại hoàn tiền dở dang mỗi 30 giây. Refund luôn dùng lại cùng request ID nên không hoàn hai lần; đã có refund ID thì chỉ GET. Capture crash giữ lease 60s rồi GET order trước, chỉ gửi lại capture (cùng request ID) khi order còn APPROVED. Lượt UNKNOWN giữ hàng cho tới khi PayPal trả lời; quá 24 giờ thì mở hồ sơ đối soát cho Product Manager.

### Chạy thử không cần tài khoản merchant

```powershell
npm run sandbox:vietqr
npm run sandbox:paypal
```

Hai lệnh dựng cổng VietQR và PayPal giả lập trên máy, đọc cấu hình trong `.env`. Trỏ `VIETQR_API_BASE_URL` và `PAYPAL_API_BASE_URL` (kèm `PAYPAL_APPROVAL_HOST=localhost`) vào địa chỉ lệnh in ra. Muốn dùng PayPal Sandbox thật thì để trống hai biến PayPal này; tiền trong Sandbox là tiền ảo.

Admin đầu tiên: cấp `AIMS_ADMIN_EMAIL` và `AIMS_ADMIN_PASSWORD` trong môi trường operator rồi `npm run staff:bootstrap`. Không có account/password mặc định. UI `/staff`.

## Kiểm chứng

```powershell
npm run build
npm run lint
npm test
npm run test:web
npm run test:e2e
npm run test:ui:payments
```

Bộ lệnh trên không ghi vào repo; `.github/workflows/ci.yml` chạy cùng các bước này cho mỗi pull request. Bộ lệnh sau ghi lại bằng chứng trong `tests/evidence/` và `database/schema/`:

```powershell
npm run typecheck
npm run test:evidence
npm run test:integration:evidence
npm run db:validate
npm run test:ui:isolated
```

Unit Tests chặn fetch/TCP, dùng doubles; log/kết quả tại `tests/evidence/`. Integration dùng PostgreSQL schemas tạm. UI isolated tự dựng API/web, synthetic staff trong schema tạm và disable real adapters/email worker. Hai loại này được báo cáo riêng. `test:ui` dùng app đang chạy vẫn được giữ; ưu tiên `test:ui:isolated` để tránh đổi dữ liệu development.

`npm run lint` dùng chính trình biên dịch để bắt lỗi kiểu, biến và import thừa; không có coverage/performance benchmark. Angular build có CommonJS warning từ thư viện QR.

Xem [Testing/TDD và phân công](TESTING.md). `../UnitTesting/` chỉ chứa TestPlan XLSX/PDF và 6 ảnh nộp Lab 10. Snapshot schema đã validate ở `database/schema/`.

## Sandbox acceptance chưa chạy

1. Cấp merchant Sandbox credentials, quote thật và HTTPS callback routing; kiểm tra token/QR theo tài khoản được cấp.
2. Sandbox payer approve/capture; đối chiếu order ID, capture ID, quote và invoice/order/cart/stock.
3. Replay callback, wrong amount/account/reference, pending và network interruption; kiểm tra reconciliation thay vì tự chuyển UNKNOWN thành Failed.
4. Reject PayPal-paid order, kiểm tra full refund đúng capture, GET refund status và SMTP test inbox.
5. Lưu provider IDs/logs đã redacted, không commit PII/secrets. Mock tests pass không thay thế acceptance thật.
