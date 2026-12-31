# Thiết kế hệ thống đặt lịch khám

Bệnh nhân cần chọn đúng bác sĩ và giờ còn trống. Phòng khám cần biết ai đã đến, bác sĩ nào được mở hồ sơ và lần khám nào đã được chốt. Hệ thống tách các quyết định này theo dịch vụ để mỗi quy tắc có một nơi chịu trách nhiệm.

## Người dùng và giới hạn quyền

| Vai trò | Ứng dụng | Quyết định quan trọng |
| --- | --- | --- |
| PATIENT | Flutter Android | Xem khung giờ có thể đặt, đặt, đổi, hủy lịch của mình và đọc kết quả được phép |
| STAFF | Next.js | Xác nhận, tiếp nhận người bệnh, quản lý hàng đợi theo quyền. Không được chốt hồ sơ thay bác sĩ |
| DOCTOR | Next.js | Làm việc trên lịch thuộc phạm vi của mình, dùng TOTP để mở quyền lâm sàng và chốt bệnh án |
| ADMIN | Next.js | Quản lý tài khoản, kiểm tra trạng thái hệ thống, xác thực lại cho thao tác nhạy cảm |

Mọi yêu cầu của hai ứng dụng đi qua Gateway. Dịch vụ sở hữu tài nguyên kiểm tra quyền cụ thể, kể cả khi giao diện đã ẩn thao tác. Bệnh nhân đọc `available-slots` theo ngày tại phòng khám, lịch làm việc định kỳ và thời gian nghỉ thuộc nghiệp vụ phòng khám.

## Một lần khám diễn ra thế nào

```mermaid
stateDiagram-v2
    [*] --> PENDING : Bệnh nhân đặt lịch
    PENDING --> CONFIRMED : Nhân viên xác nhận
    CONFIRMED --> CHECKED_IN : Nhân viên tiếp nhận
    CHECKED_IN --> COMPLETED : Nhận lệnh từ bệnh án FINAL
    PENDING --> CANCELLED : Hủy hợp lệ
    CONFIRMED --> CANCELLED : Hủy hợp lệ
    CONFIRMED --> NO_SHOW : Vắng mặt theo chính sách
```

Sơ đồ mô tả các nhánh chính. Xem [mã chuyển trạng thái](../services/appointment-service/src/modules/transitions/handler.ts) và [bảng quyền API](api-contract.md) cho điều kiện cụ thể. Đổi ngày thực hiện qua lệnh reschedule và phải kiểm tra lại khả năng giữ chỗ.

1. Doctor tính khả dụng theo lịch làm việc, thời gian nghỉ và các khoảng đã giữ do Appointment cung cấp. Ngày tra cứu là ngày tại `Asia/Ho_Chi_Minh`, thời điểm trao đổi dùng UTC.
2. Appointment xác minh lại khung giờ khi ghi. Database bảo vệ khoảng thời gian còn hiệu lực. Hai màn hình cùng thấy một giờ trống vẫn chỉ có một yêu cầu thắng.
3. Sau check-in, bác sĩ phải có quyền lâm sàng đúng phiên và đúng ca. Medical Record quản lý bản nháp, phiên bản, nội dung cần xác nhận và bằng chứng TOTP.
4. Khi bệnh án thành `FINAL`, Medical Record ghi sự kiện trong cùng transaction. Appointment nhận lệnh nội bộ và tự chuyển lịch sang `COMPLETED`. Trong khoảng chờ gửi, hai trạng thái có thể tạm thời khác nhau.
5. Notification nhận sự kiện, tránh xử lý trùng và đối chiếu trạng thái lịch trước khi tạo hoặc hủy nhắc hẹn.

## Quyết định thiết kế

- Mỗi dịch vụ sở hữu dữ liệu và migration riêng. Tham chiếu liên miền đi qua ID và API nội bộ. Không có transaction SQL toàn hệ thống.
- User là đầu mối Supabase Auth và phiên ứng dụng. Gateway xác minh danh tính, kiểm tra quyền ở biên và chuyển tiếp ngữ cảnh đã tin cậy. Mỗi miền tiếp tục kiểm tra quyền với tài nguyên cụ thể.
- HTTP đồng bộ phù hợp với điều kiện cần biết khi trả lời. Outbox phù hợp với tác vụ có thể thực hiện sau commit và cần khôi phục nếu bên nhận tạm dừng.
- Compose phục vụ buổi demo trên một máy. Để đánh giá tính độc lập, kiểm tra quyền truy cập database, kết quả khi một dependency dừng, số bản ghi sau retry và hành vi của các luồng còn lại.

Đọc tiếp [sơ đồ kiến trúc](microservices-architecture.md), [giao tiếp liên dịch vụ](service-communication.md) và [kiểm tra khi có lỗi](fault-tolerance.md). [Bản thiết kế MVP ban đầu](archive/2026-12-14-consolidation/system-design.md) giữ nguyên các đề xuất và lộ trình cũ.
