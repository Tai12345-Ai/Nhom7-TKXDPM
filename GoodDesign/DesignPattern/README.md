# Design Pattern - Nhóm 07

Bộ nộp được đặt tại `GoodDesign/DesignPattern/` theo yêu cầu. Source ứng dụng vẫn có một bản chính thức trong `Programming/`.

- [Báo cáo tổng hợp PDF](Group07-DesignPattern-Report.pdf) và [bản nguồn Markdown](Report.md): đối chiếu source thật, SOLID, trước/sau và kết quả kiểm thử.
- [Factory Method DOCX](FactoryMethod/Group07-FactoryMethod.docx) và [poster PDF](FactoryMethod/Group07-FactoryMethod-Poster.pdf): tài liệu gốc giữ nguyên SHA-256.
- [Adapter DOCX](Adapter/Group07-Adapter.docx) và [poster PDF](Adapter/Group07-Adapter-Poster.pdf): tài liệu gốc giữ nguyên SHA-256.
- [Sơ đồ lớp](Diagrams/patterns.mmd), [hash bốn sản phẩm gốc](artifact-hashes.json), [unit test TAP](Evidence/unit-tests.tap), [build log](Evidence/api-build.log).

## Đối chiếu tài liệu với tên trong code

| Vai trò | Trong source chính thức |
|---|---|
| Factory Method Creator | `MediaProductCreator.createHandler()` |
| Concrete Creators | `BookCreator`, `CDCreator`, `DVDCreator`, `NewspaperCreator` |
| Product / Concrete Products | `MediaTypeHandler` / `BookHandler`, `CDHandler`, `DVDHandler`, `NewspaperHandler` |
| Adapter Client | `PayOrderController` |
| Targets | `IPaymentCard`, `IPaymentQRCode` |
| Adapters | `PayPalPaymentService`, `VietQRPaymentService` |
| Adaptees / mapping | `PayPalOrdersClient`, `PayPalPaymentsClient`, `VietQRApiClient`; `PayPalMapper`, `VietQRPaymentMapper` |

Các tên `OrderService`, `PayPalAdapter`, `VietQRAdapter` trong tài liệu DOCX gốc là tên minh họa. Không phải lớp cần tìm trong source; xem bảng trên và báo cáo tổng hợp. Ví dụ xuất báo cáo PDF trong tài liệu Adapter là ví dụ giảng giải, không phải module ứng dụng đã triển khai.

## Kiểm chứng

Từ `Programming/`:

```powershell
npm run build -w @aims/api
node --require ./scripts/no-unit-network.cjs --test --test-reporter=tap apps/api/test/*.test.cjs
```

Lượt kiểm tra kèm bài: build thành công; **137/137 unit tests qua**, 0 lỗi, 0 bỏ qua. Network bị chặn, outbox worker tắt. Không gọi API thanh toán thật; không suy ra acceptance Sandbox hoặc coverage từ kết quả này. Không chạy lại integration/browser vì đợt sửa bao gồm Strategy ở luồng khởi tạo, guard registry và tổ chức bộ nộp.

Tái tạo PDF từ repo root (Python có reportlab và font Unicode):

```powershell
python Programming/scripts/design-pattern/build-report.py
```

## Release Flow

Bài gốc đã merge PR #13 vào `main`; nhánh feature đó không được tái sử dụng. Lần sửa dùng `bugfix/design-pattern-submission` tạo từ `main` (`5683e4b`), Conventional Commits và PR về `main`. Nhánh `release/design-pattern` chỉ cập nhật tới snapshot `main` sau review/merge; không commit bản sửa trực tiếp lên release. Nếu giảng viên xác định đây là sửa sau deadline, cần dùng đúng thủ tục hotfix/giới hạn thời gian trong Classwork trước khi cập nhật bài đã nộp.
