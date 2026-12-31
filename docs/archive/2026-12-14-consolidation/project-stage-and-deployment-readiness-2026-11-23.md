# Báo cáo giai đoạn dự án và điều kiện triển khai — 23/11/2026

## 1. Kết luận và phạm vi

Dự án đang ở giai đoạn **hoàn thiện tích hợp backend và chuẩn bị bản phát hành thử**. Backend đã có cấu trúc module, các endpoint và luồng nghiệp vụ chính, cùng bộ test tự động. Chưa đủ bằng chứng để đánh dấu M2 live integration ACCEPTED, hoàn thành 100% API contract v2 hoặc sẵn sàng production.

Có thể chuẩn bị môi trường staging cô lập dùng dữ liệu tổng hợp. Trước khi mở staging trên Internet cần sửa các điểm chặn bảo mật và chứng minh gói runtime khởi động được. Chưa khuyến nghị sử dụng dữ liệu thật hoặc cho người dùng thật vận hành.

- Đối tượng rà soát: Gateway và năm service tại `backend-openapi`.
- Nhánh: `feat/m2-integration-006-backend-api-v2`.
- HEAD đầu vào: `502192f024cc57dd27dfbc7f81bffa40fc6161e9`; working tree sạch trước khi viết báo cáo.
- Đầu mối: TV1 / `M2-INTEGRATION-006`, phối hợp TV2 (User), TV3 (Doctor/Appointment), TV4 (Record/Notification).
- UI đạt yêu cầu thiết kế theo xác nhận của chủ dự án trong phiên làm việc. Đây là xác nhận về giao diện, chưa phải bằng chứng chạy toàn trình trên cùng release backend.
- Phương pháp: đọc mã, Dockerfile/Compose, migration runners, tài liệu và lịch sử Git. Lượt lập báo cáo này không chạy lại test, không build image, không gọi hosted Auth/database và không thử khai thác lỗ hổng.
- Những phát hiện dưới đây có trong mã sau refactor; không quy kết chúng là lỗi phát sinh do refactor.

## 2. Dự án đang ở đâu trong tiến trình

| Mốc | Trạng thái | Cơ sở đánh giá |
| --- | --- | --- |
| Xác định kiến trúc và nghiệp vụ | Có; cần đồng bộ bản hợp đồng release | Gateway → owning service → database riêng; bốn role và policy đã mô tả |
| Triển khai endpoint/domain chính | Đã có phần lớn; chưa coi hoàn tất mọi hành vi | Auth/session/MFA, doctor/schedule/slot, booking, record/grant/finalization, notification |
| Chuẩn hóa tổ chức mã | Đã triển khai và commit local | Middleware, Swagger, module nghiệp vụ, app composition, runtime/bootstrap |
| Kiểm tra tự động từng thành phần | Có kết quả gần nhất | Lint/build sáu backend đạt; 471 test đạt, 27 skip trong đợt refactor |
| Tích hợp service/database thật | Chờ nghiệm thu có bằng chứng mới | Báo cáo M2-006 vẫn ghi LIVE ACCEPTANCE PENDING |
| Web/App với backend release cuối | Chưa có bằng chứng nghiệm thu trong backend checkout | UI được chủ dự án xác nhận; cần gắn SHA frontend với backend và hành trình thật |
| Đóng gói runtime và staging | Có scaffold, còn điểm chặn | Dockerfile, Compose và migration chưa thành gói release đã kiểm chứng |
| Production | Chưa sẵn sàng | Còn lỗi phiên/MFA, đóng gói và quy trình vận hành |

Không đưa phần trăm hoàn thiện tổng: số endpoint, số test và số hành trình được nghiệm thu là ba thước đo khác nhau. Một endpoint trả 2xx không chứng minh đủ phân quyền, kiểm tra session, idempotency và persistence.

## 3. Baseline và bằng chứng đang có

