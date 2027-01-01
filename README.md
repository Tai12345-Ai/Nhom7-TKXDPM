# AIMS – An Internet Media Store

Cửa hàng trực tuyến bán sách, báo, CD và DVD. Bài tập lớn môn Thiết kế và xây dựng phần mềm, nhóm 07.

Khách mua hàng không cần tài khoản, thanh toán bằng VietQR hoặc PayPal. Nhân viên quản lý sản phẩm, duyệt đơn hàng và quản lý tài khoản tại khu vực riêng.

## Thành viên

| Họ và tên | MSSV | Use case chính | Use case phụ |
|---|---|---|---|
| Dương Thanh Minh | 20230047 | UC08 Đặt hàng | UC19 Quản lý tài khoản, UC20 Phân vai trò, UC21 Đặt lại mật khẩu |
| Ngô Vũ Minh | 20230084 | UC10 Thanh toán PayPal, UC18 Hoàn tiền | UC16 Duyệt đơn hàng, UC17 Từ chối đơn hàng |
| Vũ Tuấn Minh | 20230053 | UC11 Thêm, sửa, xóa sản phẩm | UC12 Điều chỉnh tồn kho, UC13 Xem lịch sử sản phẩm |
| Trần Hoài Nam | 20230054 | UC09 Thanh toán VietQR | UC14 Xem đơn chờ duyệt, UC15 Xem chi tiết đơn, UC22 Đăng nhập, UC23 Đổi mật khẩu |
| Đỗ Văn Tài | 20230062 | UC02 Tìm sản phẩm, UC04 Xem chi tiết sản phẩm | UC01 Xem danh sách sản phẩm, UC03 Lọc kết quả tìm kiếm (mở rộng UC02), UC05 Thêm vào giỏ, UC06 Xem giỏ hàng, UC07 Cập nhật giỏ hàng |

## Duyệt, tìm và lọc sản phẩm

Khi mở S01, khách duyệt danh mục và chuyển trang (UC01). Khách bấm **Tìm** để tìm theo tên hoặc loại (UC02). Nếu để trống từ khóa và bấm **Tìm**, AIMS tìm trên toàn danh mục đang bán.

**UC03 «extend» UC02** tại điểm **Hiển thị kết quả** sau bước 3 của UC02. Khách có thể xem kết quả ngay hoặc thu hẹp theo loại, khoảng giá hoặc cả hai. AIMS giữ từ khóa và thứ tự, lọc trên toàn bộ kết quả rồi hiện trang 1. **Bỏ lọc** khôi phục kết quả của lượt tìm hiện tại. Tìm mới xóa bộ lọc cũ.

Xem [đặc tả UC02 và UC03](Group07-SRS-VI.pdf#page=19), [thiết kế S01](Group07-SDD.pdf#page=43) và [các tình huống nghiệm thu](Programming/TESTING.md#kiem-tra-s01).

## Công nghệ

- Giao diện: Angular 21
- Máy chủ: NestJS 11, TypeScript 5.9, Node.js 24
- Cơ sở dữ liệu: PostgreSQL 17 chạy bằng Docker

## Chạy chương trình

Cần cài Node.js 24 và Docker Desktop.

```powershell
cd Programming
npm ci
Copy-Item .env.example .env
npm run db:up
npm run db:setup
npm run dev
```

Nếu đã có file `.env` thì bỏ qua lệnh `Copy-Item`.

- Cửa hàng: http://localhost:4200
- Khu vực nhân viên: http://localhost:4200/staff

VietQR và PayPal chỉ hoạt động khi `.env` có thông tin của cổng thanh toán. Cách cấu hình, tạo tài khoản quản trị đầu tiên và chạy cổng thanh toán giả lập: [Programming/README.md](Programming/README.md).

## Kiểm thử

Chạy trong thư mục `Programming/`:

| Lệnh | Nội dung |
|---|---|
| `npm run lint` | Kiểm tra kiểu dữ liệu, biến và import thừa |
| `npm test` | Unit test của máy chủ |
| `npm run test:web` | Unit test của giao diện |
| `npm run test:e2e` | Kiểm thử tích hợp, cần PostgreSQL đang chạy |
| `npm run test:ui:payments` | Kiểm thử trên trình duyệt với cổng thanh toán giả lập, cần PostgreSQL và Google Chrome |

GitHub Actions chạy các bước này cho mỗi pull request. Phân công và kết quả: [Programming/TESTING.md](Programming/TESTING.md).

## Cấu trúc thư mục

```text
Programming/
  apps/api/         Máy chủ NestJS
  apps/web/         Giao diện Angular
  database/         Migration và cấu trúc cơ sở dữ liệu
  docker/           Lệnh chạy PostgreSQL
  scripts/          Công cụ hỗ trợ
  tests/            Kiểm thử trình duyệt và bằng chứng chạy
Capstone Project/   Sơ đồ lớp và sơ đồ tuần tự của từng thành viên
DetailedDesign/     Thiết kế chi tiết
GoodDesign/         Đánh giá và cải tiến thiết kế
UnitTesting/        Bộ nộp kiểm thử đơn vị
```

## Tài liệu theo từng lab

| Lab | Tài liệu |
|---|---|
| Lab 07 – System Interface Design | [VietQR](DetailedDesign/SystemInterfaceDesign/VietQR/ClassDiagram/ClassSpecification.pdf), [PayPal](DetailedDesign/SystemInterfaceDesign/PayPal/ClassDiagram/ClassSpecification.pdf) |
| Lab 08 – User Interface Design | [Đặc tả màn hình](DetailedDesign/UserInterface/ScreenSpecifications.pdf), [Chuẩn giao diện](DetailedDesign/UserInterface/ScreenStandardization.pdf), [Sơ đồ chuyển màn hình](DetailedDesign/UserInterface/ScreenTransitionDiagram.png) |
| Lab 09 – Data Modelling | [Mô tả cơ sở dữ liệu](DetailedDesign/DataModelling/DatabaseDescription.pdf), [ERD](DetailedDesign/DataModelling/ERD.png), [Script SQL](DetailedDesign/DataModelling/aims.sql) |
| Lab 10 – Unit Testing | [Test plan](UnitTesting/TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.pdf) |
| Lab 11 – Design Concepts | [Báo cáo coupling và cohesion](GoodDesign/Group07-DesignConcepts.pdf) |
| Lab 12 – Design Principles | [Báo cáo SOLID](GoodDesign/Group07-DesignPrinciples.pdf) |
| Capstone – Đặc tả yêu cầu (SRS) | [Group07-SRS-VI](Group07-SRS-VI.pdf) |
| Capstone – Thiết kế phần mềm (SDD) | [Group07-SDD](Group07-SDD.pdf) |
| Capstone – Sơ đồ chi tiết theo thành viên | [Capstone Project](Capstone%20Project/) |
| Design Pattern | [Factory Method, Adapter và Strategy](GoodDesign/DesignPattern/README.md) |

## Quy trình làm việc

1. Tạo nhánh từ `main`, ví dụ `feature/...` hoặc `bugfix/...`.
2. Viết commit theo Conventional Commits.
3. Mở pull request về `main`. Nhóm review trước khi gộp.

Không commit file `.env` hoặc thông tin đăng nhập của cổng thanh toán.
