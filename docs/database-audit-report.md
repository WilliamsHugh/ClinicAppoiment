# Đối chiếu năm database ngày 14/12/2026

**Kết luận.** Cả năm kết nối Supabase đã hoạt động lại qua TLS có xác minh chứng chỉ. Các bảng và cột trong phạm vi so sánh khớp với bản dựng sạch. User thiếu một trigger, User và Medical Record có khác biệt trong lịch sử migration. Dùng database tạm cho buổi trình diễn và giữ nguyên năm database hiện có.

## Cách đối chiếu

[Script đối chiếu](../scripts/demo/audit.mjs) lấy cấu hình năm dịch vụ từ Compose tại gốc, kết nối lần lượt tới từng database và bắt đầu transaction `READ ONLY`. Script đọc catalog PostgreSQL cùng version và checksum trong `schema_migrations` nếu có, rồi rollback. Phía tham chiếu là năm database PostgreSQL 16 đã chạy migration từ image demo.

```sh
npm run demo:up
npm run db:audit
```

Lệnh thứ hai cần `.env` và file CA đúng như [hướng dẫn Docker](docker-setup.md). Để chạy demo hoàn toàn offline sau khi đã tải image và package, bỏ qua bước đối chiếu cloud. Mã thoát `0` là không thấy khác biệt trong phạm vi đã kiểm tra, `1` là có khác biệt, `2` là không hoàn tất phép kiểm tra. Lần đối chiếu này trả `1`.

## Kết quả theo dịch vụ

Bảng dùng định dạng **Supabase / demo** ở hai cột cuối. Cột ràng buộc tính khóa chính, unique, foreign key, exclusion và check. Bảng migration nằm trong tổng nếu thuộc schema dịch vụ.

| Dịch vụ | Bảng | Cột | Ràng buộc | Index | Trigger | Version ghi nhận |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| User | 8 | 71 | 27 | 23 | 1 / 2 | 1 / 5 |
| Doctor | 4 | 29 | 11 | 9 | 0 / 0 | 0 / 0 |
| Appointment | 6 | 44 | 13 | 12 | 0 / 0 | 2 / 2 |
| Medical Record | 9 | 69 | 15 | 14 | 0 / 0 | 1 / 4 |
| Notification | 5 | 33 | 9 | 6 | 0 / 0 | 1 / 1 |
| Tổng | 32 | 246 | 75 | 64 | 1 / 2 | 5 / 12 |

Không phát hiện khác biệt trong kiểu cột, nullability, giá trị mặc định, định nghĩa ràng buộc và index đã so sánh. Không thấy foreign key ra ngoài schema ở năm miền. Kết quả này không chứng minh đầy đủ chính sách quyền, RLS, nội dung function, extension, dữ liệu hoặc hiệu năng.

## Sai lệch và tác động

### User

- Thiếu `on_user_role_became_patient` so với [migration tạo hồ sơ khi đổi vai trò](../infrastructure/supabase/user-service/migrations/20260928_ensure_patient_profile_for_role.sql). Chuyển một tài khoản có sẵn sang PATIENT có thể thiếu hồ sơ cần để đặt lịch. Đây là rủi ro suy ra từ schema. Chưa thực hiện thao tác đổi vai trò trên cloud.
- Sổ migration chỉ có `005_session_and_mfa_binding`. Chưa có dòng cho `001_base_schema`, `002_ensure_patient_profile_for_role`, `003_session_mfa_schema` và `004_mfa_challenge_backoff`.
- Một dòng lịch sử bị thiếu không chứng minh toàn bộ SQL tương ứng chưa chạy. Cần đối chiếu hiệu ứng thật trên bản sao trước khi chạy [migration runner](../services/user-service/src/migrate.ts).

### Medical Record

- Checksum `001_m2_record_completion_outbox` khác bản hiện tại. [Runner](../services/medical-record-service/src/migrate.ts) kiểm tra SHA-256 và dừng khi checksum thay đổi.
- Thiếu dòng `002_m2_clinical_grants_and_finalization`, `003_m2_grant_proof_consumption` và `004_m2_idempotency_requests`.
- Khi cần dùng cloud trong tương lai, truy lại SQL gốc đã chạy, thử nâng cấp trên một bản sao rồi tạo migration bổ sung nếu cần. Không sửa checksum hoặc thêm version thủ công chỉ để làm sạch báo cáo.

### Doctor, Appointment và Notification

Doctor dùng [schema SQL chạy lặp](../infrastructure/supabase/doctor-service/schema.sql), không có lịch sử version để kiểm chứng nguồn gốc. [Appointment](../infrastructure/supabase/appointment-service/schema.sql) có hai version trùng nhau nhưng thiếu checksum cho phép đối chiếu nội dung từng phiên bản. Notification khớp version và checksum hiện có.

## Phạm vi kiểm chứng migration

`npm run test:postgres` tạo server tạm khác, chạy năm bộ migration hai lần rồi chạy 30 test tích hợp và gỡ server. `demo:up` cũng đã được chạy lặp khi còn dữ liệu. Các bước này xác nhận tạo mới và chạy lặp trên môi trường cục bộ. Đường nâng cấp từ lịch sử cloud bị lệch vẫn chưa được kiểm chứng. Không thực hiện DDL, seed, reset hoặc sửa lịch sử trên Supabase.
