# Kiểm chứng tích hợp ngày 14/12/2026

**Phạm vi cố định** của Member 1, `M2-INTEGRATION-008`, là trình diễn kiến trúc microservice trên máy, đối chiếu schema ở chế độ chỉ đọc và dọn tài liệu. Đây là mã công việc cục bộ dùng để theo dõi đợt này. Nhánh `feat/m2-integration-008-local-demo` xuất phát từ `main` tại `84654ee` sau PR #22. Kết quả dưới đây áp dụng cho cây làm việc trên nhánh. Chưa có PR mới hoặc xác nhận nghiệm thu của nhóm.

## Mốc bàn giao

Giờ Việt Nam, ngày 14/12/2026. Dùng bảng này làm điểm tiếp tục nếu ngữ cảnh làm việc bị rút gọn.

| Mốc | Đầu ra | Điều kiện dừng |
| --- | --- | --- |
| 23:50 | Docker và kiểm thử | Có kết quả khởi động sạch, kiểm tra khởi động lặp, luồng khám, đặt trùng và phục hồi. Ghi rõ lần chạy nào còn chờ |
| 23:55 | Tài liệu | README dẫn đến hướng dẫn chạy, kịch bản demo, hai báo cáo rà soát, sơ đồ và kho lưu trữ |
| 23:58 | Bàn giao | Kiểm tra đường dẫn, diff, file nhạy cảm, trạng thái container và liệt kê đúng giới hạn |

Dừng ở ba mốc này. Các việc phát hiện thêm chỉ ghi vào [báo cáo rà soát](microservices-audit-report.md). Phạm vi không bao gồm triển khai cloud, sửa dữ liệu Supabase, mở PR, push, merge hoặc bổ sung chức năng mới.

## Bằng chứng theo môi trường

| Môi trường | Lệnh hoặc thao tác | Kết quả |
| --- | --- | --- |
| Node 22.23.2, npm 10.9.8 | `npm ci` và `npm run build` trên bản sao chỉ có mã, không có `.env` cá nhân | Đạt |
| Monorepo | `npm run lint`, `npm run build` | Đạt |
| Kiểm tra cấu hình | `npm run test:scripts` | 7 đạt, gồm phạm vi credential và cổng Compose |
| Test Node mặc định | `npm test` | 804 đạt, 35 bỏ qua do cần môi trường riêng |
| PostgreSQL 16 tạm | `npm run test:postgres` | 30/30 đạt trong 8 file. Cả năm migration runner chạy hai lượt. Bao gồm test giao tiếp HTTP và guard có dùng fixture |
| Docker, Web và Gateway | `npm run demo:web` | 5/5 đạt. Hai ca MFA/phiên/quyền quản trị, ba ca STAFF và đối chiếu SQL trong package tích hợp |
| OpenAPI runtime | `npm run demo:openapi` | 18/18 đạt, ba kiểm tra mỗi backend |
| Flutter | `flutter analyze`, `flutter test` | Analyzer sạch, 222 đạt, 4 ca yêu cầu Gateway chạy riêng |
| Flutter với Gateway thật | `npm run demo:patient` | 4/4 đạt, gồm xác thực, đọc slot, đặt, đổi, hủy, replay và widget lịch hẹn |
| Trình duyệt Chromium | Đăng nhập ADMIN, TOTP, dashboard, `/health` | Trang đọc được trạng thái cả năm dịch vụ. Bảy yêu cầu API quan sát được đều đi cổng 8080 |
| Android API 35 | Build APK debug với `API_BASE_URL=http://10.0.2.2:8080`, chạy máy ảo tạm | Đăng nhập PATIENT, danh sách bác sĩ, lịch, hồ sơ, thông báo và đặt lịch trả `201`. Tải lại danh sách trả `200` |
| Supabase | `npm run db:audit` | Kết nối TLS 5/5. Có khác biệt metadata, xem [bảng đối chiếu](database-audit-report.md) |

Các nhóm chạy riêng 30 + 5 chính là 35 ca bỏ qua của Node. Tương tự, bốn ca Flutter chạy riêng là bốn ca opt-in. Không cộng trùng. Test trình duyệt và máy ảo là thao tác kiểm chứng riêng, không nằm trong các lệnh Vitest hay trong `demo:test`.

## Kiểm tra đầu cuối

