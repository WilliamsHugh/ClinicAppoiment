# Kiểm thử nghiệp vụ liên dịch vụ

Member 1 · M2-INTEGRATION-008 · nhánh `feat/m2-integration-008-local-demo` · gốc `84654ee`. Phạm vi gồm thiết kế kiểm thử và [phiếu ghi kết quả](business-test-runs.csv). [Báo cáo ngày 14/12](integration-test-report.md) là bằng chứng của lượt trước. Các ca trong kế hoạch này bắt đầu ở trạng thái chưa chạy.

## Chuẩn bị và cách chấm

1. Dùng [Docker demo](docker-setup.md) với dữ liệu tổng hợp. Chạy `npm ci`, `npm run demo:up` và `npm run demo:health`. Không chạy bài ghi hoặc gây lỗi trên Supabase của nhóm. Không dùng tài khoản thật.
2. BN1 là PATIENT trên Flutter. S là STAFF, D1 là DOCTOR và A là ADMIN trên ba phiên Web độc lập. Dùng [tài khoản demo và TOTP](demo-scenarios.md). Đăng ký thêm BN2 khi cần kiểm tra khác chủ. Với D2 cần tài khoản DOCTOR thứ hai có MFA, hồ sơ bác sĩ riêng và ca làm việc. Nếu chưa có dữ liệu, ghi BỊ CHẶN cho các ca phụ thuộc.
3. Chọn ngày làm việc tương lai theo Asia/Ho_Chi_Minh, lấy ba slot trống khác nhau T1, T2, T3 từ API. So sánh thời điểm UTC với giờ địa phương. Mỗi ca độc lập dùng slot mới và tạo đúng trạng thái đầu vào. Riêng K01–K06 dùng chung một lịch. Dùng dữ liệu khác cho nhánh hủy và vắng mặt.
4. Mọi thao tác của client đều qua Gateway. Đường dẫn public rút gọn bên dưới có tiền tố `/api/v1`. Khi cần thử lệnh ngoài khả năng UI, dùng phiên thử đúng vai trò qua Gateway và đánh dấu kênh API. Không tự gán header danh tính. Mỗi thao tác ghi yêu cầu idempotency dùng khóa riêng hợp lệ, chỉ giữ lại khóa khi thử replay.
5. P0 là ca cần đạt để chứng minh luồng khám, phân quyền, tính nhất quán và phục hồi. P1 là ca mở rộng. Ghi riêng **ĐẠT / TRƯỢT / BỊ CHẶN / CHƯA CHẠY** theo kênh trong CSV. Một bài HTTP đạt không xác nhận nút trên giao diện hoạt động. Chỉ chấm đạt khi có kết quả trực tiếp và hiệu ứng liên dịch vụ đúng. Nếu bước trước thất bại, ghi bị chặn cho bước phụ thuộc.

## Lộ trình demo ngắn

- **Ca khám chính** chạy K01–K06 trên bốn phiên. Dừng ở K04 để chứng minh BN1 không đọc được nháp, rồi so sánh với K06 sau khi chốt.
- **Tranh chỗ và gián đoạn** chạy B03, F01 và F03 bằng một lượt `npm run demo:resilience`. Đối chiếu số lịch, số thông báo và mã sự kiện.
- **Nghiệm thu mở rộng** chạy từng nhóm còn lại. Mỗi lần thử lại tạo bản sao phiếu CSV. Nếu một ca có nhiều biến thể, nhân dòng và ghi điều kiện riêng cho từng biến thể.

## Luồng 1 · Một ca khám hoàn chỉnh

Mục tiêu là theo dõi cùng một lịch từ lúc bệnh nhân chọn giờ đến khi xem được đơn thuốc. Ghi mã tham chiếu tổng hợp cho lịch, hồ sơ và sự kiện. Kiểm tra sau khi tải lại từng màn hình.

