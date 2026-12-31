# Báo cáo đối chiếu mã nguồn và khoảng thiếu E2E theo API Contract v2

> **Ngày cập nhật:** 17/11/2026 (Asia/Ho_Chi_Minh).
>
> **Kết luận:** Nhiều thành phần đã có mã triển khai, nhưng còn lỗi tích hợp và thiếu yêu cầu contract. Chưa có đủ bằng chứng để đánh dấu các luồng trong báo cáo này là E2E PASS.
>
> **Chuẩn đối chiếu:** [API Contract v2](../../api-contract-v2.md), đặc biệt mục 3.3–3.4, 8, 10, 12–14, 16.4 và 17; [quy định ownership](../../../.agents/rules.md).

## 1. Phạm vi, phiên bản và giới hạn bằng chứng

| Nguồn | Phiên bản được đối chiếu | Cách kiểm tra / giới hạn |
|---|---|---|
| Repo chính | Nhánh `feat/m3-ui-acceptance-integrated`, HEAD `bbd251a5f939b59d64d569595481282d00c9c383` | Đọc frontend và contract trong working tree thực tế, bao gồm thay đổi chưa commit |
| Backend v2 | Commit `7607db9c36a2437db659028f2f0b4034516bfcd0`, nhánh được liệt kê là `test/m2-integration-005-api-v2-clinic-workflow` | Đọc các Git object bằng `git show 7607db9:<path>` từ repo chính |
| Worktree backend | `/home/Williams/Projects/ClinicAppoiment-worktrees/backend-openapi` | Đường dẫn nằm ngoài approved root của plugin; chưa đọc được working tree và thay đổi chưa commit tại đây |
| Compatibility matrix và bàn giao backend | `docs/compatibility-matrix-v2.md`, `docs/m2-integration-005-handoff.md` tại `7607db9` | Là tài liệu mô tả yêu cầu/kết quả trước đó; không thay thế kiểm chứng runtime mới |

Repo chính có thay đổi chưa commit ở panel bệnh án, session context, test bệnh án, contract v2 và docs/README; báo cáo này cũng chưa được Git theo dõi tại lúc bắt đầu sửa. Vì vậy kết luận frontend không chỉ dựa vào HEAD `bbd251a`. Các dòng tham chiếu bên dưới là vị trí tại lần rà soát; cần đối chiếu lại khi file thay đổi.

Đây là rà soát mã nguồn và bằng chứng test trong các nhóm đã nêu, không phải audit đầy đủ mọi endpoint hoặc kiểm thử hệ thống đang chạy. Lượt rà soát này không chạy test suite, live Gateway, Supabase Auth, migration hay DB; không có kết quả runtime mới để công bố.

### 1.1 Hai worktree khác nhau không tự tạo blocker P0

Bản báo cáo trước ghi frontend trong worktree backend còn ở baseline `4408c09`. Lượt cập nhật này không kiểm tra lại working tree đó, nên không coi nhận định này là trạng thái hiện tại đã xác minh.

Frontend và backend có thể chạy từ hai checkout khác nhau nếu cấu hình Gateway, DTO, migration và phiên bản tương thích. Cần ghi rõ bộ SHA được dùng khi kiểm thử. Merge/cherry-pick là một phương án tổ chức mã; không mặc định phải merge toàn bộ UI vào nhánh backend, và chưa đủ căn cứ gọi sự khác worktree là P0.

## 2. Cách đọc trạng thái

| Nhãn | Ý nghĩa |
|---|---|
| Có mã | Đã tìm thấy implementation; chưa chứng minh mọi điều kiện contract hoặc vận hành |
| Một phần / lệch contract | Đã có một số thành phần nhưng còn thiếu hoặc không khớp |
| Chưa có luồng | Chưa tìm thấy đường gọi/UI cần thiết trong phạm vi frontend đã kiểm tra |
| Chưa xác minh live | Chưa có bằng chứng chạy frontend → Gateway → service → DB trên bộ phiên bản được ghi nhận |
| Ngoài phạm vi bắt buộc | Không có yêu cầu tương ứng trong contract hiện tại; không tính thành lỗi thiếu tính năng |