**Mốc 1 đạt.** Dựng mới sau khi gỡ stack đã vượt qua 47 điểm kiểm tra trong 20 bước. Lượt này chạy với biến kết nối cố ý không hợp lệ ở shell để xác nhận cấu hình demo độc lập. Trên môi trường vừa dựng, kiểm thử lỗi, 5 ca Web/STAFF, 4 ca Flutter và 18 ca OpenAPI đều đạt khi chạy lại.

**Mốc 2 đạt.** [Chỉ mục hiện hành](README.md) liên kết các sơ đồ, báo cáo và hướng dẫn chạy. [Kho lưu trữ](archive/README.md) giữ kế hoạch merge, thiết kế MVP, biên bản refactor, tài liệu nghiệm thu cùng ảnh review cũ. Hai chế độ chạy dùng database riêng biệt, xem [hướng dẫn Docker](docker-setup.md).

**Mốc 3 đạt.** Kiểm tra được 299 liên kết file tương đối trong tài liệu dự án và bản lưu, không có đích bị thiếu. Diff nhận diện 37 lần di chuyển file, không còn đường dẫn bị xóa mà thiếu bản thay thế. Kiểm tra khoảng trắng và dấu xung đột đạt. Đã đối chiếu phần thêm mới với các giá trị bí mật của cấu hình cục bộ, không phát hiện trùng khớp. Cả bảy ứng dụng đang khỏe tại thời điểm bàn giao. Đợt này dừng ở nhánh local.

- `demo:up` gồm 7 container ứng dụng cùng 3 thành phần dựng dữ liệu và Auth. Chạy lại khi PostgreSQL còn hoạt động giữ nguyên lịch đã tạo. `demo:down` chỉ gỡ project `hh-demo` và dữ liệu trong RAM.
- `demo:test` dùng Gateway thật, PostgreSQL cục bộ và GoTrue. Bao gồm MFA, grant theo ca, bản nháp, chốt, completion, nhận thông báo đúng mã bệnh án và các yêu cầu bị từ chối. Các truy vấn SQL trực tiếp trong runner chỉ đối chiếu trạng thái. Hai điểm bổ sung kiểm tra từ chối đổi payload khi dùng lại khóa và chặn PATIENT đọc sức khỏe hệ thống hoặc lịch làm việc nội bộ.
- `demo:resilience` ghi nhận lỗi `503` khi thiếu Doctor, hai kết quả `201` và `409` khi tranh một slot, một lịch được ghi và đúng một thông báo sau khi bật lại Notification. Chi tiết nằm trong [kịch bản lỗi](fault-tolerance.md).

## Phân công và giới hạn

Member 1 phụ trách Compose, script, kiểm thử tích hợp, cấu hình dùng chung và tài liệu. Phần điều chỉnh Flutter liên quan Member 3, `M2-DOCTOR-001`. Màn hình chi tiết dùng `DoctorDateControl`, `AppErrorState` và `AppEmptyState` hiện có. API `available-slots` trả `startAt` và `endAt`. Lịch ca trực chỉ dành cho phòng khám, vì vậy màn PATIENT bỏ yêu cầu `schedules` vốn luôn bị từ chối. Giữ nguyên theme, khả năng đổi ngày, trạng thái trống, tải lại và xác nhận đặt lịch.

| Kiểm tra giao diện trong phạm vi sửa | Bằng chứng |
| --- | --- |
| PASS · Quyền và dữ liệu | Widget test xác minh đúng đường dẫn hồ sơ bác sĩ và `available-slots`. Fake Gateway đánh dấu gọi `schedules` là vi phạm |
| PASS · Luồng và trạng thái | Test chi tiết bác sĩ kiểm tra đổi ngày, lỗi tải slot, yêu cầu cũ đến muộn và xác nhận. Android đặt lịch thành công |
| PASS · Hiển thị hẹp | Bộ test gồm 360×640 và hệ số chữ 1,4. Thay đổi giữ nguyên màu, cỡ chữ và nút điều khiển hiện có |

Cần review của chủ sở hữu các miền trước khi merge. Bản APK debug build thành công, Flutter phát cảnh báo về Kotlin Gradle Plugin khi nâng Flutter trong tương lai. Lần chạy không đánh giá tải lớn, nhiều replica, thiết bị vật lý, SMTP, khôi phục thảm họa hoặc dữ liệu nghiệp vụ thật. Không có migration hoặc seed lên Supabase.
