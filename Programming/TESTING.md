# TEAM-07 — kiểm thử và bộ nộp Lab10

Tài liệu này mô tả bộ nộp Lab 10 và cách chạy lại kiểm thử. Git/GitHub do người dùng tự xử lý.

<a id="kiem-tra-s01"></a>

## Nghiệm thu S01 theo quan hệ UC03 «extend» UC02

Các ca dưới đây mô tả luồng giao diện theo SRS §3.2–3.3. Các test `S01` và `F04` trong `tests/browser/uc01-07.spec.cjs` kiểm tra luồng trên Angular bằng Playwright với phản hồi API giả lập. Các ca CAT trong Test Plan Lab 10 kiểm tra riêng cách backend xử lý truy vấn danh mục.

| Ca | Thao tác | Kết quả mong đợi |
|---|---|---|
| S01-01 | Mở `/` và đổi trang khi chưa tìm. | UC01 hiển thị danh mục. Bộ lọc giá và loại chưa khả dụng, kể cả trên mobile. |
| S01-02 | Nhập từ khóa rồi chờ, sau đó bấm Tìm. | Chỉ khi UC02 hiển thị kết quả mới có thể chọn bộ lọc. Khách có thể xem chi tiết ngay. |
| S01-03 | Để trống ô từ khóa và bấm Tìm. | AIMS tìm toàn danh mục đang bán. Khi có kết quả, khách được lọc. |
| S01-04 | Tìm từ khóa có hơn 20 kết quả, sắp xếp và sang trang 2. Chọn loại và khoảng giá. | AIMS giữ từ khóa và thứ tự, áp dụng cả hai điều kiện trên toàn bộ kết quả rồi hiện trang 1 và tổng mới. |
| S01-05 | Bỏ một tiêu chí rồi bấm Bỏ lọc. | Lần đầu giữ tiêu chí còn lại. Bỏ lọc khôi phục trang 1 của lượt tìm gốc với cùng thứ tự. |
| S01-06 | Chọn điều kiện làm kết quả rỗng. | Có thông báo và thao tác đổi hoặc bỏ lọc. Từ khóa gốc vẫn còn. |
| S01-07 | Tìm từ khóa mới từ kết quả đã lọc, sau đó dùng Back và tải lại. | Lượt tìm mới bắt đầu ở trang 1, bỏ bộ lọc cũ. Back và tải lại khôi phục đúng trạng thái của lượt tìm tương ứng. |
| S01-08 | Mở liên kết chỉ có giá hoặc loại khi chưa có lượt tìm. | AIMS yêu cầu tìm trước khi áp dụng bộ lọc. Các lối tắt danh mục trên S01 cũng tuân theo điều kiện này. |

## Bộ nộp Lab 10 và cách chạy kiểm thử

`UnitTesting/` chỉ chứa đúng các file nộp:

```text
UnitTesting/
├── TestPlan/
│   ├── TEAM-07TestPlan-UnitTest-Ver1.0.xlsx
│   └── TEAM-07TestPlan-UnitTest-Ver1.0.pdf
└── Images/
    ├── ProductDetail.png
    ├── ProductSearch.png
    ├── ProductCUD.png
    ├── VietQR.png
    ├── PayPal.png
    └── PlaceOrder.png
```

Test Plan giữ8 worksheets chính thức,120 actual methods,9 trường bắt buộc và matrix UC01–UC23. Node top-level `test()` ghi suites=0; tên nhóm dưới đây là logical reporting suites.

| Thành viên / MSSV | UC chính | Main unit thực tế | Logical suite / cases |
|---|---|---|---|
| Đỗ Văn Tài /20230062 | UC02,UC04 | ProductCatalogController.searchProducts/getProductDetails | ProductSearch5; ProductDetail6 |
| Vũ Tuấn Minh /20230053 | UC11 | ProductManagementController.addProduct/updateProduct/removeProducts | ProductCUD22 |
| Trần Hoài Nam /20230054 | UC09 | VietQRPaymentService.generateQRCode; VietQRCallbackService.transactionSync | VietQR22 |
| Ngô Vũ Minh /20230084 | UC10,UC18 | PayPalPaymentService.createOrder/captureOrder/refundCapture | PayPal15 |
| Dương Thanh Minh /20230047 | UC08 | PlaceOrderController.calculateDeliveryFee/prepareInvoice; AIMSPaymentService.recordSuccessIfNew | PlaceOrder33 |