Chuỗi refactor local: Gateway `9eb1542`, User `fbbbb45`, Doctor `4b1c143`, Appointment `ca4a18c`, Record `ab05031`, Notification `d469292`, tài liệu `502192f`. Base trước refactor `2603b5d` chuẩn hóa lệnh backend Windows/Linux.

| Bộ test | Đạt | Skip |
| --- | ---: | ---: |
| Gateway | 56 | 0 |
| User | 90 | 0 |
| Doctor | 63 | 2 |
| Appointment | 81 | 13 |
| Medical Record | 48 | 7 |
| Notification | 30 | 5 |
| OpenAPI contract | 103 | 0 |
| Tổng không cộng lặp | 471 | 27 |

Đây là kết quả đã ghi ở [báo cáo refactor](../../backend-module-structure.md), không phải các lệnh vừa chạy trong lượt lập báo cáo này. Các test skip phụ thuộc PostgreSQL disposable, HTTP provider hoặc cấu hình User provider. Chưa có kết quả runtime Windows hoặc build/chạy image ở lần rà soát này.

Người dùng đã kiểm tra thủ công: phiên ADMIN/STAFF pending MFA bị chặn trước Appointment, sau TOTP request đến Appointment. Kết quả này có ích cho happy path nhưng chưa bao phủ nhiều phiên, enrollment lại, thu hồi, proof sai context hoặc replay.

[Báo cáo M2-006](m2-integration-006-live-e2e-report.md) đã hiệu chỉnh các tuyên bố ACCEPTED trước đó: kết quả synthetic Gateway/upstream không thay cho năm business service thật và client thật.

## 4. Điểm chặn bảo mật và phiên

### SEC-01 — Token chưa được ràng buộc đúng application session — P0

**Bằng chứng:** [internal-verify.ts](../../../services/user-service/src/modules/auth/internal-verify.ts) xác minh token ra user, lấy `listActiveSessions(profile.id)` rồi chọn `activeSessions[0]`. Nếu không tìm thấy session, handler fallback trả profile với trạng thái tài khoản. Provider verify hiện chỉ trả user ID.

**Ảnh hưởng:** trạng thái một phiên có thể bị dùng để đánh giá token của phiên khác; account ACTIVE có thể bị hiểu thành session ACTIVE khi không tìm được session ứng dụng. Các bảo đảm MFA, logout current và revoke theo thiết bị vì vậy chưa được chứng minh đầy đủ.

**Khắc phục:** ràng buộc token/provider session với đúng application session bằng dữ liệu server xác minh; không tin session ID do public client tự khai. Không có session hợp lệ phải từ chối. Refresh phải giữ đúng quan hệ phiên và token rotation. Đảm bảo Gateway cache không phục hồi phiên bị thu hồi.

**Nghiệm thu:** hai thiết bị có session khác nhau; pending không hưởng ACTIVE của thiết bị khác; logout/revoke đúng phạm vi; token phiên cũ không dùng được sau revoke kể cả khi tài khoản có phiên khác; không fallback account ACTIVE.

### SEC-02 — Enrollment MFA chưa bảo vệ tài khoản đã có factor verified — P0

**Bằng chứng:** [MFA routes](../../../services/user-service/src/modules/mfa/routes.ts) cho enroll sau resolve actor; [MfaService](../../../services/user-service/src/mfa-service.ts) tạo factor mới mà không kiểm tra factor verified hiện có. Gateway cho phép enroll khi PENDING_MFA.

**Ảnh hưởng:** theo đường mã hiện có, người biết mật khẩu có thể có cơ hội đăng ký factor mới của mình thay vì chứng minh sở hữu factor hiện tại. Đây là nguy cơ vượt ý nghĩa lớp bảo vệ thứ hai; chưa thực hiện tấn công thử trong lượt này.

**Khắc phục:** tách policy enrollment lần đầu, thêm/đổi factor và recovery. Khi đã có factor verified, phiên pending không được tự thêm factor. Kiểm tra state/role/purpose của challenge và verify tại User Service; chỉ allowlist URL ở Gateway là chưa đủ.