```mermaid
sequenceDiagram
    participant P as PATIENT · Flutter
    participant W as Web · ADMIN, STAFF, DOCTOR
    participant G as Gateway
    participant U as User
    participant D as Doctor
    participant A as Appointment
    participant R as Medical Record
    participant N as Notification
    W->>G: ADMIN xem sức khỏe sau MFA
    G->>U: Xác minh phiên khi cần
    G-->>W: Trạng thái năm dịch vụ
    P->>G: Chọn bác sĩ và ngày
    G->>D: available-slots
    D->>A: occupied-slots
    D-->>G: Các khoảng còn trống
    G-->>P: Chọn T1
    P->>G: Đặt T1
    G->>A: Tạo lịch
    A->>U: Xác định bệnh nhân
    A->>D: verify-slot
    A->>A: Ghi lịch, lịch sử và outbox
    A-->>G: 201 PENDING
    G-->>P: Mã lịch
    W->>G: STAFF xác nhận rồi check-in
    G->>A: CONFIRMED rồi CHECKED_IN
    A-)N: Worker chuyển sự kiện lịch
    N->>A: Kiểm tra reminder-context
    W->>G: DOCTOR xác thực và lập hồ sơ
    G->>U: Challenge và proof
    G->>R: Grant, DRAFT, ngữ cảnh chốt và FINAL
    R->>D: Đối chiếu bác sĩ
    R->>A: Xác minh ca khám
    R->>U: Kiểm tra phiên và proof
    R->>R: Ghi FINAL, audit và outbox
    R-)A: complete-from-record
    A->>R: Đối chiếu hồ sơ FINAL
    R-)N: Sự kiện bệnh án
    P->>G: Xem kết quả và đánh dấu đã đọc
    G->>R: Lấy bệnh án FINAL
    G->>N: Cập nhật readAt
```

Sơ đồ gộp các lần xác minh và phản hồi. Hai tác vụ sau khi chốt có thể hoàn thành khác thứ tự. Không yêu cầu thông báo của một trạng thái trung gian nếu sự kiện đến khi trạng thái đã thay đổi.

| ID | Ưu tiên | Vai trò và thao tác | Dịch vụ cần quan sát | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| K01 | P0 | A đăng nhập, hoàn tất MFA, mở trang sức khỏe | Gateway → User và năm service | ADMIN thấy đủ 5 trạng thái, không lộ URL nội bộ. Ghi thời điểm kiểm tra |
| K02 | P0 | BN1 chọn D1, ngày khám và T1, xác nhận đặt | Doctor → Appointment lấy giờ bận. Appointment → User, Doctor xác minh | 201 PENDING, đúng BN1 và D1. T1 biến mất khi tải lại. Có lịch sử tạo và sự kiện appointment.created |
| K03 | P0 | S đăng nhập MFA, tìm đúng mã lịch, xác nhận rồi check-in | Appointment → Notification → Appointment | PENDING → CONFIRMED → CHECKED_IN, mỗi chuyển đổi một lần. D1 thấy đúng ca, không còn lời nhắc cần gửi cho ca đã tiếp nhận |
| K04 | P0 | D1 mở đúng ca, xác thực TOTP, lưu chẩn đoán và một thuốc. BN1 thử đọc nháp | Medical Record → User, Doctor, Appointment | Có grant CURRENT_ENCOUNTER, DRAFT phiên bản 1. BN1 đọc trực tiếp nhận 404, không có nội dung nháp |
| K05 | P0 | D1 lấy ngữ cảnh chốt, dùng mã TOTP mới, xác nhận chốt | Medical Record → User, sau commit → Appointment và Notification | FINAL phiên bản 2 nếu chưa sửa nháp. Lịch chuyển COMPLETED, đúng một completion liên kết đúng hồ sơ |
| K06 | P0 | BN1 mở thông báo của hồ sơ vừa chốt, xem kết quả, đánh dấu đã đọc và mở lại | Gateway → Notification và Medical Record | Đúng chẩn đoán và đơn thuốc thử, đúng recordId. readAt được lưu, không tạo thông báo thứ hai khi tải lại |

## Luồng 2 · Tài khoản và phiên