Ưu tiên P1/P2 dưới đây là đề xuất phục vụ xử lý: P1 cho lỗi chặn luồng chính hoặc yêu cầu bảo vệ dữ liệu/phiên; P2 cho phần chức năng và tính đúng đắn còn thiếu. Không tính phần trăm hoàn thành từ số dòng trong ma trận.

## 3. Ma trận những gì đã có và còn thiếu

| Luồng | Backend tại 7607db9 | Web hiện tại | Mobile PATIENT hiện tại | Kết luận từ mã / bằng chứng E2E |
|---|---|---|---|---|
| Đăng ký/đăng nhập email và mật khẩu | Có routes và tạo phiên | Có xử lý đăng nhập cho role quản lý; không có nghĩa Web dành cho PATIENT | Có sign-in/sign-up | Có mã; chưa xác minh live |
| STAFF/ADMIN đăng nhập TOTP | Tạo PENDING_MFA; response dùng session.state | Kiểm tra session.status nên không nhận đúng trạng thái backend | Không áp dụng | Lệch DTO, G01; chưa xác minh live |
| Báo hoạt động phiên | Có activity route và tính hạn theo role; cần kiểm chứng đúng phiên/thiết bị | Chưa gọi activity | Chưa gọi activity | Thiếu consumer, G02 |
| Khóa 15 phút / mở khóa STAFF/ADMIN | Có logic LOCKED và UNLOCK_SESSION | Thiếu quản lý khóa và UI mở khóa | Không áp dụng | Chưa có luồng Web, G03 |
| Hạn phiên STAFF/ADMIN tối đa 8 giờ | Có absoluteExpiresAt cố định | Chưa quản lý đầy đủ metadata hạn phiên; chưa xác minh UX khi hết hạn | Không áp dụng | Có logic backend; chưa nghiệm thu toàn luồng, G03 |
| Danh sách/thu hồi phiên | Có GET/DELETE routes và kiểm tra chủ sở hữu khi xóa | Chưa có UI | Chưa có UI | Chưa có luồng client; chưa chứng minh invalidation toàn hệ thống, G04 |
| Khôi phục/đổi mật khẩu | Bốn routes trả 503 fail-closed | Chưa có form/luồng | Chưa có form/luồng | Chưa sử dụng được; không phải hoàn thành nghiệp vụ, G05 |
| ADMIN đổi role/status | Schema strict chưa nhận/kiểm tra proof | Gửi PATCH trực tiếp, chưa step-up TOTP | Không áp dụng | Lệch contract, G06 |
| PATIENT tạo lịch hẹn | Có kiểm tra key và replay cho create | Booking tại quầy chưa được đánh giá đầy đủ trong lượt này | create() nhận và gửi key | Có mã; cần kiểm chứng giữ nguyên key khi retry và live booking |
| Confirm/check-in/cancel/no-show tại quầy | Có transition; thiếu key/replay theo contract v2 | Có UI action nhưng không gửi key | Không áp dụng | Một phần, G07; không đánh PASS |
| PATIENT hủy/đổi lịch | Có routes; thiếu key/replay cho transition/reschedule | Không áp dụng cho PATIENT | Không gửi key qua _change() | Thiếu cả producer/consumer, G07 |
| DOCTOR xin quyền đọc lâm sàng | Có grant/proof API và hai accessMode | Có TOTP challenge/verify và X-Clinical-Grant | Không áp dụng | Có mã; cần kiểm chứng ràng buộc actor/session/ca qua Gateway |
| DOCTOR tạo/lưu/chốt bệnh án | Có context/digest/proof, version và outbox; chưa thấy xử lý key tại các public create/chốt đã kiểm tra | Có flow TOTP; thiếu key; PATCH DRAFT thiếu expectedVersion | Không áp dụng | Một phần, G08; chưa xác minh FINAL → COMPLETED |
| Chặn hoàn tất lịch trực tiếp | Route DOCTOR trả 409 MEDICAL_RECORD_REQUIRED | Bảng lịch không cung cấp action complete trực tiếp | Không áp dụng | Có guard trong mã; chưa xác minh runtime |
| PATIENT xem bệnh án/đơn thuốc | Có nhánh lọc FINAL theo chủ sở hữu trong mã đã đối chiếu | Không có Patient Web | Có giao diện xem kết quả | Có mã; chưa chứng minh live và ca đọc chéo bị chặn |
| Đọc tất cả thông báo | Có bulk route/cutoff được ghi nhận | Gọi read-all nhưng tự đặt count = 0 | Lặp từng ID trong trang 1, tối đa 20 mục | Một phần, G09 và G10 |
| Giữ phiên khi refresh gặp lỗi tạm thời | Chưa đánh giá lại đầy đủ provider/runtime | Có cơ chế recovery riêng; chưa nghiệm thu live | Bắt mọi lỗi refresh rồi xóa phiên | Mobile lệch contract, G11 |

