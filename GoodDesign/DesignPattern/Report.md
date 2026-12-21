# Báo cáo phân tích và áp dụng Design Pattern

Nhóm 07 - AIMS, Angular, NestJS và PostgreSQL

## 1. Overview

Hai phạm vi được kiểm tra là quản lý chi tiết sản phẩm (UC11) và chuyển đổi giao thức thanh toán PayPal/VietQR (UC09, UC10). Phần refactor mới tập trung vào Strategy cho khởi tạo thanh toán. Factory Method và Adapter là nội dung đối chiếu từ bài đã có. Mục tiêu là giảm phụ thuộc vào từng loại media và từng nhà cung cấp, đồng thời giữ API và ranh giới transaction đang dùng.

Mốc source là main 5683e4b. Factory Method đã được nhóm refactor trong 52a1d9e, bổ sung test trong 92652f1; tài liệu được thêm trong fd90970 và merge qua PR #13. Đợt kiểm tra này kế thừa các thay đổi đó, không nhận là viết lại toàn bộ pattern. Phần bổ sung gồm sửa thư mục nộp, kiểm tra registry lúc runtime, test hợp đồng Creator, comment vai trò Adapter và báo cáo đối chiếu với code thật.

## 2. Original Design & Problems

### 2.1. Quản lý loại sản phẩm

Trước 52a1d9e, ProductManagementController.subtype() vừa ghi bảng subtype vừa phân nhánh BOOK/CD để ghi credits, CD để ghi tracks và NEWSPAPER để ghi sections. addProduct/updateProduct gọi trực tiếp phương thức này. product-validation.ts cũng chứa kiểm tra riêng cho từng loại.

| Vấn đề | SOLID liên quan | Ảnh hưởng |
|---|---|---|
| Controller biết nhiều quy tắc và SQL riêng theo loại | SRP | Quy tắc media đổi kéo theo sửa cùng lớp điều phối |
| Thêm loại yêu cầu thêm nhánh category | OCP | Cần sửa luồng đang ổn định thay vì mở rộng bằng implementation mới |
| Quy trình lưu gắn với chi tiết subtype | DIP | Khó tách việc kiểm tra/lưu riêng để kiểm thử |
| Registry trả thẳng CREATORS[category] | Hợp đồng runtime | JS có thể truyền UNKNOWN hoặc tên thuộc prototype; kết quả không phải Creator hợp lệ |

TypeScript union chỉ ràng buộc caller được kiểm tra kiểu. Nó không tự chặn input JavaScript ở runtime. Luồng HTTP hiện có validateProduct nên guard mới là phòng vệ tại ranh giới factory, không phải bằng chứng đã có đường khai thác HTTP.

### 2.2. Giao diện cổng thanh toán

PayPal dùng Orders/Payments API, request và kết quả khác VietQR. Nếu lớp đặt hàng tự ghép payload và xử lý định dạng từng cổng thì SRP và DIP suy giảm; thay API ngoài sẽ tác động nghiệp vụ. Đây là tình huống động cơ của Adapter. Trong source tại mốc kiểm tra, lớp chuyển đổi đã tồn tại: báo cáo không khẳng định lớp nghiệp vụ từng trực tiếp gọi HTTP nếu lịch sử chưa chứng minh.

Bốn tài liệu gốc đang nằm ở DesignPattern/ thay vì GoodDesign/DesignPattern/. Báo cáo Adapter dùng tên minh họa OrderService/PayPalAdapter/VietQRAdapter, còn code dùng PayOrderController/PayPalPaymentService/VietQRPaymentService. Comment source cần chỉ rõ ánh xạ này để người chấm kiểm tra được pattern.

## 3. Design Pattern Selection

### 3.1. Factory Method cho chi tiết media

Factory Method để lớp con quyết định đối tượng Product được tạo, còn lớp Creator giữ thao tác dùng Product qua interface. Ở đây, MediaProductCreator khai báo createHandler(): MediaTypeHandler; bốn ConcreteCreator trả về đúng handler. validate() và save() của Creator không cần biết quy tắc của Book/CD/DVD/Newspaper.

