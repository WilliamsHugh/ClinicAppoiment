# Biên bản refactor backend

- Nhánh làm việc: `feat/m2-integration-006-backend-api-v2`, base `2603b5d`.
- TV1 / `M2-INTEGRATION-006`: Gateway, tài liệu cấu trúc, kiểm tra tích hợp contract.
- TV2 / `M2-USER-005`: auth, sessions, MFA, users, patients và internal APIs của User Service.
- TV3 / `M2-BOOKING-007`: modules của Doctor và Appointment Service.
- TV4 / `M2-RECORD-005`: modules của Medical Record và Notification Service.
- Các module vẫn dùng repository/service nghiệp vụ hiện có. Đợt này không thay schema database hoặc thiết kế lại API.

## Kết quả xác minh refactor

Chạy trên Linux, trên cây refactor từ base `2603b5d`. Các lệnh `npm run lint -w <workspace>`, `npm run build -w <workspace>`, `npm test -w <workspace>` đã thực hiện cho Gateway và năm service:

| Workspace | Test đạt | Test skip | Lint/build |
| --- | ---: | ---: | --- |
| `@clinic/api-gateway` | 56 | 0 | Đạt |
| `@clinic/user-service` | 90 | 0 | Đạt |
| `@clinic/doctor-service` | 63 | 2 | Đạt |
| `@clinic/appointment-service` | 81 | 13 | Đạt |
| `@clinic/medical-record-service` | 48 | 7 | Đạt |
| `@clinic/notification-service` | 30 | 5 | Đạt |
| `@clinic/openapi-contract-tests` | 103 | 0 | Không có script build/lint |

Tổng cộng 471 test đạt, 27 skip. User có thêm 8 test kiểm tra app composition; Appointment có thêm 3 ca kiểm tra startup/polling để bảo vệ hành vi khi tách bootstrap. Swagger document và các export tương thích vẫn được giữ.

Các test skip cần PostgreSQL disposable, HTTP provider hoặc cấu hình User provider tương ứng. Chưa chạy live smoke trên Supabase, chưa nghiệm thu E2E Web/Flutter, và chưa xác minh runtime trên Windows. Đây là kết quả kiểm tra refactor, không phải chứng nhận tất cả yêu cầu nghiệp vụ hoặc bảo mật đã hoàn thiện.