Các luồng có mã nhưng chưa có lỗi cụ thể được ghi nhận vẫn mang trạng thái “chưa xác minh live”; không suy ra rằng chúng chắc chắn chạy đúng.

## 4. Các khoảng thiếu và điều kiện hoàn thành

### G01 — P1: DTO phiên không khớp, chặn bước TOTP đầu phiên

**Đã có:** User Service tạo phiên PENDING_MFA cho STAFF/ADMIN; Web có hàm tạo challenge và xác minh TOTP.

**Bằng chứng:** Backend `services/user-service/src/auth.ts:171–178` dùng `formatSessionMetadata()`; `session-service.ts:69–79` trả `state`. [session-context.tsx](../../../apps/clinic-management-web/src/lib/session/session-context.tsx) tại dòng 253–260 kiểm tra `sessionObj.status === "PENDING_MFA"`.

**Còn thiếu:** Thống nhất DTO và đọc trạng thái đúng contract. Với hai bản mã đang đối chiếu, điều kiện này không khớp; Web có thể chuyển sang authenticated mà chưa hoàn thành MFA, trong khi backend/Gateway vẫn phải chặn nghiệp vụ. Không coi đây là bằng chứng backend cho phép bypass.

**Điều kiện hoàn thành:** Test dùng response thật dạng `session.state`; STAFF/ADMIN bắt buộc qua TOTP, sai mã/hết challenge có thể phục hồi, chưa xác minh không gọi được nghiệp vụ; xác minh xong phiên ACTIVE. Kiểm tra cả tài khoản chưa enroll factor, không chỉ factor đã chuẩn bị sẵn.

### G02 — P1: Chưa báo hoạt động thật để duy trì phiên

**Đã có:** Backend `auth.ts:399–430` có activity handler; `session-service.ts:195–224` cập nhật hạn theo role.

**Bằng chứng:** Chưa tìm thấy lời gọi `/auth/session/activity` hoặc alias `/auth/activity` trong Web/Mobile đã khảo sát. [GatewaySessionProvider](../../../apps/patient-app/lib/core/session/gateway_session_provider.dart) chỉ quản lý access-token expiry/refresh.

**Còn thiếu:** Gửi activity khi foreground và có tương tác thực tế, gộp tối đa một lần/phút theo contract mục 3.3. Không chạy heartbeat vô điều kiện lúc idle/background; refresh/polling không được kéo dài phiên. Thiếu activity cũng ảnh hưởng lockAt của STAFF/ADMIN, không chỉ hạn 30/15 ngày.

**Điều kiện hoàn thành:** Tương tác thật kéo dài đúng hạn, background không kéo dài; phiên đã hết hạn/khóa không được hồi sinh bằng activity. Backend phải xác định đúng phiên từ credential: handler hiện chọn `activeList[0]`, nên cần kiểm chứng riêng với hai thiết bị để không gia hạn nhầm phiên.

### G03 — P1: Thiếu luồng khóa/mở khóa và xử lý hạn phiên STAFF/ADMIN

**Đã có:** Backend có đánh giá LOCKED, hạn tuyệt đối 8 giờ và xử lý purpose UNLOCK_SESSION.

**Bằng chứng:** [session.ts](../../../apps/clinic-management-web/src/lib/session/session.ts) chỉ có trạng thái UI loading/authenticated/unauthenticated; [session-context.tsx](../../../apps/clinic-management-web/src/lib/session/session-context.tsx) chưa quản lý trạng thái khóa. [client.ts](../../../apps/clinic-management-web/src/lib/api/client.ts) có thông điệp AUTH_SESSION_LOCKED nhưng chưa nối thành quy trình mở khóa.