Không gọi bảng CREATORS là toàn bộ GoF Factory Method. Bảng này chỉ chọn ConcreteCreator. Factory Method thực sự là protected createHandler() được override ở các lớp con. Cách phân biệt này tránh nhầm một hàm tra cứu đơn thuần với pattern kế thừa GoF.

Strategy cũng có thể phân phối thuật toán xử lý subtype. Tuy nhiên, source đã có một Creator giữ quy trình validate/save và các lớp con thay Product được tạo nên Factory Method là lựa chọn khớp cấu trúc hiện tại; không thêm một tầng Strategy chỉ để tăng số pattern.

### 3.2. Object Adapter cho API ngoài

Adapter chuyển giao diện AIMS mong đợi sang API của client PayPal/VietQR, rồi ánh xạ kết quả về DTO/hợp đồng lỗi của AIMS. Dùng composition phù hợp với TypeScript và transport double. Facade có thể mô tả vai trò đơn giản hóa subsystem, nhưng không thay cho giải thích chuyển đổi giữa Target và Adaptee.

| Vai trò | Factory Method | Object Adapter |
|---|---|---|
| Client | ProductManagementController | PayOrderController |
| Trừu tượng | MediaProductCreator, MediaTypeHandler | IPaymentCard, IPaymentQRCode |
| Implementation | Book/CD/DVD/Newspaper Creator và Handler | PayPalPaymentService, VietQRPaymentService |
| Điểm mở rộng | createHandler() | Gọi client ngoài qua mapper |

Nguồn định nghĩa được đối chiếu: Refactoring.Guru, Factory Method [1] và Adapter [2]. Source repository là bằng chứng chính cho cách áp dụng cụ thể; ví dụ trong tài liệu học không thay thế tên lớp thật.

## 4. Refactoring & Implementation

### 4.1. Thiết kế mới của Factory Method

Quan hệ chính: ProductManagementController dùng MediaProductCreator; Creator gọi createHandler() để lấy MediaTypeHandler; BookCreator tạo BookHandler, các loại còn lại tương tự. Sơ đồ Mermaid đầy đủ nằm trong Diagrams/patterns.mmd.

Đoạn trước dưới đây rút gọn từ subtype() trước 52a1d9e; dấu ba chấm lược bỏ câu SQL/chi tiết, không phải code chạy độc lập:

```typescript
private async subtype(client, id, input) {
  // insert row using fields[input.category] ...
  if (input.category === 'BOOK' || input.category === 'CD') {
    // insert Author/Artist and join rows ...
  }
  if (input.category === 'CD') { /* insert tracks ... */ }
  if (input.category === 'NEWSPAPER') { /* insert sections ... */ }
}
```

Sau refactor, interface Product có validate(input) và insertDetails(tx, id, input). Creator chỉ ủy quyền:

```typescript
protected abstract createHandler(): MediaTypeHandler;
validate(input: ProductInput): void {
  this.createHandler().validate(input);
}
async save(tx: Queryable, id: number, input: ProductInput) {
  await this.createHandler().insertDetails(tx, id, input);
}
```

Controller kiểm tra dữ liệu chung, chọn creator, kiểm tra phần riêng rồi tạo transaction. Trong transaction, ghi MediaProduct, gọi creator.save(client, productId, input), ghi lịch sử. Creator không mở transaction mới và không nuốt lỗi; transaction owner vẫn chịu trách nhiệm rollback.

```typescript
if (!Object.hasOwn(CREATORS, category)) {
  throw new InvalidInputException('Loại media chưa được đăng ký.');
}
return CREATORS[category];
```

Object.hasOwn kiểm tra khóa đăng ký thực, loại UNKNOWN/toString/__proto__ thay vì trả undefined hoặc thành viên prototype. SQL, DTO và quy tắc giá không thay đổi trong lần sửa này.

### 4.2. Đối chiếu Adapter với implementation thật

| Thành phần | PayPal | VietQR |
|---|---|---|
| Target | IPaymentCard | IPaymentQRCode |
| Adapter | PayPalPaymentService | VietQRPaymentService |
| Adaptee | PayPalOrdersClient, PayPalPaymentsClient | VietQRApiClient |
| Mapper | PayPalMapper | VietQRPaymentMapper |
| Client | PayOrderController | PayOrderController |

