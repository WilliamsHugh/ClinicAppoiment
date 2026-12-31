# Kiểm chứng khi dịch vụ gặp lỗi

Sau `npm run demo:up`, chạy `npm run demo:resilience` khi không có bài test khác. [Kịch bản tự động](../scripts/demo/resilience.mjs) chỉ thao tác với project Compose `hh-demo`. Lệnh sẽ chủ động dừng hai dịch vụ theo từng đợt, rồi bật lại từng dịch vụ trong `finally`. Nếu terminal bị đóng đột ngột, khôi phục bằng `npm run demo:up` và kiểm tra `npm run demo:health`.

| Tình huống | Điều cần chứng minh | Quan sát được |
| --- | --- | --- |
| Tắt Doctor rồi đặt lịch | Không ghi lịch khi chưa xác minh slot | `503 DOCTOR_VERIFICATION_UNAVAILABLE`, không có lịch active ở khung giờ đó. Đọc thông báo vẫn trả `200` |
| Hai bệnh nhân đặt cùng giờ | Quyết định giữ chỗ thuộc Appointment | Một `201`, một `409 APPOINTMENT_SLOT_UNAVAILABLE`, đúng một lịch `PENDING` |
| Tắt Notification khi đặt | Ghi lịch và sự kiện trong cùng transaction | Lịch tồn tại. Sự kiện `appointment.created` chuyển về `PENDING` sau lần gửi lỗi, có số lần thử và lỗi |
| Bật lại Notification | Gửi lại cùng ID và tránh lặp hiệu ứng | Cùng sự kiện thành `SENT`, một dòng `processed_events` và một thông báo |
| Gửi lại lệnh cùng khóa | Phân biệt retry với yêu cầu mới | `demo:test` đối chiếu lại ID với cùng payload và kiểm tra `409 IDEMPOTENCY_KEY_REUSED` khi đổi nội dung |

## Cơ chế bảo vệ

- [Appointment](../services/appointment-service/src/postgres-repository.ts) dùng transaction, ràng buộc chống chồng khoảng giờ còn hiệu lực, khóa idempotency theo người thao tác và fingerprint. Xem [SQL](../infrastructure/supabase/appointment-service/schema.sql).
- [Worker Appointment](../services/appointment-service/src/outbox-worker.ts) nhận các bản ghi có thể gửi, lưu phiên nhận việc bằng `claim_token` và kiểm tra token khi ghi kết quả. Lỗi tạm thời làm tăng khoảng chờ trước lần thử kế tiếp.
- [Medical Record](../services/medical-record-service/src/repository.ts) ghi outbox khi chốt. [Worker](../services/medical-record-service/src/modules/outbox/worker.ts) gọi Appointment và Notification bằng HTTP nội bộ. Appointment giữ dấu vết hoàn tất ca.
- [Notification](../services/notification-service/src/modules/events/routes.ts) kiểm tra ID sự kiện và ngữ cảnh mới nhất của lịch. Một sự kiện đến muộn có thể được đánh dấu đã xử lý mà không phát thông báo đã lỗi thời.

## Giới hạn đã biết

Mô hình cho phép một sự kiện được gửi nhiều lần. Kết quả một lần gửi thành công sau gián đoạn chưa chứng minh mọi trường hợp lỗi đều chỉ gây một hiệu ứng. Nếu bên nhận đã commit nhưng phản hồi bị mất, bên gửi phải có thể thử lại cùng ID.

| Worker | Giá trị mặc định trong mã | Điểm cần kiểm tra thêm |
| --- | --- | --- |
| Appointment | Nhận tối đa 20 sự kiện, thời hạn 60 giây, ngưỡng 10 lần | Các cuộc gọi tuần tự có thể vượt thời hạn. Token chặn ghi kết quả cũ, bên nhận vẫn phải chống trùng |
| Medical Record | Nhận tối đa 20 sự kiện, thời hạn 90 giây, ngưỡng 8 lần lỗi | Việc ghi kết quả dựa trên ID và trạng thái. Cần kiểm tra với hai worker khi một worker treo quá hạn |

Cả hai đường gửi có thể kết thúc ở `FAILED`. Khi trình diễn, phân biệt sự kiện đang chờ với sự kiện đã vượt giới hạn. Chưa kiểm chứng phục hồi tự động sau khi hết số lần thử, khi Docker host bị mất hoặc khi nhiều replica xử lý đồng thời. Không tự sửa trạng thái trong database thật để minh họa.
