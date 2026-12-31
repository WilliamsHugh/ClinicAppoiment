# Health&Human · Web quản lý phòng khám

Ứng dụng Next.js dành cho **DOCTOR**, **STAFF** và **ADMIN**. Bệnh nhân dùng [Flutter Android](../patient-app/README.md).

## Mở web

Nếu hệ thống đã chạy, mở đúng liên kết bên dưới. Nếu chưa, làm theo [hướng dẫn chuẩn bị](../../README.md) rồi chạy một lệnh từ **thư mục gốc repo** trên Windows hoặc Linux. Các lệnh này mở cả web và app Android.

| Môi trường | [Windows PowerShell](../../docs/docker-setup.md#khởi-động-trên-windows) | Linux | Đăng nhập | Gateway |
| --- | --- | --- | --- | --- |
| Demo cục bộ | `npm.cmd run start:demo` | `docker compose -f compose.demo.yaml create` | [localhost:15174/auth](http://localhost:15174/auth) | 18080 |
| Supabase thật | `npm.cmd run start:supabase` | `docker compose -f compose.supabase.yaml create` | [localhost:25174/auth](http://localhost:25174/auth) | 28080 |

Nếu chỉ dùng web hoặc muốn chạy Flutter thủ công trên **Windows, macOS hoặc Linux**, làm theo [bước 1 cho PowerShell hoặc Bash/Zsh](../patient-app/README.md#1-khởi-động-backend-và-web) rồi mở liên kết tương ứng trong bảng. Môi trường [kiểm thử tự động](../../docs/demo-scenarios.md) dùng `npm run demo:up` trong terminal mới với web 5174 và Gateway 8080.

## Đăng nhập trên máy trình diễn

Dùng `admin@hh-demo.test`, `staff1@hh-demo.test` đến `staff3@hh-demo.test`, hoặc `doctor1@hh-demo.test` đến `doctor4@hh-demo.test`. Xem [mật khẩu, MFA và bảng phân công](../../docs/docker-setup.md#bộ-mẫu-phân-công-theo-khoa). Mở hồ sơ trình duyệt riêng cho từng vai trò.

Tại **Tài khoản**, admin chọn **Đổi vai trò** cho tài khoản đã đăng ký hoặc **Phân công** cho nhân viên hiện có. Chọn **Nhân viên tiếp đón**, chọn khoa bắt buộc, đánh dấu bác sĩ phụ trách riêng nếu cần và nhập mã TOTP mới để xác nhận. Khi chuyển bác sĩ sang nhân viên khác, gỡ phân công cũ trước. Thay đổi vai trò hoặc phân công sẽ thu hồi các phiên của tài khoản được chỉnh sửa.

Để kiểm thử bằng tài khoản mẫu Supabase, vào **Tài khoản → Tạm tắt TOTP đăng nhập** và xác nhận bằng mã ADMIN mới. Nút **Bật lại TOTP đăng nhập** kết thúc sớm thời hạn 2 giờ. Xem [phạm vi và điều kiện kiểm thử](../../docs/docker-setup.md#totp-đăng-nhập-khi-kiểm-thử).

## Phát triển và kiểm thử

Từ gốc repo, sau `npm ci`, chạy `npm run dev:clinic` khi Gateway phát triển đã sẵn sàng ở cổng 8080 và cổng 5174 còn trống. Web đọc `NEXT_PUBLIC_API_BASE_URL` khi build. Chỉ cấu hình địa chỉ Gateway cho frontend. Hai lệnh desktop đã chọn cổng và CORS tương ứng.

```sh
npm run lint -w @clinic/clinic-management-web
npm test -w @clinic/clinic-management-web
```

Xem [hồ sơ khám](src/features/medical_records/README.md) và [thông báo](src/features/notifications/README.md).
