# Kịch bản trình diễn microservice

Các kịch bản này dùng **hh-demo** với Web 5174 và Gateway 8080. Dùng terminal mới để tránh giữ biến `HH_DESKTOP_DEMO`. Để trình diễn Web và Android, xem [lệnh Compose trên Linux](../README.md#mở-web-và-flutter-cùng-lúc-trên-linux) hoặc [cách chạy trên Windows và macOS](../apps/patient-app/README.md#chạy-flutter-với-hot-reload). Tài khoản và cổng của hai bản desktop được mô tả trong [hướng dẫn Docker](docker-setup.md#bộ-mẫu-phân-công-theo-khoa).

Chuẩn bị bằng `npm ci` và `npm run demo:up`. Các ca bên dưới dùng tài khoản tổng hợp và ghi vào database tạm. Chạy lần lượt, đợi từng lệnh kết thúc trước khi chạy lệnh tiếp theo.

## 1. Chỉ ra ranh giới ứng dụng

Mở [sơ đồ kiến trúc](microservices-architecture.md), sau đó chạy các lệnh sau.

```sh
npm run demo:status
npm run demo:health
npm run demo:openapi
```

Chỉ ra bảy container ứng dụng và ba thành phần hỗ trợ thử nghiệm. Năm service nghiệp vụ có database riêng, Gateway không có database. Mở [Swagger](http://127.0.0.1:8080/docs/). Gateway sở hữu hai đường dẫn health. Tài liệu nghiệp vụ do từng service cung cấp, được kiểm tra từ mạng nội bộ.

## 2. Đăng nhập và quan sát

Mở riêng file `.local-demo/fixtures.env` trước khi chia sẻ màn hình. Không chiếu nội dung file, mã TOTP, token, ảnh QR hoặc dữ liệu hồ sơ.

| Vai trò | Biến chứa email | Giao diện |
| --- | --- | --- |
| PATIENT | `M2_E2E_PATIENT_EMAIL` | Flutter Android |
| STAFF | `M2_E2E_STAFF_EMAIL` | [Web](http://localhost:5174/auth) |
| DOCTOR | `M2_E2E_DOCTOR_EMAIL` | Web, quyền lâm sàng theo ca |
| ADMIN | `M2_E2E_ADMIN_EMAIL` | Web, [trang theo dõi dịch vụ](http://localhost:5174/health) |

Bộ tài khoản thử dùng mật khẩu trong `M2_E2E_TEST_PASSWORD`. Ba vai trò Web của bộ fixture dùng chung giá trị thử `M2_E2E_TEST_TOTP_SECRET`. Nhập khóa thủ công vào ứng dụng Authenticator theo TOTP 6 số, SHA-1, chu kỳ 30 giây. Đây là cấu hình riêng cho dữ liệu tổng hợp. Mỗi factor từ chối sử dụng lại cùng một mã. Dùng cửa sổ trình duyệt riêng nếu cần đăng nhập đồng thời nhiều vai trò.

Trên Android, chọn bác sĩ và ngày làm việc tiếp theo từ thứ Hai đến thứ Sáu, 08:00–17:00 giờ Việt Nam. Chọn một khung trống, xác nhận và xem lại mục Lịch hẹn. Trang chi tiết dùng giờ có thể đặt, không gọi API lịch làm việc của nhân viên.

## 3. Đi từ đặt lịch đến kết quả khám

```sh
npm run demo:test
```

Theo dõi các bước thay đổi trạng thái `PENDING → CONFIRMED → CHECKED_IN → COMPLETED`. STAFF chưa hoàn tất MFA bị chặn. Bác sĩ cần quyền lâm sàng và bằng chứng riêng khi chốt. Worker gửi lệnh hoàn tất ca sau khi bệnh án thành `FINAL`. Bệnh nhân nhận thông báo của đúng bệnh án. Bài kiểm tra còn thử lại yêu cầu, thay nội dung với cùng khóa và thử hủy lịch đã hoàn tất.

Lệnh có thể chờ sang chu kỳ TOTP mới ở bước mở hoặc chốt hồ sơ. Kết quả mong đợi là 47 điểm kiểm tra đạt. Đối chiếu [sơ đồ trình tự](service-communication.md).

## 4. Gây lỗi có kiểm soát

```sh
npm run demo:resilience
npm run demo:health
```

Tắt Doctor thì lịch mới không được tạo. Tắt Notification thì hai bệnh nhân tranh cùng slot vẫn chỉ tạo được một lịch. Sau khi dịch vụ nhận hoạt động lại, cùng ID sự kiện được gửi lại và chỉ có một thông báo. Lệnh cũng kiểm tra request ID tại ba điểm Gateway, Appointment và Doctor.

Giải thích sự khác nhau giữa lỗi ngăn transaction và lỗi giao sự kiện sau commit bằng [bảng kết quả](fault-tolerance.md). Dùng `demo:up` để phục hồi nếu quá trình bị ngắt giữa chừng.

## 5. Kiểm chứng bổ sung và kết thúc

```sh
npm run demo:web
npm run demo:patient
```

`demo:web` chạy các bài test HTTP cho Web và STAFF, không điều khiển trình duyệt. `demo:patient` cần Flutter SDK, chạy test mã Dart và widget kết nối Gateway trên máy. Kiểm chứng trực quan Android và trình duyệt được ghi riêng trong [báo cáo](integration-test-report.md).

Giữ stack chạy nếu cần xem lại dữ liệu. Khi đã xem xong, `npm run demo:down` gỡ stack và xóa dữ liệu tạm.
