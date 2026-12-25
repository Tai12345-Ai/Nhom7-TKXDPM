# Docker AIMS — ổ D

Docker Desktop hiện dùng WSL disk image tại `D:\DockerData\DockerDesktopWSL\disk\docker_data.vhdx`.
Registry của distro docker-desktop cũng trỏ tới `D:\DockerData\DockerDesktopWSL\main`.
Image, container và named volume của các dự án được Docker quản lý trong đĩa dữ liệu này; không cần đổi PostgreSQL sang bind mount Windows.

Bản nguồn các lệnh nằm trong `Programming/docker/`. Bản đóng gói để chạy nằm tại `D:\DockerData\AIMS\commands`.

```powershell
cd D:\DockerData\AIMS\commands
powershell -NoProfile -ExecutionPolicy Bypass -File .\aims-docker.ps1 Up
powershell -NoProfile -ExecutionPolicy Bypass -File .\aims-docker.ps1 Status
powershell -NoProfile -ExecutionPolicy Bypass -File .\aims-docker.ps1 Logs
powershell -NoProfile -ExecutionPolicy Bypass -File .\aims-docker.ps1 Backup
powershell -NoProfile -ExecutionPolicy Bypass -File .\aims-docker.ps1 Stop
```

`Up` chạy PostgreSQL và chờ healthy. `Stop` giữ nguyên dữ liệu. `Config` kiểm tra Compose. `Backup` xuất PostgreSQL dạng custom vào `D:\DockerData\AIMS\backups` qua docker cp để giữ nguyên byte trên PowerShell 5.1. Bản dump tạm cùng tên còn ở /tmp trong container đến khi container được tạo lại.

Compose dùng project name `aims-coding` để dùng đúng container/volume hiện có kể cả khi chạy từ thư mục lệnh ngoài repo. Không có lệnh xóa volume, prune hoặc reset dữ liệu trong bộ lệnh này.

Sau khi sửa `Programming/compose.yaml` hoặc script, cập nhật bản đóng gói:

```powershell
Copy-Item D:\repo\TKXDPM.20261-07\Programming\compose.yaml D:\DockerData\AIMS\commands\compose.yaml
Copy-Item D:\repo\TKXDPM.20261-07\Programming\docker\* D:\DockerData\AIMS\commands\ -Force
```

Bản ghi nhận cấu hình ổ D được kiểm tra ngày 21/12/2026 (dời từ ổ F). Khi cài lại Docker Desktop, kiểm tra Settings → Resources → Advanced → Disk image location vẫn trỏ vào `D:\DockerData\DockerDesktopWSL`.
