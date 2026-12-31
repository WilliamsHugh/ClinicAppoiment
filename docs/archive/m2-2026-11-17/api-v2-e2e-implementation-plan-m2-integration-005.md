# Kế hoạch hoàn thiện API v2 và E2E cho Web + Patient App

**Ngày lập:** 17/11/2026\
**Task điều phối:** TV1 / `M2-INTEGRATION-005`\
**Căn cứ:** [`api-v2-e2e-audit-report.md`](api-v2-e2e-audit-report.md), [`api-contract-v2.md`](../../api-contract-v2.md), [repository rules](../../../.agents/rules.md), [UI design contract](../../ui-design-contract.md).\
**Mục tiêu:** hoàn thành các luồng bắt buộc cho PATIENT Flutter, Web quản lý và API; chứng minh bằng cùng một bộ SHA frontend/backend chạy qua Gateway và database test. Không dùng tỷ lệ code hoặc mock test để công bố E2E hoàn tất.

## 1. Quyết định phạm vi

Flutter chỉ phục vụ PATIENT; Next.js chỉ phục vụ DOCTOR, STAFF và ADMIN. Cả hai ứng dụng gọi API Gateway; mỗi service sở hữu database riêng. Hạng mục dưới đây chỉ thuộc API Contract v2 và gap G01–G11 trong audit. Không thêm role, service, UI/API tùy chọn hoặc thay đổi visual direction.

Hiện trạng được coi là **chưa E2E hoàn chỉnh**. Có mã, unit test, mock harness hoặc PostgreSQL test riêng lẻ chỉ chứng minh từng lớp; nghiệm thu toàn trình cần chạy ứng dụng khách thật → Gateway → User/Doctor/Appointment/Medical Record/Notification Service → database của service sở hữu.

### Phạm vi bắt buộc

1. PATIENT: đăng ký/đăng nhập, khôi phục phiên, hồ sơ, tìm bác sĩ/chuyên khoa, xem lịch trống, đặt lịch, xem/đổi/hủy lịch, đọc bệnh án/đơn thuốc đã FINAL, danh sách/thông báo chưa đọc/đọc tất cả.
2. STAFF/ADMIN Web: TOTP đầu phiên, phiên 8 giờ và khóa 15 phút, mở khóa, quản lý/thu hồi phiên, thao tác nhạy cảm có step-up proof, tiếp nhận và điều phối lịch.
3. DOCTOR Web: ca được phân công, TOTP theo ca khi đọc bệnh án, lưu nháp có kiểm soát version, TOTP và context khi chốt, xử lý đồng bộ FINAL → appointment COMPLETED.
4. Nền tảng/API: DTO nhất quán, idempotency, quyền theo actor/session/resource, pagination/cutoff, migration, lỗi/timeout/retry và live smoke test qua Gateway.

### Ngoài phạm vi đợt này

- UI hay API gắn nhãn `TÙY_CHỌN` trong contract, ví dụ QR check-in, xuất PDF, push device token và notification preferences.
- Đổi thiết kế đã duyệt, thêm thư viện UI lớn, hoặc viết lại shell/navigation đang hoạt động.
- Dùng Supabase trực tiếp từ client, gọi service/database ngoài Gateway, dữ liệu bệnh nhân thật trong test, hoặc đổi schema/API mà chưa phối hợp consumer.
- Tuyên bố production readiness. E2E của đợt này dùng fixture tổng hợp và database disposable.

## 2. Điều phối: bốn agent, một owner cho mỗi Member

Chạy tối đa **4 agent song song**, mỗi agent gắn cố định với Member ownership trong `.agents/rules.md`; mỗi checkout/nhánh chỉ có một agent ghi. Không chia nhiều agent cùng sửa một domain. Member 1 giữ quyền điều phối shared files và tích hợp.

