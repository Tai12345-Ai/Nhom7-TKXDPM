# Báo cáo phân tích và áp dụng Design Pattern

**Môn học:** Thiết kế và Xây dựng Phần mềm (ITSS, SoICT – HUST)

**Nhóm 07 – AIMS (Angular, NestJS, PostgreSQL):** Đỗ Văn Tài (20230062), Vũ Tuấn Minh (20230053), Trần Hoài Nam (20230054), Ngô Vũ Minh (20230084), Dương Thanh Minh (20230047)

## 1. Tổng quan

Báo cáo này tổng hợp quá trình phân tích, tái cấu trúc và đối chiếu ba mẫu thiết kế GoF trong mã nguồn backend AIMS (`Programming/apps/api`):

- **Factory Method** cho việc kiểm tra và lưu thông tin chi tiết của bốn loại sản phẩm media (`Book`, `CD`, `DVD`, `Newspaper`) trong luồng quản lý sản phẩm (UC11).
- **Object Adapter** để tách biệt giao thức của hai cổng thanh toán bên ngoài (PayPal và VietQR) khỏi luồng nghiệp vụ đặt hàng, đối soát và hoàn tiền (UC09, UC10, UC18).
- **Strategy** cho bước khởi tạo giao dịch và kiểm tra trạng thái sẵn sàng theo từng cổng thanh toán tại `PayOrderController`.

## 2. Thiết kế ban đầu và các vấn đề

### 2.1. Quản lý thông tin chi tiết theo loại sản phẩm (UC11)

Trong thiết kế ban đầu, phương thức `ProductManagementController.subtype()` vừa ghi bảng con theo `SUBTYPES[input.category]`, vừa chứa hàng loạt nhánh `if` để phân biệt `BOOK`/`CD` (ghi `Author`/`Artist` và bảng nối `BookAuthor`/`CDArtist`), `CD` (ghi `Track`) và `NEWSPAPER` (ghi `NewspaperSection`). Cả `addProduct()` lẫn `updateProduct()` đều gọi trực tiếp phương thức này. Song song đó, `validateProduct()` trong `product-validation.ts` cũng gộp luôn quy tắc kiểm tra riêng của từng loại (như loại bìa sách, danh sách bài hát CD hay chuẩn đĩa DVD).

| Vấn đề | Nguyên lý SOLID | Tác động thực tế |
|---|---|---|
| Controller vừa điều phối transaction vừa giữ SQL chi tiết cho cả 4 loại media | SRP | Đổi luật hoặc cột của một loại media phải sửa ngay trong lớp điều phối chung |
| Rẽ nhánh `if` theo `category` ở cả bước kiểm tra lẫn bước lưu | OCP | Muốn thêm loại sản phẩm mới phải mở lại luồng đang chạy ổn định |
| Quy trình lưu gắn trực tiếp với từng bảng con | DIP | Khó tách riêng phần kiểm tra và ghi chi tiết của từng loại để viết unit test |
| Hàm tra cứu `mediaCreatorFor(category)` trả thẳng `CREATORS[category]` | Kiểm tra biên runtime | Kiểu union của TypeScript chỉ có tác dụng lúc biên dịch; nếu caller phía JS truyền chuỗi lạ hoặc khóa của `Object.prototype` (`toString`, `__proto__`), hàm không trả về Creator hợp lệ |

### 2.2. Tích hợp cổng thanh toán và khởi tạo giao dịch (UC09, UC10)

Ở phân hệ thanh toán, nhóm đối mặt với hai lớp vấn đề khác nhau:

- **Khác biệt giao thức giữa các cổng ngoài (động cơ của Adapter):** PayPal dùng OAuth2 cùng Orders/Payments REST API v2, yêu cầu số tiền USD dạng chuỗi hai chữ số thập phân (`"12.34"`) và hoàn tiền theo `captureId`. Trong khi đó, VietQR dùng cơ chế token riêng, gọi `/vqr/api/qr/generate-customer` với số tiền VND nguyên và trả về `transactionRefId`. Nếu nghiệp vụ đặt hàng tự lắp payload và xử lý phản hồi HTTP của từng bên, mọi thay đổi từ API cổng sẽ ảnh hưởng thẳng tới luồng thanh toán. Vì vậy, phần chuyển đổi giao thức của từng cổng được tách ra sau hai interface nội bộ `IPaymentCard` và `IPaymentQRCode`.
- **Chính sách khởi tạo gắn chặt trong `PayOrderController` (động cơ của Strategy):** Trước khi áp dụng Strategy, dù đã có tầng Adapter cho từng cổng, `PayOrderController` vẫn phải tự dựng `PendingPaymentRequest` riêng cho từng phương thức: `generateQRCode()` tự tạo hàm báo giá `vndIdentity` và ghép nội dung `'AIMS' + paymentReference`, còn `startPayPalPayment()` tự gọi `usdQuote()`, sinh `returnState` ngẫu nhiên và băm `digest(returnState)`. Tương tự, `getPaymentMethods()` cũng tự gom logic kiểm tra cấu hình và tỷ giá của cả hai cổng. Khi chính sách báo giá, định dạng nội dung chuyển khoản hoặc tập cổng khởi tạo thay đổi, lớp điều phối vòng đời `PaymentAttempt` lại bị sửa theo.

## 3. Lựa chọn Design Pattern

### 3.1. Factory Method cho chi tiết sản phẩm media

Với bài toán bốn loại media dùng chung quy trình kiểm tra rồi lưu chi tiết trong transaction, nhóm áp dụng **Factory Method**. Lớp trừu tượng `MediaProductCreator` khai báo phương thức tạo `protected abstract createHandler(): MediaTypeHandler` và giữ hai thao tác chung `validate()` và `save()`. Bốn lớp con `BookCreator`, `CDCreator`, `DVDCreator` và `NewspaperCreator` chỉ override `createHandler()` để trả về handler tương ứng.

Trong mã nguồn, bảng `CREATORS` cùng hàm `mediaCreatorFor()` chỉ dùng để tra cứu ra đúng `ConcreteCreator` theo `category`, còn phần Factory Method thực sự nằm ở `createHandler()` được bốn lớp con override. Nhóm chọn Factory Method thay vì tách thêm Strategy vì `MediaProductCreator` đã gom sẵn hai thao tác chung `validate()` và `save()`, các lớp con chỉ cần quyết định tạo ra handler nào.

### 3.2. Object Adapter cho API cổng thanh toán

Nhóm dùng **Object Adapter** (composition) thay vì Class Adapter vì TypeScript không hỗ trợ đa kế thừa và composition cho phép thay `HttpTransport` giả khi chạy unit test. `PayPalPaymentService` hiện thực `IPaymentCard` và bọc `PayPalOrdersClient`, `PayPalPaymentsClient`, `PayPalMapper`; `VietQRPaymentService` hiện thực `IPaymentQRCode` và bọc `VietQRApiClient`, `VietQRPaymentMapper`. Các lớp nghiệp vụ bên trong AIMS chỉ làm việc với DTO và hệ thống ngoại lệ thanh toán nội bộ, không phụ thuộc định dạng JSON hay đường dẫn endpoint của nhà cung cấp.

### 3.3. Strategy cho khởi tạo thanh toán

Để tách phần thay đổi theo từng cổng ở bước chuẩn bị thanh toán ra khỏi quản lý vòng đời `PaymentAttempt`, nhóm áp dụng **Strategy**. Giao diện `PaymentMethodStrategy` gom đúng ba thành phần thay đổi cùng nhau theo từng phương thức: mã `gateway`, hàm `availability()` kiểm tra điều kiện sẵn sàng và hàm `prepare(sessionId, invoiceId)` trả về yêu cầu lưu tạm cùng callback `start(attempt)`. Phạm vi Strategy được giới hạn ở bước khởi tạo để tránh ép các thao tác chỉ có ở PayPal (như `captureOrder` hay `refundCapture`) vào một giao diện chung không phù hợp với cơ chế callback của VietQR.

| Vai trò | Factory Method | Object Adapter | Strategy |
|---|---|---|---|
| Client / Context | `ProductManagementController` | `VietQRPaymentMethod`, `PayPalPaymentMethod`, `PayOrderController`, `PaymentReconciliationJob`, `OrderReviewService` | `PayOrderController` |
| Trừu tượng | `MediaProductCreator`, `MediaTypeHandler` | `IPaymentCard`, `IPaymentQRCode` | `PaymentMethodStrategy` |
| Hiện thực cụ thể | `Book`/`CD`/`DVD`/`Newspaper` Creator & Handler | `PayPalPaymentService`, `VietQRPaymentService` | `VietQRPaymentMethod`, `PayPalPaymentMethod` |
| Điểm mở rộng | Override `createHandler()` | Chuyển đổi qua Client + Mapper | Đăng ký Strategy mới vào `PAYMENT_METHOD_STRATEGIES` |