**Nghiệm thu:** first enrollment thành công; pending account đã enroll bị từ chối thêm factor; purpose không hợp lệ với state bị chặn; challenge của factor/user/session khác không dùng được. Recovery có audit và không cho reset MFA chỉ bằng mật khẩu.

### SEC-03 — Proof quản trị chưa bắt buộc đủ context/session và chưa nguyên tử — P0

**Bằng chứng:** [User routes](../../../services/user-service/src/modules/users/routes.ts) verify proof với purpose + actor, không truyền session; chỉ so sánh operation/target/status/role nếu field tồn tại. `consumeProof` thực hiện trước `updateUser`, không nằm trong cùng transaction nghiệp vụ trong đường xử lý này.

**Ảnh hưởng:** context thiếu trường có thể không bị từ chối, proof chưa gắn chặt thao tác cụ thể. Lỗi sau khi consume có thể làm mất proof mà chưa đổi dữ liệu, gây retry không nhất quán.

**Khắc phục:** schema bắt buộc operation, target và nội dung thay đổi; kiểm tra actor/session hiện tại, expiry và context chính xác. Thiết kế transaction tiêu thụ proof + cập nhật tài khoản + session revocation/audit và chiến lược cache invalidation. Retry cùng ý định không tạo side effect trùng.

**Nghiệm thu:** thiếu context, sai target/payload/session bị chặn; hai request cạnh tranh chỉ một lần commit; rollback không mất proof vô cớ; đổi role/status không giữ quyền cũ qua cache trái policy.

### SEC-04 — TOTP secret chưa được mã hóa trong đường ghi ứng dụng — P1 trước dữ liệu thật

**Bằng chứng:** MfaService truyền `secret` trực tiếp cho repository `createMfaFactor`; repository lưu vào `secret_encrypted` và verify đọc thẳng giá trị đó làm TOTP key. Tên cột không chứng minh có mã hóa ở ứng dụng.

**Khắc phục:** mã hóa có xác thực, quản lý khóa ngoài database, hỗ trợ version/rotation và migration dữ liệu hiện có. TOTP secret cần giải mã để verify nên không thay bằng hash một chiều. Không ghi secret/token/code vào log.

**Nghiệm thu:** giá trị lưu khác plaintext, giải mã bằng khóa hợp lệ, sai khóa/tamper fail closed, có quy trình chuyển dữ liệu cũ.

## 5. Điểm chặn đóng gói và triển khai

### DEP-01 — Runtime image thiếu workspace package — P0 đối với deploy container

[Node Dockerfile](../../../infrastructure/docker/node-service.Dockerfile) copy `node_modules` vào runner nhưng không copy `packages/`. Local npm workspace `@clinic/request-logging` là symlink tới `../../packages/request-logging`; package này được runtime import. Image vì vậy có nguy cơ lỗi module-not-found dù build stage thành công.

Cần đóng gói đúng vị trí workspace hoặc tạo artifact runtime đã bundle đầy đủ, dùng dependency install từ lockfile và kiểm tra cả sáu image trên môi trường sạch. Không dựa vào `node_modules` trên máy lập trình viên.

### DEP-02 — Migration chưa có artifact và quy trình release đầy đủ — P1

Các runner đọc SQL từ `infrastructure/supabase/...` và service `migrations/`, trong khi runner image chỉ copy `dist` và package manifest, còn đổi vị trí `dist` về `/app/dist`. Script package cũng vẫn được thiết kế cho source workspace. Không thể coi image hiện tại là migration image tự đủ.

Cần một migration job có đủ artifact/đường dẫn, chạy trên đúng năm database riêng trước service version mới, có version/checksum/lock theo policy, kiểm tra fresh database và upgrade. Doctor/Appointment hiện chạy schema SQL trực tiếp; cần đánh giá version tracking cho các thay đổi tiếp theo. Backup/restore và compatibility rollback phải được diễn tập; không tự chạy schema phá dữ liệu lúc boot.