| Agent | Member / ownership | Task ID | Branch/worktree | Phạm vi chính |
|---|---|---|---|---|
| Agent 1 | TV1 / Member 1 — Gateway, platform, harness, integration | `M2-INTEGRATION-005` và phần platform của `M2-PLATFORM-003` | Giữ nhánh tích hợp hiện có `test/m2-integration-005-api-v2-clinic-workflow`; worktree backend `ClinicAppoiment-worktrees/backend-openapi`. Không tạo nhánh trùng. | Baseline SHA, env/script/harness, compatibility, gateway routing/auth evidence, live E2E runner/report, tích hợp tuần tự |
| Agent 2 | TV2 / Member 2 — User/Auth, profile, patient identity | `M2-USER-004`; `M2-USER-003` chỉ sau khi password recovery policy/provider được duyệt theo contract | Giữ `feat/m2-user-004-session-mfa-api-v2` (HEAD đã biết `738233f`) và checkout riêng cho web/session + Flutter auth/profile. Nếu cần thay API, commit service trên nhánh domain hiện hữu. | G01–G06, G11: session DTO/activity/MFA/lock/unlock/admin proof/session UI, Flutter persistence/recovery/profile |
| Agent 3 | TV3 / Member 3 — Doctor + Appointment | `M2-BOOKING-006` | Giữ `feat/m2-booking-006-appointment-doctor-api-v2` (HEAD đã biết `a89c40f`) và checkout riêng cho web booking/quầy + Flutter appointments. | G07: idempotency end-to-end, slot/booking/cancel/reschedule, staff confirmation/check-in/no-show, appointment UI và deep links |
| Agent 4 | TV4 / Member 4 — Medical Record + Notification | `M2-RECORD-004`, sau đó `M2-NOTIFY-003` ở nhánh độc lập | Giữ `feat/m2-record-004-clinical-grants-finalization` (HEAD đã biết `16c510e`); tạo/giữ nhánh notification theo quy ước chỉ khi xác nhận chưa có nhánh active: `feat/m2-notify-003-patient-notifications`. | G08–G10: clinical grant/context/version/outbox, Flutter patient records/notifications, Web records/notification count/read-all |

### Nhánh consumer UI dự kiến

Để giữ một agent/owner cho mỗi Member nhưng vẫn tách review API và UI, agent làm các nhánh consumer dưới đây sau khi provider contract ổn định. Tên trong repo đã tồn tại nên phải kiểm tra owner, HEAD, dirty state và PR/task registry; nếu đang được dùng hoặc không cùng scope thì không checkout/ghi đè, báo TV1 chọn branch/worktree phù hợp. Không tạo branch trùng.

| Member | Nhánh consumer UI hiện có để kiểm tra | Scope UI |
|---|---|---|
| TV2 | `fix/acceptance-auth-users-profile` | Next.js auth/profile/session; Flutter Patient auth/session/profile |
| TV3 | `feat/tv3-m3-booking-confirmation` | Web appointments/reception; Flutter doctor discovery/booking/appointment lifecycle |
| TV4 | `fix/acceptance-records-notifications` | Web medical records/notifications; Flutter records/notifications |
| TV1 | `fix/acceptance-platform-shell` chỉ nếu shell/config phải đổi | shared API client/routing/build/test harness; không domain page |

Backend branch và consumer UI branch không được ghi cùng lúc bằng hai agents thuộc cùng Member. Người sở hữu thực hiện lần lượt hoặc dùng hai task-specific worktree do chính agent điều khiển; ghi SHA phụ thuộc trước khi tích hợp. Mọi task UI vẫn phải gắn Member và M2 task ID trong handoff, dù tên branch lịch sử chứa `m3`/`acceptance`.

**Không đổi tên hoặc reset các nhánh hiện hữu.** Trước khi giao việc, từng agent phải xác nhận branch HEAD và dirty files vì các SHA trên là snapshot audit, không đảm bảo remote/working tree mới nhất. Task registry được `.agents/rules.md` chỉ tới `~/Downloads/health-human-m2-backend-plan.md`; TV1 phải kiểm tra registry trên máy trước khi assignment và cập nhật status/task mapping. Không suy ra task đã mở hoặc được giao chỉ từ bảng kế hoạch này.

### Nguyên tắc nhánh và commit

- Một task reviewable trên một branch; branch phụ thuộc ghi rõ base SHA, prerequisite và thứ tự tích hợp. Backend domain branch hiện có được tiếp tục, không chép UI vào backend branch.
- Frontend domain work dùng worktree riêng, branch dựa trên nhánh UI tích hợp hiện tại sau khi TV1 chụp baseline dirty diff. Không đổi checkout hay ghi đè thay đổi đang có trong `/home/Williams/Projects/ClinicAppoiment`.
- Commit **local only**. Không push, không mở PR, không merge `main` trong kế hoạch này. Không force push.
- Không cherry-pick commit chưa review. Sau mỗi prerequisite, agent cập nhật branch từ commit đã review; TV1 ghi bảng SHA frontend/backend/API contract cho mọi vòng kiểm thử.
- Shared files (`docs/api-contract-v2.md`, gateway auth/routing, root scripts, lockfile, Flutter/Next shared client/types) chỉ do TV1 điều phối; domain owner review. Nếu API contract thay đổi, provider và mọi consumer đồng ý trước khi implement.