| ID | Ưu tiên | Vai trò và thao tác | Dịch vụ cần quan sát | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| U01 | P1 | BN2 đăng ký mới, đăng nhập và cập nhật hồ sơ cá nhân | Gateway → User → GoTrue, User DB | Đọc lại thấy thay đổi của BN2. Không tạo thêm hồ sơ khi đăng nhập lại |
| U02 | P0 | S đăng nhập, gọi danh sách lịch trước MFA, sau MFA và sau thu hồi phiên | Gateway ↔ User, Appointment | Lần lượt 403 MFA_VERIFICATION_REQUIRED, 200 và 401. Phiên bị thu hồi không đọc được dữ liệu |
| U03 | P0 | A cập nhật trạng thái tài khoản phụ bằng yêu cầu thiếu proof, proof đúng rồi dùng lại proof | Gateway → User | Thiếu proof bị chặn, proof đúng chỉ dùng một lần, replay bị từ chối. Kiểm tra trạng thái sau từng lần và khôi phục bằng proof mới |
| U04 | P1 | BN2 yêu cầu quên mật khẩu, dùng liên kết thử hai lần, kiểm tra phiên cũ | User → GoTrue → hộp thư thử | Chỉ lần đầu hợp lệ, mật khẩu mới dùng được, phiên cũ mất hiệu lực. Thiếu SMTP thử hoặc callback thì ghi bị chặn |
| U05 | P0 | BN1 mở trang sức khỏe tổng hợp, lịch ca trực và thời gian nghỉ. Thử đọc giờ trống cùng ngày | Gateway → Doctor, Gateway kiểm tra ADMIN | Ba yêu cầu đầu bị chặn 403. available-slots vẫn trả 200 khi dịch vụ khỏe |

## Luồng 3 · Thiết lập bác sĩ và khả dụng

| ID | Ưu tiên | Vai trò và thao tác | Dịch vụ cần quan sát | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| D01 | P1 | A tạo chuyên khoa, liên kết tài khoản DOCTOR hợp lệ với hồ sơ D2, thử lại với tài khoản PATIENT | Doctor → User kiểm tra doctor-eligibility | Chỉ tài khoản đủ điều kiện được gắn. BN1 tìm được bác sĩ đang hoạt động theo chuyên khoa |
| D02 | P1 | D2 thêm ca riêng 08:00–10:00, mỗi lượt 30 phút, nghỉ 09:00–09:30. BN1 xem ngày đó | Doctor → Appointment | Với ngày tương lai chưa có lịch, chỉ có 08:00, 08:30, 09:30. Không có giờ bắt đầu 10:00 |
| D03 | P0 | Khi D1 có lịch active ở T1, D1 tạo thời gian nghỉ chồng T1 rồi thử thu hẹp ca loại bỏ T1 | Doctor → Appointment kiểm tra occupied-slots | Mỗi lần trả 409. Ca và lịch hẹn ban đầu giữ nguyên |
| D04 | P1 | D2 xem và sửa lịch nghỉ của D1 bằng phiên của mình | Gateway → Doctor | Không được xem hoặc sửa lịch của đồng nghiệp. D1 đọc lại thấy dữ liệu cũ |

## Luồng 4 · Đặt, đổi và kết thúc lịch

| ID | Ưu tiên | Vai trò và thao tác | Dịch vụ cần quan sát | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| B01 | P1 | S tra BN1, đặt hộ T1. BN1 và BN2 cùng mở danh sách cá nhân | Appointment → User, Doctor → Appointment, Notification | Người tạo là S, chủ lịch là BN1. Chỉ BN1 thấy lịch và nhận thông báo tương ứng |
| B02 | P0 | BN1 gửi lại nguyên yêu cầu đặt với cùng khóa rồi đổi lý do nhưng giữ khóa | Appointment kiểm tra fingerprint | Lần đầu 201, replay 200 cùng ID, đổi nội dung 409 IDEMPOTENCY_KEY_REUSED. Một lịch và một sự kiện tạo |
| B03 | P0 | BN1 và BN2 gửi đồng thời hai khóa khác nhau cho T1 của D1 | Appointment → Doctor và transaction Appointment DB | Một 201, một 409 APPOINTMENT_SLOT_UNAVAILABLE. Một lịch active, chỉ người thắng nhận thông báo đặt thành công |
| B04 | P0 | BN1 đổi lịch T1 sang T2 trống. Lặp với hai trạng thái đầu PENDING và CONFIRMED | Appointment → Doctor, Notification → Appointment | Giữ ID và trạng thái. T1 mở lại, T2 bị giữ. Chỉ lịch đã xác nhận cần lời nhắc cho giờ mới |
| B05 | P0 | T3 đã được BN2 giữ. BN1 đổi T2 sang T3 | Appointment kiểm tra xung đột | 409. BN1 giữ T2, BN2 giữ T3, không phát sự kiện đổi thành công |
| B06 | P0 | BN1 hủy lịch CONFIRMED còn được phép hủy. S thử check-in sau đó | Appointment → Notification → Appointment | CANCELLED, mở lại slot còn hợp lệ, ngừng nhắc. Check-in trả 409, trạng thái giữ nguyên |
| B07 | P1 | S đánh dấu vắng mặt cho ca CONFIRMED đủ điều kiện. Gửi lại cùng khóa rồi thử check-in bằng khóa mới | Appointment, Notification kiểm tra ngữ cảnh khi đến hạn | Một chuyển đổi NO_SHOW, replay không tạo thêm lịch sử, check-in bị từ chối. Không gửi nhắc khám cho ca đã vắng mặt |
| B08 | P0 | BN2 đọc và hủy lịch BN1. BN1 thử xác nhận lịch của mình. D2 thử tiếp nhận bệnh nhân | Gateway → Appointment kiểm tra chủ sở hữu và role | Không lộ dữ liệu của BN1 cho BN2. Mọi lệnh trái quyền bị từ chối, không đổi trạng thái hoặc phát sự kiện |