## 4. Triển khai và đối chiếu mã nguồn

### 4.1. Factory Method trong `manager/media/`

Quan hệ triển khai đầy đủ nằm trong `Diagrams/patterns.mmd`. Trước khi tái cấu trúc, `ProductManagementController.subtype()` chứa trực tiếp các nhánh rẽ theo `category`:

```typescript
private async subtype(client: Queryable, id: number, input: ProductInput) {
  // INSERT bảng con từ fields[input.category] ...
  if (input.category === 'BOOK' || input.category === 'CD') {
    // INSERT Author/Artist và bảng nối BookAuthor/CDArtist ...
  }
  if (input.category === 'CD') { /* INSERT Track ... */ }
  if (input.category === 'NEWSPAPER') { /* INSERT NewspaperSection ... */ }
}
```

Sau khi tái cấu trúc, giao diện `MediaTypeHandler` (`manager/media/media-type-handlers.ts`) gồm `validate(input)` và `insertDetails(tx, productId, input)`. Lớp cha `MediaProductCreator` (`manager/media/media-product-creator.ts`) chỉ ủy quyền qua `createHandler()`:

```typescript
export abstract class MediaProductCreator {
  protected abstract createHandler(): MediaTypeHandler;

  validate(input: ProductInput): void {
    this.createHandler().validate(input);
  }
  async save(tx: Queryable, productId: number, input: ProductInput): Promise<void> {
    await this.createHandler().insertDetails(tx, productId, input);
  }
}
```

Trong `ProductManagementController`, phương thức `prepare(input)` chạy `validateProduct(input)` cho các trường chung, lấy creator qua `mediaCreatorFor(input.category)` rồi gọi `creator.validate(input)` trước khi mở transaction. Bên trong `db.transaction()`, controller ghi `MediaProduct`, gọi `creator.save(client, productId, input)` và lưu `ProductHistory`. Vì creator dùng lại `tx` do controller truyền vào và không bắt nuốt lỗi, mọi lỗi ghi dữ liệu con đều kích hoạt rollback toàn bộ giao dịch.

Để tránh lỗi runtime khi nhận khóa lạ hoặc tên thuộc tính kế thừa của `Object`, hàm `mediaCreatorFor()` kiểm tra thuộc tính riêng bằng `Object.hasOwn()`:

```typescript
export function mediaCreatorFor(category: ProductInput['category']): MediaProductCreator {
  if (!Object.hasOwn(CREATORS, category)) {
    throw new InvalidInputException('Loại media chưa được đăng ký.');
  }
  return CREATORS[category];
}
```

Trên `Group07-FactoryMethod-Poster.pdf`, hai bước `validate()` và `insertDetails()` được vẽ gộp trong `save()` cho gọn sơ đồ; còn trong mã nguồn thực tế và bản DOCX, hai bước này tách riêng để dữ liệu không hợp lệ bị chặn ngay trước khi mở transaction CSDL.

### 4.2. Đối chiếu Object Adapter với mã nguồn thanh toán

| Thành phần GoF | PayPal (`payments/paypal/`) | VietQR (`payments/vietqr/`) |
|---|---|---|
| Target | `IPaymentCard` | `IPaymentQRCode` |
| Adapter | `PayPalPaymentService` | `VietQRPaymentService` |
| Adaptee | `PayPalOrdersClient`, `PayPalPaymentsClient` | `VietQRApiClient` |
| Mapper hỗ trợ | `PayPalMapper` | `VietQRPaymentMapper` |
| Client trong AIMS | `PayPalPaymentMethod` (tạo đơn), `PayOrderController` (capture/reconcile), `PaymentReconciliationJob` (đối soát), `OrderReviewService` (hoàn tiền) | `VietQRPaymentMethod` (tạo mã QR) |

Luồng chuyển đổi trong mã nguồn diễn ra qua hai chiều rõ ràng: `VietQRPaymentService.generateQRCode()` gọi `mapper.build()` để dựng request theo chuẩn VietQR, gửi qua `client.generate()`, rồi dùng `mapper.mapQRCode()` đối chiếu số tiền, tài khoản nhận, `orderId` và chuẩn hóa thành `QRCode`. Tương tự, `PayPalPaymentService.createOrder()` kiểm tra định dạng số tiền USD và định danh, gọi `mapper.toOrderRequest()`, `orders.createOrder()` (kèm `PayPal-Request-Id`) và `mapper.toSession()` để trích link duyệt thanh toán.

