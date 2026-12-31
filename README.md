# Health&Human · Clinic Appointment System

Hệ thống đặt lịch khám gồm ứng dụng Flutter cho bệnh nhân và Next.js cho bác sĩ, nhân viên, quản trị viên. Cả hai dùng chung API Gateway. Năm dịch vụ nghiệp vụ sở hữu năm database PostgreSQL riêng.

## Mở Web và Flutter cùng lúc trên Linux

Mở Docker Desktop. Sau khi đã chạy `npm ci` lần đầu, từ thư mục gốc chạy

```sh
docker compose -f compose.demo.yaml create
```

Lệnh mở [Web quản lý](http://localhost:15174/auth) và app bệnh nhân trên Android Emulator. Cần Flutter, Android SDK, JDK 17 và một máy ảo. Tài khoản riêng nằm trong `.local-demo/desktop/fixtures.env`. Xem [cách chạy, kiểm tra và dừng demo](docs/docker-setup.md#demo-trên-desktop-linux). Lệnh `docker compose up` ở gốc dùng database đã cấu hình.

## Chạy demo để kiểm thử

Cần Node.js 22, npm, Docker và Docker Compose có hỗ trợ `include` và `!reset`. Mở Docker rồi chạy từ thư mục gốc.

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

Chạy từng kịch bản theo thứ tự để tránh dùng cùng mã TOTP hoặc tắt dịch vụ khi bài khác đang chạy. Flutter chạy trên thiết bị hoặc máy ảo Android ngoài Compose.

## Đọc và phát triển tiếp

- [Hướng dẫn Docker](docs/docker-setup.md) phân biệt demo với chế độ kết nối năm database có sẵn. `npm run docker:up` dùng cấu hình thật và khởi động cả worker.
- [Kiến trúc microservice](docs/microservices-architecture.md) mô tả ranh giới dữ liệu và luồng gọi. [Thiết kế hệ thống](docs/system-design.md) giải thích các quyết định nghiệp vụ.
- [Kết quả kiểm thử](docs/integration-test-report.md), [đối chiếu database](docs/database-audit-report.md) và [việc còn lại](docs/microservices-audit-report.md) ghi rõ phạm vi đã kiểm tra.
- [Chỉ mục tài liệu](docs/README.md) và [quy trình Git](docs/git-workflow.md) dành cho người tiếp tục phát triển.