## 3. Thứ tự triển khai và cách chạy song song

```text
P0 Baseline/contract freeze (TV1 điều phối; 4 agent đọc độc lập)
  ├─ P1 Auth/session (TV2) ─┬─ Flutter + Web session consumers
  ├─ P1 Booking/idempotency (TV3) ─┬─ Flutter booking + Web reception
  └─ P1 Clinical record (TV4) ─────┴─ Flutter records + Web doctor records
                    ↓ API/DTO providers ổn định và unit/DB tests pass
P2 Notification full-set/cutoff (TV4), consumer cập nhật song song trong domain
                    ↓
P3 Domain integration qua Gateway (TV1 điều phối, domain owner sửa lỗi của mình)
                    ↓
P4 PATIENT + STAFF + DOCTOR synthetic-data E2E trên một bộ SHA
                    ↓
P5 Accessibility/responsive/regression và acceptance report
```

P1 có thể triển khai song song sau khi baseline và contract được đánh dấu freeze. Nếu phát hiện contract mâu thuẫn, dừng thay đổi consumer phụ thuộc, ghi đề xuất và xin owner liên quan chốt; các phần độc lập vẫn tiếp tục. P2 notification không được phát hành trước khi event payload/idempotency và appointment/record producers thống nhất.

## 4. Task cụ thể theo agent

### Agent 1 — TV1 / Member 1 — `M2-INTEGRATION-005`

**Đầu ra:** bản tích hợp có thể tái lập, không chứa business logic của User/Booking/Record trong Gateway.

1. Chụp baseline: repo/branch/head/dirty diff của frontend, backend worktree và các domain branches; ghi phiên bản API contract, migration version và cấu hình env (chỉ tên biến, không lưu giá trị bí mật).
2. Tạo bảng consumer/provider cho từng route PATIENT và Web; xác nhận prefix Gateway, error envelope, request ID, header strip, per-caller internal auth, timeout và hành vi 503. Request từ client luôn đi qua Gateway.
3. Khóa contract DTO cho session `state`/MFA, pagination, Idempotency-Key, `expectedVersion`, `readBefore` và unread count; xin domain owners review trước khi thay shared types/OpenAPI.
4. Sửa integration harness để kiểm tra contract thật của request/response, nhưng đánh dấu rõ harness/mock không phải live E2E. Hỗ trợ lệnh tạo fixture và reset database disposable an toàn.
5. Cung cấp smoke runner/guide có thể chạy từng service và Gateway; ghi command, SHA, migration state, fixture, exit code, pass/fail/skip. Không log credential, TOTP hoặc PHI.
6. Tích hợp lần lượt sau khi domain PR/commit local được owner review: Auth → Booking → Record → Notification; kiểm tra build/lint/contract và regression trên integrated checkout.

**Acceptance:** 6 tiến trình được health/readiness kiểm tra; route public chỉ qua Gateway; internal routes bị chặn client; mọi service có schema OpenAPI hợp lệ; các response contract được kiểm tra trên cùng revision; báo cáo tách unit/mock, PostgreSQL, Gateway smoke và UI E2E thành nhóm bằng chứng riêng.

### Agent 2 — TV2 / Member 2 — `M2-USER-004` (và `M2-USER-003` nếu sẵn sàng)

**API/session:** xử lý G01–G06 và phần provider của G11. Kiểm tra PENDING_MFA bằng đúng DTO `session.state`; session activity chỉ khi client foreground/tương tác; activity/refresh không hồi sinh phiên hết hạn; STAFF/ADMIN 8h absolute + lock 15 phút; UNLOCK_SESSION; liệt kê/thu hồi đúng session; kiểm tra cache invalidation và step-up proof cho đổi role/status. TOTP factor/challenge phải gắn đúng user/session/purpose/context và chống replay/rate limit.

**Next.js:** hoàn thiện MFA login, retry/hết hạn/recovery state, khóa/mở khóa, session list/revoke theo quyền. Không cho gọi nghiệp vụ trước khi MFA ACTIVE. Không tạo flow UI giả cho endpoint chưa hoạt động.

**Flutter PATIENT:** sửa `GatewaySessionProvider` để:

- lưu/đọc phiên qua secure storage; refresh đồng thời chỉ một lần và thay cặp token nhất quán;
- gọi session activity khi app foreground và sau thao tác thật, không heartbeat nền;
- timeout/503 giữ phiên và cho retry; chỉ xóa phiên khi lỗi hết hạn/thu hồi rõ ràng hoặc logout chủ động;
- logout thu hồi phiên qua Gateway và kết thúc local theo contract;
- profile GET/PATCH chỉ qua Gateway, giữ dữ liệu form khi lỗi và xử lý validation/error thật;
- đăng ký/đăng nhập/refresh khớp response User Service hiện hành và role PATIENT.

`M2-USER-003` chỉ triển khai nếu quyết định SMTP/recovery/factor recovery đã được duyệt và có provider an toàn. Nếu chưa, giữ fail-closed 503, ghi UI trạng thái rõ và không giả vờ gửi email thành công.

**Acceptance:** test DTO khớp API thật; patient session chịu được lỗi mạng/khởi động lại app; STAFF/ADMIN bị chặn hoàn toàn trước TOTP; lock/unlock và absolute timeout có test biên; revoke đúng thiết bị/session; không credential trong logs/analytics.

### Agent 3 — TV3 / Member 3 — `M2-BOOKING-006`

**API:** xử lý G07 ở Appointment/Doctor. POST/PATCH thao tác đặt/đổi/hủy/confirm/check-in/no-show tuân đúng contract idempotency: key ổn định khi retry cùng ý định, fingerprint mismatch 409, actor-scope đúng, DB transaction/constraint bảo vệ slot; giữ trạng thái và key khi response bị mất. Nếu audit và contract bất nhất, thống nhất với TV1 trước khi sửa OpenAPI/client.

**Flutter PATIENT:** hoàn thành luồng contract v2 hiện có, không redesign:

1. khám phá chuyên khoa/bác sĩ → profile/credential tối thiểu → ngày/slot trống;
2. xem booking summary và xác nhận → tạo lịch, chống double tap/retry duplicate;
3. danh sách/lọc/phân trang lịch hẹn; xem chi tiết; đổi lịch theo slot mới; hủy với xác nhận;
4. hiển thị rõ `PENDING/CONFIRMED/CHECKED_IN/COMPLETED/CANCELLED/NO_SHOW`, local date/time, loading/empty/error/offline và retry giữ nguyên lựa chọn.

**Next.js:** đối chiếu thao tác lễ tân confirm/check-in/no-show và doctor schedule với API; gửi idempotency key nếu contract yêu cầu; confirm modal trước thao tác consequential; không để action trái role.

**Acceptance:** concurrency DB chỉ một booking thành công cho slot xung đột; retry cùng key trả kết quả ổn định; key khác fingerprint trả 409; cancel/reschedule giải phóng/giữ slot đúng; Web và Flutter kiểm tra đủ status/permission/error. Mọi request public qua Gateway.

### Agent 4 — TV4 / Member 4 — `M2-RECORD-004`, sau đó `M2-NOTIFY-003`

**Medical Record API/Web:** xử lý G08. Chốt hợp đồng create/finalize idempotency, expectedVersion và proof consumption; grant phải gắn doctor/session/patient/appointment/record/mode; current encounter theo CHECKED_IN; TOTP context khớp; DRAFT không rò rỉ giữa bác sĩ/ca; FINAL bất biến; outbox idempotent và chỉ báo COMPLETED sau xác nhận Appointment. Web lưu nháp, hiển thị conflict có thể phục hồi, giữ input khi lỗi, MFA khi đọc/chốt theo contract.

**Flutter PATIENT:** hoàn thiện lịch sử bệnh án và chi tiết kết quả/đơn thuốc đã FINAL của chính bệnh nhân; không hiển thị DRAFT, không cho sửa bệnh án, phân trang và empty/error/retry; điều hướng từ lịch/thông báo chỉ dùng IDs, không đưa PHI vào URL/payload analytics.

**Notifications G09–G10:** sau khi Record/Appointment event shape được review, thêm unread-count toàn tập, pagination, read-one và bulk read-all với `readBefore` cutoff. Flutter phải đọc tất cả trang hoặc API read-all, không chỉ 20 item trang đầu. Web không tự đặt unread count về 0 khi request thành công nếu response/cutoff chưa chứng minh điều đó.

**Acceptance:** PostgreSQL test cho proof consume/replay, expectedVersion conflict, uniqueness, transaction/outbox; tests chứng minh không thể xem hồ sơ của patient/doctor/session khác; outbox retry không nhân đôi; Flutter chỉ thấy FINAL của chính mình; read-all không đánh dấu notification mới hơn cutoff và badge khớp unread-count.