Trong file `Group07-Adapter.docx` và poster gốc, các tên `OrderService`, `PayPalAdapter`, `VietQRAdapter` cùng ví dụ xuất báo cáo PDF là ví dụ minh họa khái niệm, không phải lớp cần tạo thêm trong source. Đầu hai lớp `PayPalPaymentService` và `VietQRPaymentService` đã có chú thích chỉ rõ vai trò Target, Adapter, Adaptee và các Client thực tế.

### 4.3. Strategy cho khởi tạo thanh toán

Trước khi áp dụng Strategy, `PayOrderController` nhận trực tiếp cả `IPaymentQRCode` lẫn `IPaymentCard`: hai hàm `generateQRCode()` và `startPayPalPayment()` tự kiểm tra cấu hình, tự dựng `PendingPaymentRequest` và truyền callback vào `initiate()`, còn `getPaymentMethods()` tự ghép trạng thái khả dụng của cả hai cổng.

Sau khi tách Strategy, file `payments/payment-method.strategy.ts` định nghĩa giao diện `PaymentMethodStrategy` cùng hai lớp hiện thực:

- `VietQRPaymentMethod`: kiểm tra cờ `settings.qrEnabled`, dựng yêu cầu tiền VND (`VND_IDENTITY`), ghép nội dung `'AIMS' + attempt.paymentReference` và gọi `IPaymentQRCode.generateQRCode()`.
- `PayPalPaymentMethod`: kiểm tra cả `settings.cardEnabled` lẫn tính hợp lệ của tỷ giá qua `usdQuote()`, sinh cặp `returnState` / `digest(returnState)` và gọi `IPaymentCard.createOrder()`.

`PaymentsModule` đăng ký hai lớp này dưới token `PAYMENT_METHOD_STRATEGIES`. Nhờ đó, `PayOrderController` trở thành Context: cả `generateQRCode()` lẫn `startPayPalPayment()` đều đi chung qua `initiate(gateway, sessionId, invoiceId)`, không còn biết chi tiết báo giá hay cách ghép payload của từng cổng:

```typescript
async initiate(gateway: Gateway, sessionId: string, invoiceId: number) {
  const method = this.methods.find(candidate => candidate.gateway === gateway);
  if (!method) throw new PaymentConfigurationException();
  const { request, start } = method.prepare(sessionId, invoiceId);
  const { attempt, isNew } = await this.records.registerPending(request);
  if (!isNew) return toPublicAttempt(attempt);
  try {
    const saved = await this.records.markPending(
      request.sessionId, request.invoiceId, attempt.attemptId, await start(attempt),
    );
    if (!saved) throw new PaymentOutcomeUnknownException();
    return toPublicAttempt(saved);
  } catch (error) {
    await this.records.markFailed(
      request.sessionId, request.invoiceId, attempt.attemptId, error,
    );
    throw error instanceof PaymentException ? error : new PaymentOutcomeUnknownException();
  }
}
```

Tương tự, `getPaymentMethods()` chỉ duyệt danh sách `this.methods` để gom kết quả `availability()` theo từng cổng và giữ nguyên cờ `sandboxTestCallback`. Các route HTTP, bước `confirmPayPalPayment()` (capture/reconcile qua `IPaymentCard`) và luồng callback VietQR vẫn giữ nguyên hành vi cũ.

### 4.4. Kiểm thử và kết quả chạy thực tế

Nhóm biên dịch backend bằng `npm run build -w @aims/api` và chạy toàn bộ bộ unit test với `node --require ./scripts/no-unit-network.cjs --test --test-reporter=tap apps/api/test/*.test.cjs` (mọi kết nối mạng `fetch`/TCP đều bị chặn và outbox worker ở trạng thái tắt). Log biên dịch và báo cáo TAP được lưu tại `Evidence/api-build.log` và `Evidence/unit-tests.tap`.