Ví dụ thực tế: VietQRPaymentService.generateQRCode gọi mapper.build để tạo body, client.generate để gọi giao thức ngoài và mapper.mapQRCode để chuẩn hóa/kiểm tra phản hồi. PayPalPaymentService.createOrder dùng mapper.toOrderRequest, orders.createOrder và mapper.toSession. Comment ngay trước hai lớp mô tả Target, Adapter, Adaptee, Client và mục đích của composition.

OrderService, PayPalAdapter và VietQRAdapter trong DOCX gốc chỉ là tên giảng giải, không phải file/lớp cần đổi tên trong repo. Ví dụ xuất PDF của tài liệu Adapter cũng không phải chức năng AIMS đã triển khai. Báo cáo tổng hợp này cung cấp bản đồ kiểm chứng thay vì chỉnh sửa nội dung bốn tài liệu gốc.

### 4.3. Kiểm thử và bằng chứng

Backend build bằng TypeScript thành công. Chạy toàn bộ unit tests qua node:test, preload scripts/no-unit-network.cjs để chặn fetch và TCP, đồng thời tắt OUTBOX_AUTO_DELIVERY. Kết quả thực tế lưu trong Evidence/api-build.log và Evidence/unit-tests.tap: 137 tests, 137 pass, 0 fail, 0 skipped.

Sáu test Factory Method gồm hai test có sẵn (registry bốn loại và subclass extension) cùng bốn test mới: từ chối khóa không đăng ký/prototype; chuyển đúng input cho validate; chuyển nguyên transaction/id/input cho insertDetails; và lan truyền nguyên lỗi persistence để transaction owner xử lý. Các test PayPal/VietQR hiện có dùng transport giả và chạy trong cùng bộ unit tests.

Kết quả này chứng minh hành vi được kiểm tra bằng double. Không chứng minh provider Sandbox đã chạy thật, không đo coverage hoặc hiệu năng, và không thay cho test rollback trên PostgreSQL thật. Integration/browser không được chạy lại trong đợt sửa vì thay đổi hành vi chỉ ở guard registry.


### 4.4. Strategy cho khởi tạo thanh toán

Trước refactor, PayOrderController đã truyền hai callback quote và callProvider vào luồng chung. Tuy nhiên, lớp này vẫn dựng PendingPaymentRequest riêng cho từng cổng và tự ghép danh sách phương thức. Khi đổi chính sách báo giá PayPal hoặc nội dung QR, cần sửa lớp điều phối. Đây là điểm cần cải thiện về SRP và OCP.

Strategy gom các hành vi thay đổi cùng nhau vào một hợp đồng gồm gateway, availability() và prepare(). VietQRPaymentMethod tạo yêu cầu VND và nội dung QR. PayPalPaymentMethod phụ trách báo giá USD và cặp return state/hash. PaymentsModule đăng ký hai Strategy. Tham khảo Refactoring.Guru, Strategy: https://refactoring.guru/design-patterns/strategy

Trước, generateQRCode và startPayPalPayment tự dựng yêu cầu rồi truyền callback vào initiate. Sau, hai entry point gọi cùng một quy trình với gateway tương ứng. Mã rút gọn từ implementation mới:

```typescript
const method = this.methods.find(candidate => candidate.gateway === gateway);
if (!method) throw new PaymentConfigurationException();
const { request, start } = method.prepare(sessionId, invoiceId);
const { attempt, isNew } = await this.records.registerPending(request);
if (!isNew) return toPublicAttempt(attempt);
// Gọi start(attempt) rồi lưu kết quả trong luồng xử lý lỗi hiện có.
```

PayOrderController (Context) dùng PaymentMethodStrategy. Hai Concrete Strategy phụ thuộc vào IPaymentQRCode hoặc IPaymentCard. Adapter tiếp tục dịch dữ liệu của API ngoài. Controller lấy trạng thái phương thức qua các Strategy đã đăng ký và giữ cờ sandboxTestCallback. Các route, xử lý capture và callback giữ hợp đồng hiện hành.

