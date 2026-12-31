# Tài liệu Health&Human

Bắt đầu với [cách chạy Docker](docker-setup.md) và [kịch bản trình diễn](demo-scenarios.md). Mục tiêu hiện tại là kiểm chứng kiến trúc và quy trình nghiệp vụ trên máy cá nhân.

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