**Còn thiếu:** Khóa UI phù hợp khi nhận trạng thái LOCKED, giữ dữ liệu và credential, xác minh TOTP đúng purpose để tiếp tục; phân biệt hết phiên 8 giờ với khóa nhàn rỗi. Chưa xác minh cảnh báo/hành vi hết ca. Không khẳng định F5 hoặc xóa cookie là cách phục hồi hợp lệ.

**Điều kiện hoàn thành:** Khóa sau 15 phút idle; tương tác hợp lệ gia hạn lockAt; unlock không kéo dài mốc 8 giờ; hết 8 giờ phải đăng nhập lại. Test timeout/503 giữ dữ liệu và không dùng refresh để vượt khóa.

### G04 — P2: Thiếu quản lý phiên phía client

**Đã có:** Backend `auth.ts:433–455` liệt kê phiên và thu hồi phiên thuộc chủ tài khoản.

**Còn thiếu:** UI Web/Mobile xem phiên, nhận diện phiên hiện tại và thu hồi phiên khác; chưa chứng minh metadata đúng thiết bị, hiệu lực thu hồi qua Gateway/cache và xử lý phiên bị thu hồi phía client.

**Điều kiện hoàn thành:** Hai phiên synthetic độc lập; thu hồi đúng phiên đích, credential phiên đó bị từ chối trong giới hạn invalidation đã thống nhất, phiên còn lại không bị tác động nhầm.

### G05 — P1 đề xuất: Khôi phục/đổi mật khẩu chưa sử dụng được

**Bằng chứng:** Backend `auth.ts:573–607` trả `503 AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED` cho forgot, recovery/exchange, reset và change; frontend chưa có luồng tương ứng.

Fail-closed là hành vi bảo vệ khi chưa triển khai, không phải chức năng đã hoàn thành. SMTP chỉ là một dependency của recovery; đổi mật khẩu trong phiên còn cần currentPassword, policy, proof khi yêu cầu và invalidation, không nên quy toàn bộ bốn routes về thiếu SMTP.

**Điều kiện hoàn thành:** Chốt policy còn mở ở contract mục 17, triển khai backend và client đồng bộ; recovery context đúng mục đích/hạn/một lần dùng; không lộ tài khoản và không bỏ MFA; kiểm chứng thu hồi phiên theo policy. Nếu chưa đưa vào release, ghi rõ chức năng chưa khả dụng thay vì tỷ lệ “0% E2E”.

### G06 — P1: ADMIN đổi role/status chưa có step-up proof

**Bằng chứng:** Backend `services/user-service/src/index.ts:251–265` chỉ nhận `{status}` hoặc `{role}` qua schema strict và gọi updateUser. [users-panel.tsx](../../../apps/clinic-management-web/src/features/users/users-panel.tsx) tại dòng 97–143 gửi PATCH trực tiếp.

**Còn thiếu:** Challenge AUTHORIZE_SENSITIVE_OPERATION, xác minh proof gắn actor/session/operation/resource/nội dung thay đổi, tiêu thụ proof và invalidation quyền/phiên/cache. Chỉ thêm field vào schema chưa đủ.

**Điều kiện hoàn thành:** Request không proof, proof sai context/hết hạn/replay đều bị từ chối; proof hợp lệ chỉ áp dụng đúng thay đổi; role cũ/grant cũ không tiếp tục được dùng sau cập nhật.

### G07 — P1: Idempotency lịch hẹn thiếu ở cả backend, Web và Mobile

**Chuẩn:** Contract mục 12.2 yêu cầu key cho create/reschedule/transition, scope actor + operation + resource + key, fingerprint payload và replay.

**Đã có:** Mobile create gửi key; backend create kiểm tra key và gọi findReplay/createBooking.

**Bằng chứng còn thiếu:**

- Backend `services/appointment-service/src/index.ts:269–290,652–689`: transition/reschedule chưa đọc key hoặc thực hiện replay theo contract.
- [appointment-api.ts](../../../apps/clinic-management-web/src/features/appointments/appointment-api.ts) dòng 62–80: Web confirm/cancel/check-in/no-show không truyền key.
- [appointment_repository.dart](../../../apps/patient-app/lib/features/appointments/data/appointment_repository.dart) dòng 113–117,179–192: Mobile cancel/reschedule gọi _change() không truyền key.