### DEP-03 — Network debug chưa chỉ bind loopback — P1

[Debug Compose](../../../infrastructure/compose/docker-compose.debug.yml) chỉ Doctor bind `127.0.0.1`; User/Appointment/Record/Notification publish cổng không có host bind. Base Compose dùng expose cho domain services là hướng đúng.

Cần bind tất cả debug ports về loopback; production không bật debug override, chỉ public Gateway và Web qua HTTPS. Domain guards hiện dùng forwarded identity ở một số route; phải xác nhận trust boundary từ Gateway, không dựa vào client tự gửi `X-Role`/`X-User-Id`. Network riêng bổ sung cho xác thực, không thay thế nó.

### DEP-04 — Chưa thấy shutdown lifecycle và giới hạn phụ thuộc đồng bộ — P1

Không thấy SIGTERM/SIGINT handler để dừng HTTP listener, ngừng claim outbox, chờ in-flight có giới hạn và đóng pool. Một số pool có connection timeout, không đồng nhất trên cả năm service.

Cần shutdown có kiểm soát, timeout ngân sách rõ cho DB/HTTP và retry phù hợp outbox. Chỉ thử lại request ghi khi có idempotency rõ; không retry mù. Nghiệm thu restart giữa lúc chốt/dispatch không mất event hoặc sinh tác dụng trùng.

### DEP-05 — Quy trình vận hành chưa có bằng chứng hoàn chỉnh — P1

Compose có restart policy và health checks, nhưng chưa thấy bộ runbook đầy đủ và bằng chứng triển khai cuối cùng cho TLS/domain, secret rotation, release image, migration, log/alert, backup/restore, rollback. Chưa thấy workflow CI trong checkout này để tự bắt lỗi build/test/package mỗi lần cập nhật.

CI có thể làm sau staging nội bộ nếu quy trình thủ công có kiểm soát; trước production phải có release tái lập được, biết version nào đang chạy và biết cách phục hồi. Một Gateway instance phù hợp MVP; nếu nhân nhiều instance phải thiết kế lại invalidation/rate-limit/worker coordination thay vì mặc định RAM cache đã đồng bộ.

## 6. Khoảng trống tính năng và tài liệu

- Password forgot/recovery exchange/reset/change hiện trả `503 AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED` trong [auth routes](../../../services/user-service/src/modules/auth/routes.ts). Cần triển khai hoặc chính thức loại khỏi release và ghi rõ trên client; chưa được ghi là API hoạt động 100%.
- Supabase provider hiện `signOut({scope:"global"})` trong [provider](../../../services/user-service/src/modules/auth/provider.ts). Cần kiểm tra lại logout current so với all theo contract và ảnh hưởng trên thiết bị khác.
- Contract v2 chưa có trong backend checkout; bản tại repo frontend đang có thay đổi chưa commit. Phải chốt snapshot hợp đồng vào nơi được version-control và thống nhất authority trước release; OpenAPI hiện có không tự chứng minh mọi semantics v2 đã khớp.
- Web/App mới cần chọn SHA release tương thích, không mặc định frontend cũ nằm trong backend branch là UI đã duyệt. Build/deploy phải lấy đúng artifact frontend.
- Chỉ cam kết notification IN_APP và các mốc reminder đã triển khai. Không coi push, email recovery hoặc các extension tùy chọn là hoàn thành vì UI có nút hoặc có endpoint placeholder.

## 7. Kế hoạch đóng các điểm thiếu

