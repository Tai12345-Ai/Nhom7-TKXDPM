# AIMS — Angular + NestJS + PostgreSQL

Bản coding đầu tiên cho luồng khách hàng: xem/tìm/lọc sản phẩm → giỏ hàng → thông tin giao hàng → hóa đơn chờ thanh toán.

## Chạy local

Yêu cầu Node.js 24, npm 11 và Docker Desktop đang chạy. Mặc định dùng PostgreSQL riêng ở `127.0.0.1:55432`; không đụng database khác trên cổng 5432.

```powershell
cd D:\code\TKXDPM.20261-07\Programming
npm run setup
Copy-Item .env.example .env # Chỉ thực hiện khi chưa có .env
npm run db:up
npm run db:setup
npm run dev
```

Mở **http://localhost:4200**. API ở **http://127.0.0.1:3000/api**; kiểm tra database qua `/api/health`. Giữ terminal chạy `npm run dev`. Cấu hình mặc định kiểm tra Origin `http://localhost:4200`; nếu đổi địa chỉ frontend, cập nhật `APP_ORIGIN` trong `.env` rồi khởi động lại API.

`db:setup` áp dụng migration và tạo 24 sản phẩm mẫu, có đủ bốn loại media. Chạy lại không nhân đôi dữ liệu mẫu hay xóa dữ liệu. Migration đã áp dụng được kiểm tra checksum; thay đổi schema bằng migration mới. Mật khẩu trong `.env.example` chỉ dành cho database phát triển local. PostgreSQL được bind vào loopback.

Tắt ứng dụng bằng Ctrl+C. Dừng database và giữ dữ liệu: `npm run db:stop`. Thư mục `test-results` chứa ảnh kiểm thử khi chạy `test:ui`.

## Phạm vi đã làm

- Catalog 20 sản phẩm mỗi trang; thứ tự ngẫu nhiên ổn định trong phiên tab, tìm theo tên/loại, lọc giá và sắp xếp; xem thông tin chi tiết cùng nhiều tác giả/nghệ sĩ.
- Giỏ hàng lưu PostgreSQL theo cookie phiên ngẫu nhiên (HttpOnly, SameSite=Lax; database chỉ lưu hash token), thêm/sửa/xóa có kiểm tra tồn kho. Cookie tồn tại 30 ngày. Xóa cookie hoặc chuyển trình duyệt sẽ tạo phiên khác và không truy cập được hóa đơn cũ.
- Nhập thông tin giao hàng và email bắt buộc; tính lại giá, VAT 10%, trọng lượng, phí giao hàng và hỗ trợ phí từ dữ liệu server. Tiền tính bằng số nguyên VND; VAT làm tròn đến đồng. Tiền hàng chưa VAT > 200.000 được hỗ trợ tối đa 25.000 phí vận chuyển. Hà Nội/Hồ Chí Minh: 22.500 cho 3 kg đầu; nơi khác: 40.000 cho 1,5 kg đầu; mỗi 0,5 kg tiếp theo hoặc phần lẻ: 3.500.
- Hóa đơn lưu bản chụp tên/giá/số lượng và địa chỉ; `Idempotency-Key` ngăn tạo trùng khi retry đồng thời. Tạo hóa đơn mới hủy hóa đơn PENDING trước của cùng phiên; nếu thanh toán đang INITIATING/PENDING/UNKNOWN thì chặn việc này.
- Ví dụ Clean Code (120.000) + The Economist (85.000), giao Hà Nội: VAT 20.500, phí sau hỗ trợ 0, tổng **225.500 VND**.

**Chưa triển khai:** adapter VietQR/PayPal, callback/webhook, đối soát, chuyển hóa đơn sang PAID, tạo Order/trừ tồn kho sau thanh toán, email hóa đơn, hoàn tiền; đăng nhập và chức năng Admin/Product Manager. Hai nút thanh toán hiện bị vô hiệu hóa, không có API giả lập thanh toán thành công. Chưa giữ chỗ tồn kho ở bước hóa đơn; bước thanh toán sau này phải kiểm tra/đặt chỗ/trừ kho trong giao dịch phù hợp. Đây là ứng dụng phát triển local, chưa có cấu hình triển khai production.

## Cấu trúc và thiết kế