## Luồng 5 · Bảo vệ bệnh án

| ID | Ưu tiên | Vai trò và thao tác | Dịch vụ cần quan sát | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| R01 | P0 | Trước check-in, D1 xin quyền CURRENT_ENCOUNTER. Sau check-in, D2 xin quyền trên cùng ca | Medical Record → Doctor, Appointment và User | Không cấp quyền ghi cho ca chưa đủ điều kiện hoặc sai bác sĩ. Không có bệnh án mới |
| R02 | P0 | S và A thử sửa chẩn đoán. BN2 thử mở hồ sơ FINAL của BN1 và đánh dấu thông báo của BN1 đã đọc | Medical Record và Notification kiểm tra quyền tài nguyên | Mọi thao tác bị từ chối. Nội dung hồ sơ và readAt của BN1 không đổi |
| R03 | P0 | D1 mở hai bản nháp cùng version trên hai tab. Lưu tab đầu rồi lưu tab cũ bằng khóa mới | Medical Record kiểm tra expectedVersion | Tab cũ gặp xung đột, không ghi đè. Bản lưu đầu còn nguyên, chưa phát lệnh hoàn tất |
| R04 | P0 | D1 dùng lại proof đã chốt với khóa mới rồi thử chỉnh sửa FINAL | Medical Record → User và dữ liệu tiêu thụ proof | Bị từ chối, không tăng version hay tạo completion thứ hai |
| R05 | P0 | Ở CHECKED_IN chưa có FINAL, S rồi D1 gọi hoàn tất trực tiếp. Sau K05 BN1 thử hủy | Gateway → Appointment, kiểm tra điều kiện hồ sơ | S nhận 403, D1 nhận 409 MEDICAL_RECORD_REQUIRED. Hủy sau COMPLETED nhận 409 |

## Luồng 6 · Gián đoạn và xử lý chậm

Chỉ gây lỗi trong project Docker cô lập. Không chạy đồng thời với ca khác. Khôi phục dịch vụ và kiểm tra sức khỏe sau từng ca. Với F02, F04 và F05 cần môi trường kiểm thử điều khiển được dependency, thời gian hoặc sự kiện. Nếu chưa có, ghi rõ phần chưa quan sát được.