**Điều kiện hoàn thành:** Backend lưu kết quả/fingerprint bền vững và xử lý cạnh tranh; client giữ nguyên key cho cùng ý định sau timeout, không phát key mới mỗi lần retry. Replay cùng payload trả kết quả trước, khác payload trả 409; không tạo thêm event/tác dụng phụ. Chạy cả kiểm thử DB thật và client qua Gateway. Không sửa riêng header Mobile rồi đánh hoàn thành.

### G08 — P1: Bệnh án thiếu key và kiểm soát phiên bản ở client

**Đã có:** Web tạo finalization context, challenge/verify TOTP và gửi proof/context; backend có các nhánh kiểm tra digest/version, finalize và outbox.

**Bằng chứng:**

- [medical-records-panel.tsx](../../../apps/clinic-management-web/src/features/medical-records/medical-records-panel.tsx) dòng 420–438: POST/PATCH không truyền idempotencyKey; expectedVersion chỉ được thêm khi có authorization FINAL, nên PATCH lưu DRAFT thiếu expectedVersion.
- Backend `services/medical-record-service/src/index.ts`: các public create/PATCH/finalize đã khảo sát chưa xử lý Idempotency-Key; schema PATCH cho expectedVersion optional.

**Còn thiếu:** Key/replay theo contract mục 13.3 và optimistic concurrency cho sửa DRAFT. Sự tồn tại của consumed_proofs/unique record không tự thay thế việc trả lại kết quả cho request cùng ý định sau timeout. Cần kiểm chứng riêng tính nguyên tử của từng đường POST FINAL/PATCH FINAL/finalize, không suy ra từ một đường đã có outbox.

**Điều kiện hoàn thành:** Hai editor cùng version không ghi đè; stale version trả 409 và giữ nháp; retry sau response mất không tạo bệnh án/event mới hoặc bị kẹt do proof đã tiêu thụ. FINAL đã lưu vẫn bất biến khi callback lỗi; UI phân biệt appointmentCompletion PENDING và COMPLETED; callback có retry/dedup trên DB thật.

### G09 — P2: Web bulk read-all chưa bảo toàn unread count/cutoff

**Đã có:** [notifications-panel.tsx](../../../apps/clinic-management-web/src/features/notifications/notifications-panel.tsx) dòng 219–236 gọi read-all với readBefore ISO.

**Còn thiếu:** Sau thành công, code tự đặt unreadCount = 0, đánh dấu toàn bộ item hiện có READ hoặc xóa danh sách UNREAD; không dùng unreadCount từ response. Việc gọi refreshUnreadCount sau đó không thay thế xử lý chính xác các thông báo đến sau cutoff.

**Điều kiện hoàn thành:** Dùng kết quả server hoặc tải lại count/list; thông báo mới sau cutoff vẫn UNREAD, tổng/phân trang nhất quán, retry giữ cutoff. Test lệch đồng hồ client vì server không nhận cutoff tương lai theo contract mục 14. Không coi “đã gọi endpoint” là bulk flow đã hoàn chỉnh.

### G10 — P2: Mobile đọc tất cả chỉ xử lý trang đầu

**Bằng chứng:** [notifications_page.dart](../../../apps/patient-app/lib/features/notifications/notifications_page.dart) dòng 40–52 lấy page 1, limit 20; dòng 73–81 lặp các ID UNREAD trong _items để PATCH từng mục.

**Còn thiếu:** Bulk read-all toàn tập theo cutoff, phân trang danh sách và count thật. Lỗi không chỉ là N requests: thông báo nằm ngoài 20 mục đã tải không được đọc.

**Điều kiện hoàn thành:** Fixture trên 20/100 thông báo; một bulk request xử lý toàn tập theo cutoff; count/list cập nhật từ server; thông báo mới không bị nuốt; lỗi một phần/mạng có đường phục hồi rõ.

### G11 — P1: Mobile xóa phiên khi refresh gặp lỗi tạm thời

**Bằng chứng:** [gateway_session_provider.dart](../../../apps/patient-app/lib/core/session/gateway_session_provider.dart) dòng 109–122 bắt mọi exception của refresh rồi gọi _clearSession(); restoreSession cũng có nhánh catch xóa phiên.

