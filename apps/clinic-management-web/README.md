# Health&Human · Web quản lý phòng khám

Ứng dụng Next.js dành cho **DOCTOR**, **STAFF** và **ADMIN**. Bệnh nhân dùng [Flutter Android](../patient-app/README.md).

## Mở web

Nếu hệ thống đã chạy, mở đúng liên kết bên dưới. Nếu chưa, làm theo [hướng dẫn chuẩn bị](../../README.md) rồi chạy một lệnh từ **thư mục gốc repo** trên Linux. Hai lệnh Compose này mở cả web và app Android.

| Môi trường | Lệnh | Đăng nhập | Gateway |
| --- | --- | --- | --- |
| Demo cục bộ | `docker compose -f compose.demo.yaml create` | [localhost:15174/auth](http://localhost:15174/auth) | 18080 |
| Supabase thật | `docker compose -f compose.supabase.yaml create` | [localhost:25174/auth](http://localhost:25174/auth) | 28080 |

Trên **Windows, macOS hoặc Linux**, làm theo [bước 1 cho PowerShell hoặc Bash/Zsh](../patient-app/README.md#1-khởi-động-backend-và-web) rồi mở liên kết tương ứng trong bảng. Nếu chỉ dùng web, dừng ở bước 1. Để chạy cả app, [cài Flutter và tạo máy ảo](../../docs/android-setup.md) rồi tiếp tục bước 2. Môi trường [kiểm thử tự động](../../docs/demo-scenarios.md) dùng `npm run demo:up` trong terminal mới với web 5174 và Gateway 8080.

## Đăng nhập trên máy trình diễn

Chọn email tương ứng trong `.local-demo/desktop/fixtures.env` ở gốc repo. Các tài khoản mẫu đã gộp dùng mật khẩu trong `M2_E2E_TEST_PASSWORD`.

| Vai trò | Biến chứa email |
| --- | --- |
| Bác sĩ | `M2_E2E_DOCTOR_EMAIL` |
| Nhân viên | `M2_E2E_STAFF_EMAIL` |
| Quản trị viên | `M2_E2E_ADMIN_EMAIL` |

Với ba tài khoản này, bản Demo dùng `M2_E2E_TEST_TOTP_SECRET` trong cùng file. Bản Supabase dùng khóa MFA riêng theo email tại `.local-demo/supabase/imported-logins.json`. Chọn mã sáu chữ số trong Authenticator cho đúng môi trường. Nếu vừa dùng mã, chờ mã mới. Mở cửa sổ riêng tư hoặc hồ sơ trình duyệt khác để đăng nhập đồng thời nhiều vai trò.

Các file riêng chỉ có trên máy đã chuẩn bị dữ liệu. Không chiếu file hoặc mã TOTP lên màn hình demo. [Hướng dẫn Docker](../../docs/docker-setup.md#bộ-mẫu-tại-thời-điểm-gộp) mô tả tài khoản trên máy mới và phạm vi đồng bộ.

## Phát triển và kiểm thử

Từ gốc repo, sau `npm ci`, chạy `npm run dev:clinic` khi Gateway phát triển đã sẵn sàng ở cổng 8080 và cổng 5174 còn trống. Web đọc `NEXT_PUBLIC_API_BASE_URL` khi build. Chỉ cấu hình địa chỉ Gateway cho frontend. Hai lệnh desktop đã chọn cổng và CORS tương ứng.

```sh
npm run lint -w @clinic/clinic-management-web
npm test -w @clinic/clinic-management-web
```

Xem [hồ sơ khám](src/features/medical_records/README.md) và [thông báo](src/features/notifications/README.md).
