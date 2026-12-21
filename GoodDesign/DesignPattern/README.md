# Design Pattern - Nhóm 07

Tài liệu Design Pattern của nhóm đặt tại `GoodDesign/DesignPattern/`; mã nguồn ứng dụng nằm tại `Programming/`.

- [Báo cáo tổng hợp PDF](Group07-DesignPattern-Report.pdf) và [bản nguồn Markdown](Report.md): phân tích thiết kế trước/sau, đối chiếu mã nguồn cho Factory Method, Object Adapter và Strategy cùng đánh giá SOLID và kết quả kiểm thử.
- [Factory Method DOCX](FactoryMethod/Group07-FactoryMethod.docx) và [poster PDF](FactoryMethod/Group07-FactoryMethod-Poster.pdf).
- [Adapter DOCX](Adapter/Group07-Adapter.docx) và [poster PDF](Adapter/Group07-Adapter-Poster.pdf).
- [Sơ đồ lớp](Diagrams/patterns.mmd), [unit test TAP](Evidence/unit-tests.tap), [build log](Evidence/api-build.log).

## Đối chiếu vai trò với tên lớp trong mã nguồn

| Vai trò | Trong mã nguồn (`Programming/apps/api`) |
|---|---|
| Factory Method Creator | `MediaProductCreator.createHandler()` |
| Concrete Creators | `BookCreator`, `CDCreator`, `DVDCreator`, `NewspaperCreator` |
| Product / Concrete Products | `MediaTypeHandler` / `BookHandler`, `CDHandler`, `DVDHandler`, `NewspaperHandler` |
| Strategy Context / Interface | `PayOrderController` / `PaymentMethodStrategy` |
| Concrete Strategies | `VietQRPaymentMethod`, `PayPalPaymentMethod` (đăng ký tại `PAYMENT_METHOD_STRATEGIES`) |
| Adapter Targets | `IPaymentCard`, `IPaymentQRCode` |
| Adapters | `PayPalPaymentService`, `VietQRPaymentService` |
| Adapter Clients | `VietQRPaymentMethod` (QR); `PayPalPaymentMethod`, `PayOrderController`, `PaymentReconciliationJob`, `OrderReviewService` (Card) |
| Adaptees / mapping | `PayPalOrdersClient`, `PayPalPaymentsClient`, `VietQRApiClient`; `PayPalMapper`, `VietQRPaymentMapper` |

Các tên `OrderService`, `PayPalAdapter`, `VietQRAdapter` và ví dụ xuất PDF trong tài liệu DOCX chỉ là tên minh họa khái niệm, không phải lớp cần tạo trong mã nguồn.

## Kiểm chứng

Từ `Programming/`:

```powershell
npm run build -w @aims/api
node --require ./scripts/no-unit-network.cjs --test --test-reporter=tap apps/api/test/*.test.cjs
```

Kết quả chạy kèm bài: build thành công; **137/137 unit tests đạt**, 0 lỗi, 0 bỏ qua (mạng bị chặn, outbox worker tắt).

Tái tạo PDF từ thư mục gốc repo (Python có `reportlab` và font Unicode):

```powershell
python Programming/scripts/design-pattern/build-report.py
```
