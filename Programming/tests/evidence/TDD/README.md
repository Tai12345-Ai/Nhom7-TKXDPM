# Bằng chứng Red → Green → Refactor

Origin regression bổ sung: `origin-red.tap` ghi lỗi thật403 thay vì201 khi POST từ `http://127.0.0.1:4200` với cấu hình localhost. GREEN: `../integration.tap`, test session ownership/validation/stock limits kiểm cả hai loopback origins, reject port/host khác và production không mở alias. `origin-unit-regression.txt` là regression toàn bộ Unit Tests sau sửa; không phải TAP. Initial32-log manifest bên dưới vẫn mô tả các logs lịch sử, không bao gồm ba bằng chứng bổ sung này.

Các file `.txt` là byte copy của output thực thi trong quá trình sửa, không dựng lại RED bằng cách sửa source ngược. `manifest.json` ghi SHA256, encoding, failure lines và totals trích từ log. PowerShell Tee-Object ghi UTF-16LE BOM; mở đúng encoding. Log gồm Node spec reporter (`✔`/`✖`), không phải tất cả đều TAP. Kết quả cuối có TAP UTF-8 tại `../unit.tap` và `../integration.tap`.

| Behavior / unit | RED gốc | GREEN / regression | Phân loại |
|---|---|---|---|
| Phone separator và service validation, Checkout.quote | tdd-delivery-red.txt | tdd-delivery-green.txt | Hai assertion failures thật: DEL-V5, DEL-S1 |
| Newspaper sections và literal search, Catalog | tdd-catalog-red.txt | tdd-catalog-green.txt | Hai assertion failures thật: DET-SEC, CAT-05 |
| VietQR và PayPal adapters | tdd-payments-red.txt | tdd-payments-green.txt | Modules mới chưa tồn tại: MODULE_NOT_FOUND; không giả định từng provider assertion đã chạy RED |
| ProductManager CUD/limits | tdd-products-red.txt | tdd-products-green.txt | Module mới chưa tồn tại; sau GREEN thêm regression cho held stock |
| Callback/finalizer / UC08 | tdd-orders-callback-red.txt | tdd-orders-callback-green-2.txt | Có module-missing RED; lần green đầu vẫn fail do assertion/error shape, giữ nguyên tdd-orders-callback-green.txt |
| Payment persistence orchestration | tdd-payment-persistence-red.txt | tdd-payment-persistence-green.txt | Integration cycle riêng; module mới chưa tồn tại |
| Required/optional fields, history FK | tdd-schema-red.txt | tdd-schema-green.txt | PostgreSQL constraint failures thật; integration, không tính Unit Tests |
| Explicit USD quote | tdd-currency-red.txt | tdd-currency-green.txt | Module mới chưa tồn tại |
| Unsupported location, staff passwords/auth | tdd-auth-locations-red.txt | tdd-auth-locations-green.txt | DEL-LOC assertion + auth module-missing |
| Review/admin/notification units | tdd-review-notifications-red.txt | tdd-review-notifications-green.txt | Modules mới chưa tồn tại |
| Cart validation và held stock | tdd-cart-reservations-red.txt | tdd-stock-held-green.txt; ../unit.tap | CART-0/-1/1.5/NaN/HELD failures thật |
| Manual stock cannot consume hold | tdd-stock-held-red.txt | tdd-stock-held-green.txt | CUD-HELD failure thật |
| Overflow và malformed stored money | tdd-money-stability-red.txt | tdd-money-stability-green.txt | MONEY-OVERFLOW và MONEY-STORED failures thật |
| Unknown-before-refund, pending refund reconciliation | tdd-refund-recovery-red.txt | tdd-refund-unverified-green.txt | EMAIL-REFUND và PP-11 failures thật |
| Completed but mismatching capture, already captured | tdd-unverified-capture-red.txt | tdd-refund-unverified-green.txt | PP-05/06/07/12 failures thật; không ghi known failure khi tiền có thể đã bị trừ |
| Refund SQL parameter typing | regression phát hiện qua integration | tdd-refund-sql-green.txt | Bug tìm thấy trong regression; không gọi đây là test-first unit cycle |
| Capture crash lease | tdd-capture-lease-red.txt | ../integration.tap PAY-09 | Integration RED thiếu column trước migration006; GET-only recovery |
| Snapshot/live product identity | tdd-snapshot-identity-red.txt | ../integration.tap DB-07 | Integration RED vì DB chưa reject mismatch trước migration006 |

Refactor có thể kiểm tra trong source cuối: common provider HTTP/OAuth/error mapping, separate payment contracts/application orchestration, shared validation/totals helpers và outbox dispatch. Sau các đợt sửa/refactor đã chạy lại regression; raw logs thể hiện sự tăng dần số test. Không có commit lịch sử riêng cho từng micro-step, nên logs và hash không phải chứng minh độc lập thời gian tuyệt đối hoặc từng dòng production đều được viết test-first.

35/120 case được ghi rõ **characterization** trong Test Plan. Các case còn lại là TDD/regression liên quan các cycles trên, không phải tuyên bố có 85 assertion-level RED riêng. Đặc biệt module-missing RED có giá trị ghi nhận khởi đầu test-first nhưng yếu hơn behavioral RED; review cần đọc giới hạn này. Source test vẫn chỉ nằm ở `Programming/apps/api/test/`.

Rerun cuối: `cd Programming; npm run test:evidence`. Lệnh này ghi kết quả mới, không tái tạo RED cũ. Không gọi real payment APIs trong Unit Tests; fetch/TCP bị chặn bởi `scripts/no-unit-network.cjs`.
