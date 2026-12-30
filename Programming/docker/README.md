# Docker AIMS

Chạy được trên mọi máy có Docker Desktop, từ thư mục `Programming/`:

```powershell
npm run db:up
npm run db:status
npm run db:backup
npm run db:stop
```

- Cổng trên máy: `AIMS_DB_PORT` trong `.env`; nếu không có thì lấy theo `DATABASE_URL`; mặc định 55432. Gọi thẳng `docker compose up` thì chỉ `AIMS_DB_PORT` có tác dụng.
- Bản sao lưu ghi vào `AIMS_BACKUP_DIR` nếu có đặt; nếu không thì `D:\DockerData\AIMS\backups` khi thư mục đó tồn tại; còn lại là `AIMS-backups` trong thư mục người dùng.

## Lưu ý

- `db:up` chạy PostgreSQL và chờ đến khi sẵn sàng. `db:stop` dừng container nhưng giữ nguyên dữ liệu.
- `db:backup` xuất cơ sở dữ liệu ở dạng custom của PostgreSQL. Bản tạm cùng tên còn trong `/tmp` của container đến khi container được tạo lại.
- Compose dùng tên dự án `aims-coding`. Đổi tên này thì Docker sẽ tạo container và volume mới, không thấy dữ liệu cũ.
- Bộ lệnh này không có lệnh nào xóa volume hoặc xóa dữ liệu.
