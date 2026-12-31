# Giao tiếp giữa các dịch vụ

## Luồng đặt lịch

```mermaid
sequenceDiagram
    actor P as PATIENT
    participant G as Gateway
    participant U as User
    participant D as Doctor
    participant A as Appointment
    participant N as Notification
    P->>G: GET available-slots theo ngày
    G->>U: Xác minh phiên khi cần
    G->>D: Xem giờ trống
    D->>A: occupied-slots
    A-->>D: Khoảng thời gian đang được giữ
    D-->>G: Giờ có thể đặt
    G-->>P: 200
    P->>G: POST appointments với Idempotency-Key
    G->>A: Chuyển yêu cầu và danh tính đã xác minh
    A->>U: Ánh xạ người dùng sang bệnh nhân
    A->>D: verify-slot
    A->>A: Ghi lịch, lịch sử, khóa idempotency và outbox
    A-->>G: 201 hoặc 409 nếu tranh chỗ
    G-->>P: Kết quả đặt
    opt Đã commit lịch
        A-)N: Worker gửi appointment.created
        N->>A: Đối chiếu reminder-context
        N->>N: Ghi eventId và hiệu ứng hợp lệ
    end
```

Lấy khung giờ là thao tác đọc. Khi ghi, Appointment kiểm tra lại điều kiện và giữ lịch bằng transaction của chính mình. Vòng gọi Doctor → Appointment khi đọc và Appointment → Doctor khi ghi dùng hai endpoint khác nhau. `verify-slot` không gọi ngược lại luồng tạo lịch.

## Luồng chốt bệnh án

```mermaid
sequenceDiagram
    actor B as Bác sĩ
    participant G as Gateway
    participant U as User
    participant R as Medical Record
    participant A as Appointment
    participant N as Notification
    B->>G: Xác minh TOTP cho quyền mở ca
    G->>U: Challenge và proof
    B->>G: Xin quyền lâm sàng
    G->>R: Yêu cầu grant cho ca
    R->>U: Kiểm tra phiên và proof
    R->>A: Xác minh ca khám
    R-->>G: Grant có giới hạn
    G-->>B: Quyền dùng cho ca này
    B->>G: Ghi bản nháp và lấy ngữ cảnh chốt
    G->>R: Kiểm tra phiên bản và nội dung
    B->>G: Xác minh TOTP cho lần chốt
    G->>U: Proof mới gắn với thao tác
    B->>G: Chốt bệnh án
    G->>R: Finalize
    R->>U: Kiểm tra bằng chứng
    R->>R: Commit FINAL, audit và outbox
    R-->>G: Bệnh án đã chốt
    G-->>B: Kết quả
    R-)A: complete-from-record
    A->>A: Ghi completion và COMPLETED
    R-)N: Sự kiện bệnh án
```

Sơ đồ rút gọn phần tìm kiếm, tra cứu danh tính và các phản hồi HTTP. Hai lệnh từ outbox là công việc độc lập sau commit. Thứ tự gửi trên hình không phải cam kết thứ tự giao sự kiện.

## Tra cứu các phụ thuộc

Đường dẫn nội bộ bên dưới có prefix `/internal/v1`. Client luôn dùng Gateway và `/api/v1`.

| Bên gọi | Bên nhận | Ví dụ mục đích |
| --- | --- | --- |
| Gateway | User | `auth/verify` lấy danh tính và trạng thái phiên |
| User | Doctor, Appointment, Medical Record | Tra bác sĩ theo tài khoản, xác minh phạm vi bệnh nhân hoặc grant |
| Doctor | User, Appointment | Kiểm tra điều kiện tài khoản bác sĩ và lấy giờ đã giữ |
| Appointment | User, Doctor | Đối chiếu bệnh nhân, bác sĩ, khung giờ và dữ liệu hiển thị |
| Appointment | Medical Record, Notification | Xác minh nội dung liên quan đến ca, phát sự kiện thay đổi lịch |
| Medical Record | User, Doctor, Appointment | Xác minh phiên, proof, bác sĩ và điều kiện của ca, gửi lệnh hoàn tất |
| Medical Record | Notification | Gửi thay đổi bệnh án với ID sự kiện |
| Notification | Appointment | `appointments/{id}/reminder-context` xác định hiệu lực trước khi nhắc |

**Quyền ở biên.** [Proxy](../gateway/api-gateway/src/modules/routing/proxy.ts) bỏ các header tự khai như `X-User-Id`, `X-Role`, `X-Session-Id` và `X-Internal-Token`. Dịch vụ lấy danh tính từ ngữ cảnh do Gateway ghi lại. Giữa các service, kiểm tra token nội bộ và phạm vi caller là trách nhiệm của provider. [Báo cáo rà soát](microservices-audit-report.md) nêu giới hạn khi chia sẻ token và tin cậy mạng nội bộ.

**Truy vết.** Một `X-Request-Id` cho phép nối log Gateway, Appointment và Doctor trên đường xác minh slot. Khi xử lý sau commit, đối chiếu bằng `eventId` và ID bản ghi. Không suy diễn rằng mọi worker đã có distributed tracing. Xem [quy ước log](logging-contract.md).