Test dùng Strategy giả chứng minh luồng chung có thể dùng registry và tái sử dụng attempt mà không gọi nhà cung cấp. Test PayPal kiểm tra báo giá, trường hợp thiếu quote và sự tương ứng giữa return state gửi đi với hash lưu lại. Các kiểm thử gốc về khởi tạo QR và ghi lỗi vẫn chạy.

Cải thiện SRP nằm ở việc tách chính sách theo phương thức khỏi quản lý vòng đời attempt. OCP cải thiện trong luồng điều phối chung. Tích hợp một cổng mới vẫn có thể cần mở rộng Gateway, cấu hình, persistence và giao diện. Tập trung Strategy ở khởi tạo giúp tránh gộp capture và refund vào một interface chung không phù hợp với VietQR.

## 5. Results & Discussion

| Khía cạnh | Kết quả | Giới hạn còn lại |
|---|---|---|
| SRP | Handler gom quy tắc và ghi chi tiết của một loại; Adapter gom dịch giao thức | ProductManagementController vẫn gánh lịch sử, quota, stock và SQL |
| OCP | Thêm Handler/Creator không sửa validate/save của Creator | Cần đăng ký loại và đổi schema/DTO/catalog/UI; updateProduct vẫn liệt kê bốn bảng khi xóa |
| LSP | Creator mới tuân hợp đồng validate/save, lỗi được truyền nguyên | Một double không chứng minh tất cả subtype và transaction ở production |
| ISP | MediaTypeHandler có hai operation phục vụ đúng lifecycle | IPaymentCard còn gộp refund; IPaymentQRCode kéo readStatus nội bộ vào adapter |
| DIP | Creator dùng MediaTypeHandler; payment client dùng các Target | Controller còn phụ thuộc Database cụ thể; adapter tự tạo client/mapper |
| Bảo trì | Tên vai trò được chú thích tại code; tài liệu đối chiếu tên thật | Không tuyên bố đã sửa hết SOLID hoặc loại bỏ mọi nhánh theo gateway |

Pattern làm tăng số lớp và chi phí tra cứu. Với bốn media có quy tắc khác nhau và hai API ngoài không cùng giao diện, sự phân tách có lý do. Không thêm Abstract Factory vì hiện chưa cần tạo một họ nhiều Product có ràng buộc tương thích; không thêm Decorator vì mục tiêu không phải chồng hành vi trên cùng một interface.

Bốn sản phẩm gốc được chuyển nguyên byte vào GoodDesign/DesignPattern/{FactoryMethod,Adapter}/ và kiểm tra SHA-256. Report.md, PDF tổng hợp, sơ đồ và bằng chứng kiểm thử hoàn thiện khả năng kiểm tra bài nộp. Source chính thức vẫn ở Programming/ để tránh hai bản implementation lệch nhau.

### Release Flow và trạng thái nộp

Nhánh feature/design-pattern đã merge PR #13 nên không tái sử dụng. Bản sửa dùng bugfix/design-pattern-submission từ main 5683e4b, commit Conventional Commits và PR về main. Nhánh release/design-pattern hiện có phải trỏ tới snapshot main đã review/merge; không tự đưa commit chưa review lên release. Báo cáo này không tuyên bố PR của bản sửa đã được duyệt. Nếu đây là sửa sau deadline, cần xác nhận chính sách hotfix/thời hạn với giảng viên trước khi cập nhật release đã nộp.

### Tài liệu tham khảo và mốc đối chiếu

[1] Refactoring.Guru. Factory Method, mục Intent/Structure. https://refactoring.guru/design-patterns/factory-method

[2] Refactoring.Guru. Adapter, mục Intent/Object adapter. https://refactoring.guru/design-patterns/adapter

[3] Classwork. Lab 00: Release Flow Guidelines, bảng Branching policy và các bước 1-4 (bản người dùng cung cấp trong _reference/; không đưa bản sao tài liệu môn học vào commit).

[4] Git: 52a1d9e (Factory Method), 92652f1 (test), fd90970 (tài liệu), 5683e4b (baseline main). Những mốc này phân biệt phần kế thừa và phần kiểm tra/sửa lần này.