| Đường dẫn | Nội dung |
|---|---|
| `apps/web` | Angular 21, standalone components, signals, reactive form, CSS responsive |
| `apps/api` | NestJS 11, DTO validation, PostgreSQL `pg`, query tham số hóa |
| `database/migrations` | Schema và các bổ sung lưu phiên/giỏ/hóa đơn |
| `scripts/database.cjs` | Migration có checksum, seed |
| `apps/api/test`, `apps/api/e2e` | Unit và integration tests |
| `tests/browser` | Playwright smoke tests desktop/mobile |

`001_design_schema.sql` là snapshot SQL của bản thiết kế đã sửa local trước khi tạm dừng chỉnh thiết kế. Nó giữ mô hình bảng riêng Book/CD/DVD/Newspaper và các bảng thanh toán/đơn hàng để triển khai tiếp. `002_guest_checkout.sql` bổ sung `CheckoutSession`, `CartLine`, `InvoiceAccess` phục vụ ứng dụng web. Các tài liệu trong `../DetailedDesign` trên nhánh base có thể cũ hơn snapshot SQL này; chưa đồng bộ lại layout/tài liệu theo yêu cầu tạm hoãn.

Các class Java trong thiết kế được ánh xạ sang controller/service TypeScript; domain và quy tắc tính tiền giữ ý nghĩa. `PaymentPort` mới là hợp đồng dành cho adapter ở giai đoạn tiếp theo, không phải tích hợp đã chạy. Đọc [Angular compatibility](https://angular.dev/reference/versions), [NestJS](https://docs.nestjs.com/), [PostgreSQL](https://www.postgresql.org/docs/17/index.html) khi phát triển tiếp.

## Kiểm thử

```powershell
npm run build
npm test
npm run test:e2e
# Với database và npm run dev đang chạy, Chrome đã cài:
npm run test:ui
```

Integration tests tạo schema `aims_test_<uuid>` riêng trong database đã cấu hình, chạy migration/seed và xóa đúng schema đó khi kết thúc; không reset bảng đang dùng. UI tests dùng cookie trình duyệt mới và thêm dữ liệu mẫu giỏ/hóa đơn vào database phát triển. Playwright mặc định dùng Google Chrome (`channel: chrome`). Không có kiểm thử yêu cầu gọi API thanh toán thật.

## Checkout hiện tại

Toàn bộ mã ứng dụng, cấu hình chạy và kiểm thử nằm trong D:\code\TKXDPM.20261-07\Programming. Chạy mọi lệnh npm/docker compose từ thư mục Programming. Các thư mục apps, database, scripts và tests trong tài liệu này đều tương đối với Programming. Nhánh coding feature/customer-checkout được tạo từ main theo Release Flow. Thay đổi thiết kế đang làm dở được giữ riêng ở local, không nằm trong commit coding. Đưa tính năng vào main qua pull request và review của nhóm.

## Docker trên ổ F

Docker Desktop đã lưu toàn bộ đĩa dữ liệu WSL tại F:\DockerData\DockerDesktopWSL. Bộ lệnh dự án được đóng gói tại F:\DockerData\AIMS\commands; bản nguồn nằm trong [docker/](docker/README.md). Các lệnh npm run db:up, db:stop, db:status và db:backup gọi chung script này. Backup được lưu trên ổ F.

## Cài dependencies khi repo nằm trên USB

Ổ D hiện là USB Kingston DataTraveler. Không nên cài hàng chục nghìn file dependencies trực tiếp lên USB. `npm run setup` tạo junction `Programming/node_modules` tới `%LOCALAPPDATA%\AIMS\TKXDPM.20261-07\Programming\node_modules` trên SSD C, rồi cài theo lockfile với cache ưu tiên. Đây chỉ là dependencies; mã nguồn vẫn nằm trong Programming trên ổ D. Docker tiếp tục lưu trên ổ F.

Sau khi đã cài thành công, không cần chạy lại setup/npm ci mỗi lần mở dự án; chạy `npm run db:up`, `npm run db:setup` và `npm run dev`. Chỉ chạy lại setup khi lockfile thay đổi hoặc cài trên máy mới. Kiểm tra audit tách riêng bằng `npm audit` khi cần.

Nếu chỉ cần tạo lại liên kết cache mà chưa cài dependencies:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/use-ssd-cache.ps1
```

Bản cài dở trên USB được giữ tại `.npm-incomplete-<thời điểm>` và được Git bỏ qua. Script không tắt antivirus hoặc thay đổi cấu hình bảo mật Windows.