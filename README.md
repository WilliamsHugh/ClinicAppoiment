# Health&Human · Clinic Appointment System

Hệ thống đặt lịch khám gồm ứng dụng Flutter cho bệnh nhân và Next.js cho bác sĩ, nhân viên, quản trị viên. Cả hai dùng chung API Gateway. Năm dịch vụ nghiệp vụ sở hữu năm database PostgreSQL riêng.

## Chạy lần đầu trên Windows, Linux hoặc macOS

- **Windows 10/11 x64** · Dùng lệnh PowerShell dưới đây để tự cài Android Emulator và mở cả hai giao diện.
- **Linux** · [Chuẩn bị máy ảo](docs/android-setup.md) rồi dùng [một lệnh Compose](#mở-web-và-flutter-cùng-lúc-trên-linux).
- **macOS hoặc cần hot reload** · [Mở web và chạy Flutter trong terminal](apps/patient-app/README.md#chạy-flutter-với-hot-reload).

## Mở Web và Flutter cùng lúc trên Windows

Cài [Git, Flutter và JDK 17](docs/android-setup.md#windows-10-hoặc-11-x64), Node.js 22.13+ kèm npm và Docker Desktop dùng Linux containers. Mở **PowerShell tại thư mục gốc repo** và chọn một lệnh.

| Môi trường | Mở Docker, web và app | Web quản lý | Dừng container |
| --- | --- | --- | --- |
| Demo cục bộ | `npm.cmd run start:demo` | [15174](http://localhost:15174/auth) | `npm.cmd run stop:demo` |
| Supabase thật | `npm.cmd run start:supabase` | [25174](http://localhost:25174/auth) | `npm.cmd run stop:supabase` |

Lần đầu, script tải các gói Android còn thiếu và tạo máy ảo nếu chưa có. Đọc và xác nhận giấy phép Google khi được hỏi. [Xem cách chọn máy ảo, bật ảo hóa và build lại](docs/docker-setup.md#khởi-động-trên-windows). **Dừng Demo sẽ mất thay đổi trong database tạm.** Bản Supabase cần [`.env` và CA](docs/docker-setup.md#c-kết-nối-các-database-hiện-có) và ghi lên database thật.

## Mở Web và Flutter cùng lúc trên Linux

Mở Docker Desktop hoặc Docker Engine. Cần Git, Node.js 22, npm, Docker Compose hỗ trợ provider, Flutter, Android SDK, JDK 17, `xdg-open` và một máy ảo Android. Đã kiểm tra với Compose 5.3.1 và Flutter 3.47.3. Chạy `npm ci` một lần từ **thư mục gốc repo** sau khi clone.

Chọn môi trường rồi chạy lệnh tương ứng. Compose mở trình duyệt, khởi động máy ảo nếu cần và cài app bệnh nhân.

| Môi trường | Lệnh mở web và Android | Web quản lý | Gateway |
| --- | --- | --- | --- |
| Demo cục bộ | `docker compose -f compose.demo.yaml create` | [15174](http://localhost:15174/auth) | [18080](http://127.0.0.1:18080/health) |
| Supabase thật | `docker compose -f compose.supabase.yaml create` | [25174](http://localhost:25174/auth) | [28080](http://127.0.0.1:28080/health) |

**Bản Supabase ghi lên năm database thật.** Chuẩn bị [`.env` và chứng chỉ CA](docs/docker-setup.md#c-kết-nối-các-database-hiện-có) trước khi dùng. Bản Demo dùng dữ liệu cục bộ và không yêu cầu cấu hình Supabase.

Có thể chạy đồng thời **Health&Human Demo** và **Health&Human Supabase**. Hai bản có phiên đăng nhập riêng. Hai bản trên máy trình diễn dùng cùng bộ mẫu phân khoa tại thời điểm khởi tạo. Các thay đổi mới chỉ áp dụng cho bản đang dùng.

- [Chạy Flutter riêng, hot reload và kết nối điện thoại USB](apps/patient-app/README.md)
- [Chạy Web quản lý và chọn tài khoản theo vai trò](apps/clinic-management-web/README.md)
- [Tìm mật khẩu mẫu, chọn khóa MFA và khôi phục dữ liệu](docs/docker-setup.md#bộ-mẫu-phân-công-theo-khoa)

### Kiểm tra và dừng

| Bản chạy | Xem container | Dừng |
| --- | --- | --- |
| Demo | `docker compose -p hh-show ps` | `docker compose -f compose.demo.yaml down` |
| Supabase | `docker compose -p hh-supabase ps` | `docker compose -f compose.supabase.yaml down` |

Dừng Demo sẽ mất các thay đổi kể từ lần khởi động database tạm. Khi khởi động lại, Demo khôi phục bộ mẫu riêng nếu có trên máy. Dừng bản Supabase giữ nguyên dữ liệu trên cloud.

### Chạy riêng Flutter khi sửa mã

Nếu bản Demo ở cổng 18080 đã chạy, dùng lệnh dưới đây trong Bash/Zsh từ gốc repo. Trên Windows dùng [lệnh PowerShell](apps/patient-app/README.md#3-windows-powershell). Thay `emulator-5554` bằng ID từ `flutter devices`.

```sh
ORG_GRADLE_PROJECT_hhDesktopVariant=demo \
PATIENT_APP_API_BASE_URL=http://10.0.2.2:18080 \
npm run dev:patient -- --device emulator-5554
```

Xem [lệnh tương ứng cho Supabase và cách gọi trực tiếp `flutter run`](apps/patient-app/README.md#chạy-flutter-với-hot-reload).

## Chạy demo để kiểm thử

Các lệnh sau dùng project `hh-demo` riêng, web 5174 và Gateway 8080. Chạy từ gốc repo với Docker Compose hỗ trợ `include` và `!reset`. `npm run demo:test` ghi dữ liệu tổng hợp vào database tạm.

```sh
npm ci
npm run demo:up
npm run demo:health
npm run demo:test
```

Mở [Web quản lý](http://localhost:5174/auth) hoặc [Swagger của Gateway](http://127.0.0.1:8080/docs/). Tài khoản tổng hợp được tạo trong `.local-demo/fixtures.env`, cách đăng nhập và dùng TOTP có trong [kịch bản demo](docs/demo-scenarios.md).

`demo:up` xây dựng bảy container ứng dụng và ba container hỗ trợ thử nghiệm. Dữ liệu tạm nằm trong RAM, độc lập với `.env` và Supabase của nhóm. **Dừng PostgreSQL hoặc chạy `npm run demo:down` sẽ xóa dữ liệu demo.**

| Mục đích | Lệnh |
| --- | --- |
| Trạng thái container | `npm run demo:status` |
| Từ đặt lịch đến chốt bệnh án và đọc thông báo | `npm run demo:test` |
| Hai người tranh một khung giờ và phục hồi khi Notification ngừng chạy | `npm run demo:resilience` |
| MFA, thu hồi phiên, phân quyền và hàng đợi STAFF | `npm run demo:web` |
| Đặt, đổi, hủy lịch bằng mã Flutter, cần Flutter SDK | `npm run demo:patient` |
| Kiểm thử tích hợp trên PostgreSQL tạm khác | `npm run test:postgres` |

Chạy từng kịch bản theo thứ tự để tránh dùng lại mã TOTP hoặc tắt dịch vụ khi bài khác đang chạy. `npm run demo:patient` chạy kiểm thử Flutter. Để mở app với Gateway 8080, xem [hướng dẫn cho môi trường kiểm thử](apps/patient-app/README.md#môi-trường-kiểm-thử-mặc-định).

## Đọc và phát triển tiếp

- [Hướng dẫn Docker](docs/docker-setup.md) giải thích các chế độ chạy. `docker compose up` ở gốc và `npm run docker:up` dùng cấu hình thật. Tránh chạy trùng worker với `hh-supabase`.
- [Kiến trúc microservice](docs/microservices-architecture.md) mô tả ranh giới dữ liệu và luồng gọi. [Thiết kế hệ thống](docs/system-design.md) giải thích các quyết định nghiệp vụ.
- [Kết quả kiểm thử](docs/integration-test-report.md), [đối chiếu database](docs/database-audit-report.md) và [việc còn lại](docs/microservices-audit-report.md) ghi rõ phạm vi đã kiểm tra.
- [Chỉ mục tài liệu](docs/README.md) và [quy trình Git](docs/git-workflow.md) dành cho người tiếp tục phát triển.
