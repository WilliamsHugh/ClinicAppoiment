# Tài liệu Health&Human

## Chạy dự án

Từ gốc repo, chọn lệnh Windows hoặc Linux để mở cả Web quản lý và app Android. Trên macOS, dùng hướng dẫn chạy Flutter thủ công.

| Mục đích | Lệnh hoặc hướng dẫn |
| --- | --- |
| Cài Flutter, Android Studio, tải ảnh Android và tạo máy ảo | [Windows, Linux và macOS](android-setup.md) · [Lỗi không thấy máy](android-setup.md#khi-không-thấy-máy-ảo) |
| Mở Web và chạy Flutter thủ công | [PowerShell, Bash và Zsh](../apps/patient-app/README.md#chạy-flutter-với-hot-reload) |
| Demo cục bộ · Web 15174 · Gateway 18080 | [Windows `npm.cmd run start:demo`](docker-setup.md#khởi-động-trên-windows) · [Linux `docker compose -f compose.demo.yaml create`](docker-setup.md#demo-trên-desktop-linux) |
| Supabase thật · Web 25174 · Gateway 28080 | [Windows `npm.cmd run start:supabase`](docker-setup.md#khởi-động-trên-windows) · [Linux `docker compose -f compose.supabase.yaml create`](docker-setup.md#supabase-trên-desktop-linux) |
| Chạy Flutter riêng, chọn máy ảo, hot reload, dùng điện thoại | [README Flutter](../apps/patient-app/README.md) |
| Đăng nhập theo vai trò trên trình duyệt | [README Web](../apps/clinic-management-web/README.md) |
| Gửi mật khẩu tạm qua email và xác minh Authenticator theo vai trò | [API và cấu hình khôi phục mật khẩu](password-recovery.md) |
| Tài khoản, MFA và dữ liệu sau khi dừng Docker | [Bộ mẫu trên máy trình diễn](docker-setup.md#bộ-mẫu-phân-công-theo-khoa) |
| Kiểm thử với Web 5174 và Gateway 8080 | [Môi trường hh-demo](docker-setup.md#a-demo-độc-lập) · [Kịch bản kiểm thử](demo-scenarios.md) |

Bản Supabase có thể ghi lên dữ liệu thật. Để thử quy trình từ đầu, dùng Demo cục bộ. Xem [chuẩn bị và dừng từng bản](../README.md).

## Kiến trúc và bằng chứng

| Cần biết | Đọc |
| --- | --- |
| Vì sao hệ thống chia thành năm miền, vai trò từng ứng dụng | [Thiết kế hệ thống](system-design.md) |
| Sơ đồ container, quyền sở hữu dữ liệu, nơi đọc mã | [Kiến trúc microservice](microservices-architecture.md) |
| API nào chạy đồng bộ, sự kiện nào xử lý sau khi ghi | [Giao tiếp dịch vụ](service-communication.md) |
| Chống trùng lịch, retry, deduplication và giới hạn | [Khả năng chịu lỗi](fault-tolerance.md) |
| Phần đã kiểm chứng, phần cần xử lý tiếp | [Rà soát kiến trúc](microservices-audit-report.md) |
| Khác biệt giữa migration sạch và năm database đã resume | [Rà soát database](database-audit-report.md) |
| Kiểm thử theo vai trò và tương tác giữa các service | [6 luồng và 33 ca](business-test-plan.md) · [Phiếu kết quả CSV](business-test-runs.csv) |
| Lệnh và kết quả, phạm vi test thật và test giả lập | [Báo cáo tích hợp](integration-test-report.md) |

## Tài liệu dùng khi thay đổi mã

- [Quy tắc repo](../.agents/rules.md), [quy trình Git](git-workflow.md) và [cấu trúc module backend](backend-module-structure.md).
- [API v1](api-contract.md) và [thiết kế v2](api-contract-v2.md). Phiên bản tài liệu v2 vẫn dùng prefix HTTP `/api/v1`.
- [Tra cứu User nội bộ](../services/user-service/INTERNAL-LOOKUP-CONTRACT.md) và [phạm vi bệnh nhân trong Appointment](../services/appointment-service/USER-PATIENT-SCOPE-CONTRACT.md).
- [Quy ước logging](logging-contract.md), [thiết kế cache](backend-cache-design.md) và [kiểm thử OpenAPI](../packages/openapi-contract-tests/LIVE-SMOKE-GUIDE.md).
- [Hợp đồng giao diện](ui-design-contract.md), [quy ước render Web](web-rendering-contract.md) và [Flutter Android](../apps/patient-app/README.md).

## Lịch sử

[Kho lưu trữ theo đợt](archive/README.md) giữ các kế hoạch đã dùng, báo cáo cũ, ảnh review, thiết kế ban đầu và trình tự hợp nhất các nhánh. Đọc báo cáo tích hợp ở trên khi cần tình trạng hiện tại.
