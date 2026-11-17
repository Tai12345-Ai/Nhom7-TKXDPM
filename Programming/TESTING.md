# TEAM-07 — kiểm thử và bộ nộp Lab10

Phạm vi hiện tại: chỉ chỉnh `Programming/` và `UnitTesting/`. Các bổ sung của đợt remediation bên ngoài hai folder đã được đưa về baseline ban đầu `ca0c1b3`; thiết kế gốc được giữ nguyên. Git/GitHub do người dùng tự xử lý.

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
| Đỗ Văn Tài /20230062 | UC02,UC04 | Catalog.list/details | ProductSearch5; ProductDetail6 |
| Vũ Tuấn Minh /20230053 | UC11 | ProductManager.create/edit/deleteMany | ProductCUD22 |
| Trần Hoài Nam /20230054 | UC09 | VietQRPaymentService.generateQRCode; VietQRCallbackService.transactionSync | VietQR22 |
| Ngô Vũ Minh /20230084 | UC10,UC18 | PayPalPaymentService.createPayment/capturePayment/refundPayment | PayPal15 |
| Dương Thanh Minh /20230047 | UC08 | Checkout.quote/pay; OrderFinalizer.finalizePayment | PlaceOrder33 |

17 cases còn lại: Cart, StaffAccess, Administration, OrderReview, Notifications. Phân công là trách nhiệm test/review, không phải bằng chứng Git authorship. UC08 mock payment application; UC09/10 test provider logic riêng với transport doubles.

Source test: `apps/api/test/*.test.cjs` (node:test, gọi compiled TypeScript). Integration riêng tại `apps/api/e2e/`; Playwright tại `tests/browser/`. Không có Java/JUnit layout hoặc duplicate test implementation trong UnitTesting.

EP, BVA, Decision Table và Use Case-based Testing được ghi trong comments ngay trên test/parameter loop và Notes. Boundary examples: price59999/60000/120000/120001; delete10/11 và daily20/21; subtotal200000/200001; quote expiry boundary. Không đo C0/C1 nên không báo coverage %.

35/120 cases characterization. Genuine behavioral RED có Catalog sections/search, phone/service validation, money overflow, cart/held stock và capture/refund recovery. Các modules mới có initial MODULE_NOT_FOUND RED, không gọi đó là từng assertion đã fail. [TDD phase mapping và giới hạn](tests/evidence/TDD/README.md); raw32 logs giữ nguyên bytes cùng SHA256. Historical paths trong raw logs không bị sửa để làm đẹp bằng chứng.

Lượt kiểm chứng đã lưu:120/120 Unit,25/25 integration,4/4 browser; build/typecheck exit0. Unit fetch/TCP bị chặn. Integration/UI dùng schemas tạm, disable real adapters/email worker. Không có lint script; Angular có qrcode CommonJS warning. Không cộng149 thành “149 Unit Tests”. Các UCs chưa có direct unit evidence vẫn để0 trong matrix.

Tái lập tại `Programming/`:

```powershell
npm run build
npm run typecheck
npm run test:evidence
npm run test:integration:evidence
npm run db:validate
npm run test:ui:isolated
```

Logs/data/report HTML: `tests/evidence/`; screenshots và Test Plan vẫn ở `../UnitTesting/`. `record-tests.cjs` ghi actual results và source SHA256, không cần gọi Git. Schema validation output: `database/schema/` (6 migrations apply twice + seed trong schema tạm; không thay public development rows).

Tái sinh artifacts tại repository root:

```powershell
# ARTIFACT_MODULE_ROOT trỏ node_modules của artifact-tool runtime hiện có.
node Programming/scripts/unit-testing/build-test-plan.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File Programming/scripts/unit-testing/export-office.ps1 -Workbook UnitTesting/TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.xlsx -Pdf UnitTesting/TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.pdf -PreparePrintLayout -FillCover
node Programming/scripts/unit-testing/capture-test-report.cjs
node Programming/scripts/unit-testing/verify-deliverables.cjs
```

Ảnh là Chrome screenshots của execution reports sinh từ actual node:test JSON/TAP, không giả terminal output. HTML nguồn ở `tests/evidence/reports/`. Không có real gateway/email trong các kết quả mock.

Giới hạn: cần merchant Sandbox credentials, trusted USD quote và callback HTTPS/SMTP để acceptance thật; không có tỷ giá mặc định. Sau lỗi thêm giỏ do thiếu StockReservation, database local đã được sao lưu và áp dụng migrations003–006, không reset/seed lại. Live API đã xác minh add-cart201 và remove200 bằng session QA riêng.6 legacy DVD formats vẫn cần xác minh thực tế. Shipping partial0.5kg/VAT rounding/promotion threshold là inherited assumptions đã ghi trong Test Plan. DetailedDesign giữ bản gốc và chưa đồng bộ theo source trong phạm vi hiện tại.