- **Tổng kết:** Build TypeScript không có lỗi; **137/137 unit tests đạt** (0 lỗi, 0 bỏ qua) tại thời điểm nộp, đúng với log trong `Evidence/`. Số liệu mới nhất xem ở `Programming/TESTING.md`.
- **Factory Method (`apps/api/test/media-creator.test.cjs`, 6 tests):** `FM-REGISTRY` và `FM-EXTEND` kiểm tra đăng ký 4 loại media và khả năng kế thừa thêm Creator mới; 4 test bổ sung (`FM-INVALID`, `FM-DELEGATE`, `FM-TRANSACTION`, `FM-FAILURE`) xác nhận từ chối khóa lạ/`__proto__`/`toString`, chuyển đúng `input`/`tx`/`productId` cho handler và lan truyền nguyên lỗi để controller rollback.
- **Strategy (`apps/api/test/place-order.test.cjs`, 2 test mới cùng `ORD-04`, `ORD-05`, `ORD-08`):** kiểm tra `PayOrderController` đọc `availability()` từ registry và tái sử dụng attempt đang chờ mà không gọi lại cổng; kiểm tra `PayPalPaymentMethod` quy đổi USD, báo trạng thái `MISSING_CURRENCY_QUOTE` khi thiếu tỷ giá và đảm bảo `returnState` gửi đi khớp đúng với `returnStateHash` lưu vào bản ghi.
- **Adapter (`apps/api/test/paypal.test.cjs`, `apps/api/test/vietqr.test.cjs`):** dùng `HttpTransport` giả để kiểm tra ánh xạ dữ liệu hai chiều, định dạng số tiền, từ chối phản hồi sai lệch và chuyển đổi mã lỗi.

Các kết quả trên chạy trên test double nên chưa thay thế cho kiểm thử Sandbox trực tiếp với PayPal/VietQR hoặc đo độ phủ mã. File integration test `apps/api/e2e/payments.test.cjs` cũng đã được cập nhật theo chữ ký constructor mới của `PayOrderController` để chạy cùng PostgreSQL.

## 5. Đánh giá kết quả và hạn chế còn lại

| Khía cạnh | Cải thiện đạt được | Hạn chế còn tồn đọng |
|---|---|---|
| SRP | `MediaTypeHandler` gom quy tắc và SQL theo từng loại; Adapter gom dịch giao thức; `PaymentMethodStrategy` tách chính sách khởi tạo khỏi vòng đời attempt | `ProductManagementController` vẫn kiêm lịch sử, quota xóa và điều chỉnh tồn kho; `AIMSPaymentService` còn gánh giữ tồn kho và đối soát |
| OCP | Thêm loại media không phải sửa `validate()`/`save()` của Creator; thêm chiến lược khởi tạo không sửa `PayOrderController.initiate()` | Thêm media vẫn phải cập nhật registry, schema/DTO/UI và danh sách 4 bảng khi xóa trong `updateProduct()`; thêm cổng mới vẫn cần mở rộng `Gateway`, `PAYMENT_SETTINGS` và luồng xác nhận |
| LSP | Các Creator/Handler, Adapter và Strategy đều tuân thủ hợp đồng đầu vào/đầu ra và giữ nguyên ngoại lệ nghiệp vụ | Unit test dùng double nên chưa chứng minh toàn bộ tình huống transaction đồng thời trên PostgreSQL thực |
| ISP | `MediaTypeHandler` (2 phương thức) và `PaymentMethodStrategy` (3 thành viên) gọn, sát nhu cầu client | `IPaymentCard` vẫn gộp thanh toán và hoàn tiền; `IPaymentQRCode` vẫn giữ `checkPaymentStatus` chỉ đọc dữ liệu nội bộ |
| DIP | Creator phụ thuộc `MediaTypeHandler`; `PayOrderController` phụ thuộc `PaymentMethodStrategy` và `IPaymentCard`; hai Strategy phụ thuộc Target | Controller còn phụ thuộc trực tiếp `Database` và `AIMSPaymentService`; hai Adapter vẫn tự `new` client/mapper trong constructor |

Về đánh đổi thiết kế, việc tách thêm các lớp Creator, Handler, Adapter và Strategy làm tăng số file và một bước tra cứu khi đọc luồng, nhưng bù lại cô lập rõ những phần thường thay đổi nhất (4 loại sản phẩm và 2 cổng thanh toán khác biệt giao thức). Nhóm cũng không cố áp thêm Abstract Factory hay Decorator vì hệ thống chưa cần tạo họ đối tượng có ràng buộc tương thích chéo và không cần chồng hành vi động lên cùng một interface.