## 5. Các luồng E2E phải chứng minh

Mọi luồng dùng test accounts và bệnh nhân/ca tổng hợp; lưu request ID và kết quả không PHI. Mỗi báo cáo ghi frontend SHA, backend SHA, Gateway SHA, contract SHA, migration revision, app build, lệnh và môi trường.

| ID | Actor/luồng | Kết quả bắt buộc |
|---|---|---|
| E2E-AUTH-PATIENT | Flutter register/login → app restart → refresh → activity → timeout/revoke/logout | Phiên an toàn, đúng idle policy, lỗi mạng không xóa phiên hợp lệ, logout/revoke mất quyền |
| E2E-PATIENT-BOOK | Flutter tìm specialty/doctor/slot → confirm booking → response mất → retry | Một lịch duy nhất; slot từ API; request qua Gateway; lịch xuất hiện trong list/detail |
| E2E-STAFF-APPT | Web login PENDING_MFA → TOTP → confirm/check-in/no-show | nghiệp vụ trước MFA bị chặn; transition hợp lệ và audit/request IDs; invalid role bị từ chối |
| E2E-PATIENT-CHANGE | Flutter reschedule/cancel → retry idempotent → refresh list | slot và trạng thái đồng nhất; retry không tạo side effect thứ hai |
| E2E-DOCTOR-CLINICAL | Web doctor → ca CHECKED_IN → TOTP grant → xem history → draft → context/TOTP → FINAL | sai bệnh nhân/session/ca/replay/version bị từ chối; FINAL/outbox và completion evidence đúng |
| E2E-PATIENT-RECORD | Flutter cùng patient đăng nhập → lấy FINAL và prescription | chỉ record FINAL thuộc patient; không lộ draft hoặc record bệnh nhân khác |
| E2E-PATIENT-NOTIFY | event appointment/record → Notification → Flutter/Web paging/count/read-all cutoff | dedup event; badge toàn tập; read-all không nuốt item đến sau cutoff |
| E2E-OUTAGE | dependency Gateway/service timeout/503 giữa từng luồng | UI giữ input, phân biệt stale/error/empty, retry an toàn, không success giả hoặc duplicate write |

E2E trên không nhất thiết chạy mọi role trong cùng một test case, nhưng E2E-DOCTOR-CLINICAL phải nối provider/consumer qua Gateway và DB thực; E2E-PATIENT-BOOK, E2E-PATIENT-RECORD và E2E-PATIENT-NOTIFY phải chạy Flutter thật với Gateway. Không thay bằng Supertest/fetch mock hoặc synthetic harness.

### Cổng chất lượng trước khi ghi PASS

1. `flutter analyze`, Flutter unit/widget tests; Android build/install hoặc emulator test cho Patient App.
2. Web typecheck/lint và toàn bộ test hiện có; browser smoke trên desktop và viewport mobile.
3. Backend workspace build/lint/unit/contract; OpenAPI validate cho Gateway và 5 service.
4. PostgreSQL disposable: migration từ DB rỗng và upgrade DB đã có; concurrent/idempotency/transaction/outbox/proof tests theo owner.
5. Live Gateway: auth thật bằng tài khoản tổng hợp và API response thực; không gọi service port trực tiếp từ client.
6. E2E test cho PATIENT bắt buộc chạy trên Flutter app, không được ghi hoàn tất patient UI chỉ từ API/test fixture.
7. Accessibility: keyboard/focus trên Web; semantics/labels/tap target ≥48px trên Flutter; các loading/empty/error/partial/offline state; giữ thiết kế/tokens/component contract hiện tại.
8. Báo cáo ghi pass/fail/skip riêng. Chỉ đặt nhãn `E2E PASS` cho test đã chạy qua đủ lớp; nếu test live thiếu thì tổng trạng thái là `NOT ACCEPTED`, không dùng “100%”.

## 6. Quy tắc bảo toàn UI hiện tại

- Trước sửa UI, đọc design contract, page spec và component/tokens đang dùng; không tạo visual direction mới.
- Ưu tiên nối hành vi/state vào page và component hiện có. Giữ navigation, header, shell, spacing, Inter/Roboto và palette/tokens đã duyệt.
- Không xoá chức năng đang tồn tại để làm test dễ hơn. Không thay đồng loạt layout hay đưa dashboard template/card mới.
- Mỗi UI change gắn với một nghiệp vụ/API gap cụ thể và kèm acceptance state: loading, empty, error, disabled, success, retry/offline.
- Với component dùng chung, Member 1 review; với domain UI, owner domain review. Thay đổi chạm nhiều miền phải được owner liên quan duyệt trước tích hợp.
- Chụp before/after hoặc chạy screenshot regression cho các màn đang ổn định; nếu thay đổi làm lệch approved contract thì sửa lại trước khi merge vào integration branch.
- Idempotency key, access token, TOTP, grant ID, bệnh án và prescription không hiển thị trong UI/log. Không đưa PHI vào route/query/analytics.