| ID | Ưu tiên | Vai trò và thao tác | Dịch vụ cần quan sát | Kết quả mong đợi |
| --- | --- | --- | --- | --- |
| F01 | P0 | BN1 đã chọn T1, dừng Doctor rồi đặt. BN1 đọc thông báo | Appointment → Doctor, Gateway → Notification | 503 DOCTOR_VERIFICATION_UNAVAILABLE, không tạo lịch. Đọc thông báo vẫn 200 |
| F02 | P1 | Khi Appointment không trả được giờ bận, BN1 tải lại slot | Doctor → Appointment | 502 UPSTREAM_SERVICE_UNAVAILABLE. Không hiển thị toàn bộ giờ thành giờ trống |
| F03 | P0 | Dừng Notification, BN1 đặt lịch, kiểm tra outbox rồi bật lại | Appointment → User để tra người nhận. Appointment → Notification → Appointment | Lịch vẫn ghi. Cùng eventId từ PENDING sau lỗi sang SENT, một processed_events và một thông báo |
| F04 | P1 | Giữ sự kiện xác nhận, hủy lịch rồi mới giao sự kiện cũ. Thử giao lại cùng ID | Notification → Appointment lấy reminder-context | Sự kiện cũ không tạo lại nhắc hẹn. Không gửi trùng khi retry |
| F05 | P1 | S xác nhận lịch tương lai, quan sát lúc tới hạn. Lặp với lịch đã đổi, đã hủy, đã check-in và NO_SHOW | Worker Notification → Appointment | Đúng một nhắc cho lịch đủ điều kiện tại giờ hiện hành. Không nhắc giờ cũ hoặc ca đã kết thúc. Kiểm tra cả hộp thông báo của BN1 |

**Lưu ý cho B07 và F05.** [Repository Appointment](../services/appointment-service/src/postgres-repository.ts) ghi sự kiện theo trạng thái. [Worker](../services/appointment-service/src/outbox-worker.ts) chỉ chuyển tiếp năm loại, không gồm `appointment.no_show`. Worker có thể đánh dấu SENT dù bỏ qua việc gửi. Phải kiểm tra quyết định nhắc và thông báo thực tế. Không giả định có thông báo vắng mặt.

## Thứ tự chạy và đối chiếu

| Lệnh từ thư mục gốc | Phần có thể đối chiếu | Cần làm riêng |
| --- | --- | --- |
| `npm run demo:test` | K01–K06, B02 và một số ca từ chối quyền, replay, trạng thái cuối | Thực hiện lại K01–K06 trên Flutter và Web với cùng một mã lịch |
| `npm run demo:patient` | Flutter gọi API thật cho đăng nhập, đặt, đổi, hủy và replay | Đổi lịch đã xác nhận và kiểm tra lời nhắc theo thời gian |
| `npm run demo:web` | MFA, thu hồi phiên, proof quản trị, hàng đợi và thao tác STAFF qua HTTP | Kiểm tra giao diện theo từng vai trò Web |
| `npm run demo:resilience` | B03, F01, F03 trên hạ tầng tạm | F02, F04, F05 cần điều kiện bổ sung |
| `npm run test:postgres` | Kiểm tra mức repository và tích hợp riêng cho ca trực, xung đột version, reminder | Không dùng kết quả này thay cho kiểm tra từ client |

Chạy lần lượt. Mỗi lệnh tự tạo hoặc dùng dữ liệu thử riêng, không nối lịch do script tạo với ca K01–K06 thủ công. Với ca âm, bắt đầu từ yêu cầu hợp lệ rồi chỉ đổi điều kiện đang thử. Lỗi 400 do thiếu khóa không chứng minh chặn đúng role hay trạng thái.

**Bằng chứng tối thiểu.** Ghi kênh, thời gian, mã HTTP và mã lỗi, trạng thái trước và sau tải lại. Dùng X-Request-Id nối các log đồng bộ và eventId cho outbox. Kiểm tra tác vụ nền tối đa 45 giây sau khi dịch vụ phục hồi trong bài F03, ghi thời gian thực tế nếu quá hạn. Với nhắc hẹn, lấy mốc tới hạn của chính lịch thử. Chỉ dùng mã tham chiếu tổng hợp, che danh tính, không sao chép token, TOTP, dữ liệu lâm sàng hoặc log thô vào phiếu.

**Điều kiện kết luận.** Báo riêng số ca P0 đạt trên API, trên giao diện và còn bị chặn. Chỉ kết luận đã đi trọn luồng giao diện khi K01–K06 đạt trên client tương ứng. Bất kỳ lần lộ hồ sơ, ghi lịch trùng hoặc báo chốt thành công khi dữ liệu chưa lưu đều chặn nghiệm thu.

Đối chiếu [hợp đồng API](api-contract.md), [giao tiếp dịch vụ](service-communication.md) và [thử lỗi](fault-tolerance.md).
