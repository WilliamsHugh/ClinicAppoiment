# Rà soát kiến trúc ngày 14/12/2026

**Đủ để trình diễn microservice trên máy.** Bằng chứng chính là việc từng dịch vụ quyết định và ghi dữ liệu của mình, các quyền bị từ chối đúng ở biên, và hai kiểu lỗi cho kết quả khác nhau. Khi Doctor dừng, hệ thống từ chối đặt lịch. Khi Notification dừng, lịch vẫn được ghi và sự kiện được gửi lại sau đó.

Phạm vi là cây làm việc xuất phát từ `84654ee`. Xem [mốc và kết quả](integration-test-report.md). Không dùng báo cáo này để kết luận sẵn sàng chạy với người bệnh thật.

## Bằng chứng

| Câu hỏi | Bằng chứng thực tế | Kết luận trong phạm vi demo |
| --- | --- | --- |
| Client đi qua đâu? | Chromium đăng nhập ADMIN, Android đặt lịch qua Gateway. [Cấu hình Compose](../infrastructure/compose/docker-compose.yml) chỉ công bố hai cổng ứng dụng | Web và Flutter không cần truy cập database hoặc cổng nghiệp vụ |
| Ai sở hữu dữ liệu? | [Khởi tạo database](../scripts/demo/database.mjs) kiểm tra quyền kết nối của từng role. [Đối chiếu catalog](database-audit-report.md) không thấy khóa ngoại xuyên schema | Năm database có chủ riêng. Cùng máy PostgreSQL ở chế độ demo |
| Ai xác thực? | Chỉ User nhận cấu hình Supabase Auth trong bảy ứng dụng. Gateway hỏi User và loại header danh tính do client tự khai. Kiểm thử xác nhận phiên chưa MFA bị chặn | Phân biệt xác thực tại biên với phân quyền theo tài nguyên |
| Có chặn tranh chỗ ở tầng ghi? | Hai bệnh nhân đặt cùng giờ cho một kết quả thành công. Gửi lại cùng khóa và payload trả cùng ID, đổi payload bị từ chối | Không phụ thuộc vào việc giao diện có vô hiệu hóa nút kịp hay không |
| Các service phối hợp thế nào? | [Luồng khám](service-communication.md) tạo grant, chốt bệnh án, chuyển trạng thái lịch và nhận thông báo tương ứng | Mỗi bước ghi do service sở hữu thực hiện |
| Một dependency dừng thì sao? | [Thử lỗi](fault-tolerance.md) ghi nhận `503`, retry cùng ID, một thông báo và request ID xuyên ba service | Có bằng chứng về lỗi đồng bộ, phục hồi bất đồng bộ và truy vết |
| Có kiểm tra được từ bên ngoài? | 18 kiểm tra OpenAPI/Swagger, CLI đo thời gian phản hồi, ADMIN xem sức khỏe 5 dịch vụ | Không cần công bố cổng 3001–3005 để trình bày |

## Phương pháp

CodeGraph được đồng bộ lại sau merge để tìm đường đi giữa route, middleware, repository và worker. Đã đối chiếu thủ công các cạnh quan trọng với mã nguồn. Cùng tên `claimOutbox` xuất hiện ở [Appointment](../services/appointment-service/src/postgres-repository.ts) và [Medical Record](../services/medical-record-service/src/repository.ts). Hai worker dùng repository riêng. Chỉ dựa vào tên hàm trong graph có thể nhầm thành truy cập chéo.

Bằng chứng runtime lấy từ PostgreSQL thật cục bộ, GoTrue, bảy image ứng dụng, mã HTTP, trạng thái database sau thao tác và log chỉ đối chiếu theo request ID. Test SQL của STAFF được chuyển ra [package tích hợp](../packages/openapi-contract-tests/test/live-gateway-staff-e2e.test.ts). Phần Flutter đã bỏ yêu cầu lịch ca trực vốn bị từ chối với PATIENT.

## Các giới hạn giữ lại để review

Đây là ghi nhận cho lần phát triển sau, không phải công việc đang mở trong đợt demo.

| Ưu tiên | Giới hạn | Khi nào cần xử lý |
| --- | --- | --- |
| Trước khi dùng database hiện có | User thiếu trigger và lịch sử migration không đầy đủ. Medical Record khác checksum | Thử đường nâng cấp trên bản sao theo [báo cáo database](database-audit-report.md) |
| Trước khi mở rộng mạng tin cậy | Một số đường nhận danh tính từ Gateway dựa vào mạng riêng. Một số token provider dùng chung giữa nhiều caller | Cần phân biệt caller trên từng đường nội bộ và xác nhận các yêu cầu sai caller bị từ chối |
| Trước khi tăng số worker | Lease của lô sự kiện có thể hết khi đang giao. Medical Record cập nhật theo ID và trạng thái, chưa có token xác nhận từng lần nhận việc | Kiểm tra hai worker cạnh tranh, mất phản hồi sau commit và ca đã chuyển `FAILED` |
| Trước khi tăng replica Gateway | Cache xác minh và cơ chế loại bỏ entry có phạm vi tiến trình. Test thu hồi phiên mới chạy với một Gateway | Kiểm tra thu hồi qua hai instance, thời hạn cache và đồng bộ quyền |
| Trước khi đánh giá vận hành dài hạn | CLI đo từng lần gọi, log liên kết theo request ID. Một host và một PostgreSQL tạm vẫn là điểm lỗi chung | Cần dữ liệu tải, quan sát theo thời gian, kiểm tra khôi phục và giới hạn khi lỗi kéo dài |

Trong buổi trình bày, dùng [kịch bản demo](demo-scenarios.md) để chứng minh từng điểm và nói rõ phần nào mới được đánh giá bằng mã nguồn.
