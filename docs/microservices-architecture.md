# Kiến trúc microservice của Health&Human

Bản trình diễn gồm hai client, một API Gateway và năm dịch vụ nghiệp vụ. Flutter là client cài trên Android. Compose xây dựng bảy image ứng dụng gồm Web và sáu tiến trình backend. Mỗi backend có entrypoint, health check và tài liệu OpenAPI riêng.

```mermaid
flowchart LR
    P[Flutter · PATIENT] -->|HTTP| G
    W[Next.js · DOCTOR · STAFF · ADMIN] -->|HTTP| G
    G[API Gateway · 8080] --> U[User · 3001]
    G --> D[Doctor · 3002]
    G --> A[Appointment · 3003]
    G --> R[Medical Record · 3004]
    G --> N[Notification · 3005]
    U --> UA[Supabase Auth]
    U --> UD[(User DB)]
    D --> DD[(Doctor DB)]
    A --> AD[(Appointment DB)]
    R --> RD[(Record DB)]
    N --> ND[(Notification DB)]
```

Các mũi tên trên mô tả đường vào từ client và nơi ghi dữ liệu. [Sơ đồ trình tự](service-communication.md) bổ sung các lời gọi giữa dịch vụ. Cổng 3001–3005 nằm trong mạng Compose. Chỉ Web 5174 và Gateway 8080 là cổng ứng dụng được công bố ra máy chủ.

## Ai quyết định và lưu gì

| Miền | Dữ liệu sở hữu | Giới hạn |
| --- | --- | --- |
| [Gateway](../gateway/api-gateway/src/app.ts) | Cấu hình định tuyến, giới hạn lưu lượng, cache xác minh cục bộ | Không có database. Không tự ghi hồ sơ hoặc lịch |
| [User](../services/user-service/src/) | Tài khoản, bệnh nhân, vai trò, phiên, MFA và proof | Đầu mối duy nhất của Supabase Auth trong ứng dụng |
| [Doctor](../services/doctor-service/src/) | Bác sĩ, chuyên khoa, ca làm việc, nghỉ | Tính giờ trống dựa trên các khoảng giữ chỗ của Appointment |
| [Appointment](../services/appointment-service/src/) | Lịch hẹn, lịch sử trạng thái, idempotency, completion và outbox | Nơi quyết định cuối cùng khi giữ hoặc chuyển chỗ |
| [Medical Record](../services/medical-record-service/src/) | Quyền lâm sàng, bệnh án, đơn thuốc, phiên bản, audit và outbox | Kiểm tra ca, phiên và proof trước khi chốt |
| [Notification](../services/notification-service/src/) | Thông báo, sự kiện đã xử lý, nhắc hẹn và lịch sử chuyển phát | Không sửa lịch hẹn khi nhận sự kiện |

## Chứng minh tính độc lập

1. **Đường vào.** [Compose](../infrastructure/compose/docker-compose.yml) chỉ truyền URL Gateway cho bản build Web. APK nhận `API_BASE_URL`. Gateway định tuyến theo prefix và thay header danh tính từ client bằng dữ liệu đã xác minh.
2. **Dữ liệu.** Chế độ dùng Supabase cần năm project/database riêng. Demo tiết kiệm tài nguyên bằng một PostgreSQL 16 với năm database và năm role. Khi khởi tạo, script thu hồi quyền `CONNECT` mặc định và kiểm tra từng cặp role/database. Một sự cố tiến trình PostgreSQL vẫn tác động cả năm database demo.
3. **Hợp đồng.** Service sở hữu endpoint con, kiểm tra role và tài nguyên, OpenAPI, schema cùng migration. Thay đổi tương thích một endpoint con không yêu cầu cập nhật từng route ở Gateway.
4. **Tính độc lập khi có lỗi.** Dừng Doctor khiến yêu cầu đặt lịch thất bại có kiểm soát. Dừng Notification vẫn cho phép ghi lịch và gửi lại sau đó. Chạy `npm run demo:resilience` để đối chiếu.
5. **Quan sát.** `npm run demo:health` đo từng lần kiểm tra từ Gateway. Trang `/health` của Web dùng tài khoản ADMIN và chỉ hiển thị trạng thái công khai được phép. Log cho phép nối các bước đồng bộ theo request ID.

## Hạ tầng thử nghiệm

[Overlay demo](../infrastructure/compose/docker-compose.demo.yml) bổ sung PostgreSQL, GoTrue và bộ chuyển đường dẫn `/auth/v1` cho SDK Supabase. GoTrue dùng schema `auth` trong database User. Bộ chuyển chỉ phục vụ Auth cục bộ. Các dịch vụ nghiệp vụ vẫn dùng đúng image và đường gọi như cấu hình chính. Cổng tạm của PostgreSQL và Auth chỉ bind vào loopback để script chuẩn bị và đối chiếu dữ liệu.

Script tạo fixture, công cụ đối chiếu schema và bài test hộp trắng có thể đọc nhiều database thử nghiệm. Chúng chạy bên ngoài ứng dụng. Không đưa thông tin kết nối đó vào frontend, Gateway hoặc image. Xem [giới hạn của lần rà soát](microservices-audit-report.md).