**Còn thiếu:** Phân biệt credential hết hiệu lực/thu hồi với timeout, mất mạng, 503 hoặc response tạm thời không hợp lệ theo contract mục 3.4.

**Điều kiện hoàn thành:** Mất mạng/503 giữ credential và cho retry; request nghiệp vụ không được giả thành công khi token không dùng được; chỉ xóa phiên khi có căn cứ kết thúc phiên. Test cả restore và refresh, kể cả refresh đồng thời.

## 5. Clinical grant: phạm vi hiện hành và phần chưa được nghiệm thu

Contract mục 13.2 hiện quy định đúng hai mode:

| Mode | Phạm vi |
|---|---|
| CURRENT_ENCOUNTER | Ca được phân công đủ điều kiện, TOTP mới, đọc tiền sử FINAL của patient và DRAFT ca mình theo quyền |
| AUTHORED_HISTORY | Đọc lại hồ sơ mình phụ trách, cần recordId và xác minh mới, giới hạn theo policy |

Backend và Web đã có hai tên mode này. Không có căn cứ trong contract hiện tại để coi thiếu HISTORICAL_VIEW, EMERGENCY_OVERRIDE hoặc REFERRAL_CONSULT là gap bắt buộc; bỏ đầu việc mở rộng enum/UI cấp cứu/hội chẩn khỏi backlog khắc phục này.

Điều đó không chứng minh grant flow đã đạt chuẩn. Cần kiểm tra qua Gateway: proof/grant đúng actor/session/patient/appointment/record, hết hạn/thu hồi, không đọc DRAFT của bác sĩ khác, không tái sử dụng sang ca khác và audit phù hợp. Cửa sổ quyền đọc dài hạn, TTL và các quyết định ở mục 17 phải được ghi nhận; không tự mở quyền vô hạn.

## 6. Bằng chứng test hiện có và giới hạn kết luận

| Nguồn bằng chứng | Nội dung đã quan sát | Có chứng minh live E2E của bộ frontend/backend này không? |
|---|---|---|
| Backend integration harness tại 7607db9 | `packages/openapi-contract-tests/test/integration-harness.test.ts` dùng MockServiceHarness và Map mô phỏng service | Không; không chạy production services/Gateway/DB theo chuỗi frontend thật |
| Test Web bệnh án | `apps/clinic-management-web/test/medical-records.test.tsx` mock session/fetch và response MFA/context | Không; cần test DTO/contract thật và live path |
| Bàn giao M2-INTEGRATION-005 tại 7607db9 | Tài liệu báo 24/24 DB/HTTP integration, 104 contract, 474 backend và 283 Web tests pass | Là kết quả được tài liệu trước đó ghi nhận, chưa được chạy lại hoặc xác minh raw log trong lần này; không suy ra toàn chuỗi E2E pass |
| Mục Live E2E qua Gateway trong bàn giao | Ghi “Sẵn sàng thực hiện” | Chưa có kết quả live E2E thành công được dẫn cho từng flow |
| Lượt cập nhật báo cáo này | Đọc mã, git status/rev-parse/worktree list, git show và rg đối chiếu contract/callers/tests | Bằng chứng rà soát tĩnh; không có kết quả thực thi ứng dụng mới |

Các lệnh metadata/đọc Git thành công trả exit 0; rg không có match trả 1 là kết quả tìm kiếm, không phải một test ứng dụng thất bại. Truy cập trực tiếp worktree backend bị giới hạn approved root; không dùng kết quả commit để đại diện cho thay đổi chưa commit tại đó.

### 6.1 Checklist nghiệm thu còn phải thực hiện

Theo contract mục 16.4, cần ghi rõ frontend/backend SHA, dirty diff hoặc snapshot định danh, cấu hình test đã che secrets, migration/version DB, fixture synthetic, lệnh chạy, exit code, pass/fail/skip và log đã che dữ liệu cho từng ca:

1. PATIENT đăng ký/đăng nhập/refresh, giữ phiên khi mạng lỗi, activity thật và hết hạn.
2. STAFF/ADMIN PENDING_MFA → ACTIVE, khóa 15 phút → UNLOCK_SESSION; giữ nguyên deadline 8 giờ; không vượt guard bằng gọi API trực tiếp.
3. ADMIN step-up đổi role/status, proof sai context/hết hạn/replay; thu hồi đúng phiên và invalidation cache.
4. PATIENT đặt → STAFF confirm/check-in → DOCTOR TOTP/grant/đọc tiền sử → lưu/chốt TOTP → FINAL → callback COMPLETED → PATIENT xem kết quả/notification, toàn chuỗi qua Gateway.
5. PostgreSQL thật: concurrent booking/reschedule, replay/fingerprint mismatch, unique record, expectedVersion conflict, tiêu thụ proof và outbox/dedup.
6. List/search/summary/record picker với hơn 20/100 mục; read-all với thông báo đến sau cutoff và clock skew.
7. Dependency timeout/503, retry sau response mất, giữ nháp và không trả empty/0/success giả; ranh giới quyền giữa hai bệnh nhân/bác sĩ/phiên.
8. Luồng chưa rà soát sâu như quản lý chuyên khoa/bác sĩ/schedule/time-off, booking tại quầy, reminder và điều hướng notification cần test riêng; không suy ra PASS từ ma trận này.

Chỉ gắn E2E PASS sau khi có bằng chứng phù hợp; test skip hoặc mô phỏng không được nâng thành nghiệm thu toàn trình.

## 7. Kế hoạch khắc phục theo ownership

Đây là đề xuất chia việc, chưa tạo assignment hoặc thay task registry. Các mã M2 dưới đây là mã hiện hữu được tài liệu bàn giao tham chiếu, không có nghĩa task đã được mở lại hoặc thay đổi acceptance. Trước giao triển khai phải xác nhận registry, branch/base SHA, owned paths, dependency và checklist; không tự tạo mã M3 thay phân công chính thức.

| Owner chính | M2 tham chiếu | Phạm vi / gap | Phối hợp và điều kiện bàn giao |
|---|---|---|---|
| Member 1 — Platform/Gateway | M2-INTEGRATION-005, M2-PLATFORM-003 | Bộ phiên bản tích hợp, cấu hình Gateway, shared client/harness, evidence live E2E | Review contracts/shared files; phối hợp Member 2–4; không sở hữu business logic User Service |
| Member 2 — User/Auth và UI cùng miền | M2-USER-004 | G01–G04, G06, G11: DTO phiên, activity/lock/unlock, session UI, admin proof, Mobile recovery | Member 1 review shared session/client boundary; Member 3/4 review consumer bị đổi; kiểm chứng đúng phiên/thiết bị |
| Member 2 — Password recovery/change | M2-USER-003 | G05 và UI cùng miền; xác nhận policy/provider trước bật | Member 1 hỗ trợ env; không coi SMTP là toàn bộ acceptance |
| Member 3 — Doctor/Appointment và UI cùng miền | M2-BOOKING-006 | G07 trên backend, Web tiếp đón và Flutter booking/cancel/reschedule | Member 1 review helper/client dùng chung, Member 4 review event/notification consumers |
| Member 4 — Medical Record và UI cùng miền | M2-RECORD-004 | G08, kiểm chứng grant/context/proof/version/outbox và ca hoàn tất appointment | Member 2 review proof/session contract, Member 3 review callback COMPLETED |
| Member 4 — Notification và UI cùng miền | M2-NOTIFY-003 | G09–G10: cutoff/count/pagination/bulk read-all Web và Flutter | Member 1 review shell badge/shared client nếu thay; test toàn tập và race thông báo mới |

Thứ tự xử lý đề xuất: thống nhất baseline và DTO phiên → sửa chặn MFA/lock/proof → bổ sung idempotency và version ở provider/consumer → sửa recovery/read-all → chạy lại test liên quan và live toàn chuỗi. Các nhánh hiện hữu được giữ nguyên; chọn merge/cherry-pick theo dependency đã review, không đổi checkout hoặc ghi đè thay đổi đang làm của thành viên khác.

## 8. Kết luận sử dụng báo cáo

Báo cáo phân biệt phần đã có mã, gap cụ thể và bằng chứng còn thiếu. Các phát hiện G01–G11 cần được đưa vào backlog có owner và acceptance; luồng chưa được kiểm chứng vẫn để “chưa xác minh live”. Chưa đủ căn cứ công bố ứng dụng hoàn thiện hoặc toàn bộ nghiệp vụ cốt lõi đã đạt chuẩn E2E.