| Thứ tự | Owner/task đề xuất | Phạm vi | Điều kiện hoàn tất |
| --- | --- | --- | --- |
| 1 | TV2 + TV1 / M2-USER-006 | SEC-01 session-token binding, refresh/logout/revoke và cache | Regression nhiều phiên qua Gateway, không fallback cấp quyền |
| 2 | TV2 / M2-USER-007 | SEC-02 enrollment/purpose/state/recovery policy | Pending không thêm factor để vượt MFA; first enroll đúng |
| 3 | TV2 + TV1 / M2-USER-008 | SEC-03 proof quản trị, transaction và invalidation | Sai context/session bị chặn, race/retry có bằng chứng |
| 4 | TV2 / M2-USER-009 | SEC-04 mã hóa TOTP secret | Migration/rotation được kiểm tra |
| 5 | TV1 + providers / M2-PLATFORM-004 | DEP-01–05 image, migrations, network, lifecycle và runbook | Gói sáu backend chạy sạch trên staging cô lập |
| 6 | TV1 + TV2/3/4 / M2-INTEGRATION-007 | Chạy lại mandatory live flows trên snapshot đã chốt | Ghi status, SHA, migration, artifact và pass/fail/skip từng hành trình |

Đây là phân công đề xuất cho vòng tiếp theo, chưa ghi nhận các task này được thực thi hoặc ACCEPTED. Làm commit nhỏ theo vấn đề/service, chỉ commit local theo yêu cầu hiện tại; không tự push/merge/deploy.

## 8. Cổng nghiệm thu

### Cho phép staging public với dữ liệu giả

- [ ] Đóng SEC-01/02/03 và kiểm tra guard public/internal; không cho bỏ MFA để test tiện hơn.
- [ ] Đóng DEP-01/02/03; image và migration chạy được trên máy sạch.
- [ ] Chốt contract, các SHA Web/App/backend và dữ liệu tổng hợp riêng.
- [ ] Cấu hình HTTPS, credential riêng và log không chứa bí mật; biết cách dừng/rollback.

Staging nội bộ cô lập có thể được dựng trước để xác minh các mục trên, không phải bằng chứng đã đủ mở Internet.

### Chốt M2 live integration

- [ ] PATIENT đặt → STAFF MFA/confirm/check-in → DOCTOR MFA mở hồ sơ → draft → context/proof chốt → FINAL → COMPLETED → PATIENT đọc kết quả/notification.
- [ ] Bệnh nhân khác/bác sĩ không phân công/STAFF/ADMIN không đọc được nội dung bệnh án ngoài quyền.
- [ ] Session pending/locked/expired/revoked, nhiều thiết bị, proof/grant replay và payload mismatch bị chặn.
- [ ] PostgreSQL thật: concurrent booking, optimistic version, proof consumption, idempotency và outbox/dedup.
- [ ] Upstream mất kết nối không trả success/empty giả; restart worker phục hồi được.
- [ ] Bằng chứng client thật hoặc phạm vi API-only được ghi đúng nhãn; mandatory skip vẫn chặn nghiệm thu.

### Cho phép production

- [ ] Các điều kiện staging và live integration đã đạt trên artifact cuối.
- [ ] SEC-04, logout semantics và password/recovery scope đã xử lý hoặc loại khỏi release rõ ràng.
- [ ] Thử migration upgrade, backup/restore, graceful restart và rollback.
- [ ] Có người chịu trách nhiệm theo dõi lỗi/DB/outbox và quy trình xử lý sự cố.

## 9. Quản lý tài liệu sau đợt rà soát

Báo cáo này là điểm vào trạng thái giai đoạn hiện hành. Contract/kiến trúc/Swagger vẫn là nguồn mô tả API và thiết kế; không dùng báo cáo để âm thầm sửa hợp đồng.

Các kế hoạch/PR readiness/matrix/handoff cũ được lưu tại [archive 23/11/2026](../2026-11-23-project-status/README.md). Nội dung ACCEPTED trong archive chỉ là phát biểu của snapshot lịch sử, không phải xác nhận hiện tại.

Task và report M2-006 còn ở thư mục active vì live acceptance chưa hoàn tất; giữ env example và [LIVE-SMOKE-GUIDE](LIVE-SMOKE-GUIDE.md) để thực thi. Các baseline/branch cũ trong đó phải được cập nhật cho lần chạy mới; không tái sử dụng số liệu lịch sử làm kết quả mới.