## 7. Bảng nhịp triển khai và điểm bàn giao

| Nhịp | Agents | Điều kiện bắt đầu | Đầu ra/exit gate |
|---|---|---|---|
| 0. Baseline + contract freeze | 4 agent đọc; TV1 chốt | Kế hoạch được ghi nhận và registry/branch state được xác nhận | Baseline SHA/dirty diff; danh sách endpoint/payload; task/owner/branch; mọi contract conflict được giao owner |
| 1. Provider/API song song | TV2, TV3, TV4; TV1 review shared | Contract payload/error/idempotency được owners chốt | API/OpenAPI/migration/unit/DB tests của từng domain; local commits, không push |
| 2. Consumer UI song song | TV2 auth/profile, TV3 booking, TV4 record/notify; TV1 shell/client | Mock-free DTO types ổn định hoặc adapter có test | Flutter patient workflows và Web domain workflows giữ visual contract; state/accessibility tests |
| 3. Domain acceptance | Từng owner + reviewer | API và UI domain cùng revision/branch dependency | PostgreSQL test và client integration test pass; defects được sửa bởi owner domain |
| 4. Cross-system integration | 4 agents, TV1 điều phối | Các task phụ thuộc đã review/cherry-pick vào integrated worktrees | six-service health, contract smoke, Gateway paths, no direct client/service calls; tất cả SHA ghi lại |
| 5. E2E/visual acceptance | 4 agents theo role/flow | Có test data, disposable DB, running gateway/services và build app | E2E-AUTH/PATIENT/STAFF/DOCTOR/PATIENT-NOTIFY theo bảng; visual regression/accessibility; evidence log |
| 6. Handoff | TV1 + owners | Không còn P1 blocker và báo cáo live test đầy đủ | Báo cáo trạng thái thực; chỉ commit local; không push/merge main |

Thời gian mỗi nhịp do nhóm ấn định theo thời hạn hiện tại; kế hoạch không giả định số ngày hoặc coi agent song song là giảm dependency. Nếu chỉ còn một vài ngày, ưu tiên luồng giá trị cốt lõi: Patient auth → booking/cancel → staff check-in → doctor record/TOTP/FINAL → patient record/notification; các gap P2 và tính năng optional không được trộn vào đường critical.

## 8. Definition of Done cho từng task

Task chỉ sẵn sàng tích hợp khi có đủ:

- Member number + task ID + owner + branch + base SHA + owned paths + prerequisite PR/commit.
- API contract/OpenAPI, request/response/error/pagination/idempotency, env example nếu cần; không ghi secret.
- Unit/consumer tests và PostgreSQL test phù hợp; ghi rõ test thực sự chạy hay skip.
- UI dùng component/tokens hiện tại, có state đầy đủ và không làm hỏng màn liên quan.
- Review của provider/consumer owners cho thay đổi cross-domain/shared files.
- Local commit có nội dung một task; `git status`/`git diff --check` sạch trong worktree giao task.
- Handoff nêu lệnh, exit code, artifacts/log an toàn, known limitations và trạng thái chưa xác minh.

## 9. Quy tắc báo cáo tổng

Trạng thái hệ thống chỉ được gọi `E2E ACCEPTED` khi:

1. Các luồng bắt buộc cho Flutter PATIENT và Next.js management Web đều đã chạy live qua Gateway trên bộ SHA được ghi.
2. API provider, consumer, role/resource/session guard và database/outbox được kiểm tra trong cùng revision tương thích.
3. PostgreSQL migrations và race/replay tests pass; không còn test bắt buộc bị skip.
4. Web/Flutter regression và accessibility đạt contract hiện hành.
5. Có evidence từng luồng, không có P1 blocker, và owners xác nhận acceptance.

Nếu một phần chưa chạy, ghi rõ `IMPLEMENTED / UNIT PASS / DB PASS / LIVE E2E NOT RUN` tương ứng. Không ghi “100%”, “hoàn tất toàn bộ” hay `ACCEPTED` dựa riêng trên code, mock, hoặc tài liệu handoff cũ.