Bảng dùng tên lớp hiện tại. Test Plan Lab 10 đã nộp (XLSX/PDF/ảnh) giữ tên lúc nộp: `Catalog` nay là `ProductCatalogController`, `ProductManager` là `ProductManagementController`, `Checkout` là `PlaceOrderController`, `OrderFinalizer` gộp vào `AIMSPaymentService`/`PlaceOrderController`. Số cases trong bảng cũng là số lúc nộp Lab 10.

17 cases còn lại: Cart, StaffAccess, Administration, OrderReview, Notifications. Phân công là trách nhiệm test/review, không phải bằng chứng Git authorship. UC08 mock payment application; UC09/10 test provider logic riêng với transport doubles.

Source test: `apps/api/test/*.test.cjs` (node:test, gọi compiled TypeScript). Integration riêng tại `apps/api/e2e/`; Playwright tại `tests/browser/`. Không có Java/JUnit layout hoặc duplicate test implementation trong UnitTesting.

EP, BVA, Decision Table và Use Case-based Testing được ghi trong comments ngay trên test/parameter loop và Notes. Boundary examples: price59999/60000/120000/120001; delete10/11 và daily20/21; subtotal200000/200001; quote expiry boundary. Không đo C0/C1 nên không báo coverage %.

35/120 cases characterization. Genuine behavioral RED có Catalog sections/search, phone/service validation, money overflow, cart/held stock và capture/refund recovery. Các modules mới có initial MODULE_NOT_FOUND RED, không gọi đó là từng assertion đã fail. [TDD phase mapping và giới hạn](tests/evidence/TDD/README.md); raw32 logs giữ nguyên bytes cùng SHA256. Historical paths trong raw logs không bị sửa để làm đẹp bằng chứng.

**Hiện tại (30/12/2026):** 168/168 Unit API, 6/6 Unit web, 46/46 integration PostgreSQL, 4/4 trình duyệt và 3/3 trình duyệt có thanh toán (`npm run test:ui:payments`, dùng hai sandbox local); lint và build không lỗi.

Lượt kiểm chứng lưu khi nộp Lab 10:120/120 Unit,25/25 integration,4/4 browser; build/typecheck exit0. Unit fetch/TCP bị chặn. Integration/UI dùng schemas tạm, disable real adapters/email worker. Angular có qrcode CommonJS warning. Không cộng149 thành “149 Unit Tests”. Các UCs chưa có direct unit evidence vẫn để0 trong matrix.

Tái lập tại `Programming/`:

```powershell
npm run build
npm run typecheck
npm run test:evidence
npm run test:integration:evidence
npm run db:validate
npm run test:ui:isolated
```

Logs/data/report HTML: `tests/evidence/`; screenshots và Test Plan vẫn ở `../UnitTesting/`. `record-tests.cjs` ghi actual results và source SHA256, không cần gọi Git. Schema validation output: `database/schema/` (8 migrations apply twice + seed trong schema tạm; không thay public development rows).

Ảnh là Chrome screenshots của execution reports sinh từ actual node:test JSON/TAP, không giả terminal output. HTML nguồn ở `tests/evidence/reports/`. Không có real gateway/email trong các kết quả mock.

Giới hạn: cần merchant Sandbox credentials, trusted USD quote và callback HTTPS/SMTP để acceptance thật; không có tỷ giá mặc định. Sau lỗi thêm giỏ do thiếu StockReservation, database local đã được sao lưu và áp dụng migrations003–006, không reset/seed lại. Live API đã xác minh add-cart201 và remove200 bằng session QA riêng.6 legacy DVD formats vẫn cần xác minh thực tế. Shipping partial0.5kg/VAT rounding/promotion threshold là inherited assumptions đã ghi trong Test Plan. `DetailedDesign/` đã được cập nhật theo source ngày 30/12/2026.
