# API Contract v1

Tài liệu này là hợp đồng API chuẩn cho các nhánh triển khai tiếp theo của Clinic Appointment System. Frontend và service phải tuân thủ hợp đồng này; nếu cần thay đổi, cập nhật tài liệu trước hoặc cùng pull request có thay đổi API.

Mọi thay đổi giao diện Flutter hoặc Next.js đồng thời phải tuân thủ
[`docs/ui-design-contract.md`](ui-design-contract.md). Giao diện không được tự diễn giải lại role,
quyền truy cập, trạng thái nghiệp vụ, endpoint hoặc cấu trúc lỗi được định nghĩa trong tài liệu này.

## 1. Phạm Vi Và Nguyên Tắc

- API public chỉ truy cập qua API Gateway, prefix `/api/v1`.
- Frontend không gọi trực tiếp service nghiệp vụ hoặc truy vấn bảng Supabase.
- API nội bộ dùng prefix `/internal/v1`, chỉ được gọi trong mạng backend và không được expose qua Gateway.
- Mỗi service là chủ sở hữu duy nhất của database và schema riêng.
- ID là chuỗi opaque đối với client. Không phụ thuộc định dạng ID nội bộ.
- Request/response dùng JSON UTF-8. Ngày giờ truyền giữa service theo ISO 8601 UTC, ví dụ `2026-09-20T03:30:00.000Z`.
- API v1 không hard-delete hồ sơ bệnh án.

Base URL local: `http://localhost:8080`.

### Chính sách định tuyến và quyền sở hữu API

Luồng public bắt buộc là `Frontend -> API Gateway -> service sở hữu -> database của service`;
response đi ngược lại qua Gateway. Frontend chỉ cấu hình Gateway URL, không giữ service URL,
Supabase URL/key hoặc database URL. Giao tiếp nội bộ giữa các service dùng `/internal/v1`,
địa chỉ từ biến môi trường và mạng backend không public; các lời gọi này không đi vòng qua Gateway.

Gateway định tuyến theo **nhóm prefix**, không đăng ký lại từng endpoint nghiệp vụ:

| Prefix public | Chủ sở hữu | Biến đích tại Gateway |
|---|---|---|
| `/api/v1/auth` | User Service sở hữu toàn bộ login/register/refresh/logout/profile | `USER_SERVICE_URL` |
| `/api/v1/users`, `/api/v1/patients` | User Service | `USER_SERVICE_URL` |
| `/api/v1/doctors`, `/api/v1/specialties`, `/api/v1/schedules` | Doctor Service | `DOCTOR_SERVICE_URL` |
| `/api/v1/appointments` | Appointment Service | `APPOINTMENT_SERVICE_URL` |
| `/api/v1/medical-records` | Medical Record Service | `MEDICAL_RECORD_SERVICE_URL` |
| `/api/v1/notifications` | Notification Service | `NOTIFICATION_SERVICE_URL` |

Express mount path có biên segment nên `/api/v1/doctors` và mọi đường dẫn con được chuyển tới
Doctor Service, nhưng `/api/v1/doctors-other` không match. Gateway tái tạo nguyên đường dẫn public;
service nhận đúng path, query và method mà frontend gửi. Không có quy ước strip prefix. Request body,
`Authorization`, `Idempotency-Key`, content headers và response phù hợp được proxy chuyển tiếp.
Gateway luôn xóa `X-User-Id`, `X-Role`, `X-Supabase-Auth-User-Id` và `X-Internal-Token`
do client gửi, sau đó chỉ thêm `X-User-Id` và `X-Role` từ danh tính đã xác minh.
Supabase Auth user ID và credential nội bộ không được chuyển sang service nghiệp vụ.

Mặc định mọi nhóm nghiệp vụ yêu cầu đăng nhập. Ngoại lệ public gồm `GET /health`, tài liệu
Gateway và các lệnh POST dưới `/api/v1/auth` cho `login`, `register`, `refresh`, `password/forgot`,
`password/recovery/exchange` và `password/reset`. Logout cần access token và refresh token.
Gateway yêu cầu User Service xác minh token, đồng thời áp dụng CORS, rate limit, request ID và
kiểm tra trạng thái upstream. Service kiểm tra role,
quyền sở hữu tài nguyên, validation, state transition và chỉ truy cập database mình sở hữu.

Để tránh gọi User Service lặp lại cho cùng access token, Gateway có thể giữ identity đã xác minh
trong cache RAM có giới hạn. Chỉ identity `ACTIVE` được cache; TTL mặc định 5 phút, không vượt
thời điểm `exp` trong JWT, và cache bị xóa sau logout thành công. Cache miss hoặc hết hạn vẫn phải
được User Service xác minh; khi User Service không sẵn sàng, Gateway fail closed. Role/trạng thái
tài khoản đổi ngoài luồng Gateway có thể mất tối đa TTL để có hiệu lực trên Gateway. Cache không
chứa access token thô, không thay thế User Service và không cấp cho Gateway quyền truy cập database.

Thành viên được tự thêm endpoint dưới prefix service đã sở hữu mà **không sửa Gateway**. Trong cùng
pull request, thành viên phải thêm route/validation/authorization trong service, cập nhật OpenAPI của
service, cập nhật endpoint tương ứng trong tài liệu này và thêm test. Chỉ sửa Gateway khi thêm/đổi
prefix public, đổi service đích, thêm ngoại lệ public, hoặc thay đổi chính sách chung như auth, CORS,
rate limit, timeout, logging và error normalization. Mọi thay đổi đó cần reviewer phụ trách Gateway;
endpoint mới nằm trong prefix cũ không cần reviewer Gateway sửa code thay.

Ví dụ frontend:

```http
GET http://localhost:8080/api/v1/doctors?page=1&limit=20
Authorization: Bearer <access_token>
```

```http
POST http://localhost:8080/api/v1/appointments
Authorization: Bearer <access_token>
Content-Type: application/json
Idempotency-Key: 4f093634-63d2-4c37-86ab-8bb592f077eb
```

Gateway trả `404 ROUTE_NOT_FOUND` khi prefix hoặc endpoint service không tồn tại,
`502 UPSTREAM_SERVICE_UNAVAILABLE` khi không kết nối được service, và
`504 UPSTREAM_SERVICE_TIMEOUT` khi service quá thời gian. Gateway không tự retry request ghi.

## 2. Quy Ước Request

### Headers

Request có body JSON:

```http
Content-Type: application/json
Accept: application/json
Authorization: Bearer <access_token>
```

`Authorization` bắt buộc với mọi route nghiệp vụ; các ngoại lệ auth public được liệt kê trong chính sách định tuyến ở trên. Gateway tạo hoặc chuyển tiếp `X-Request-Id`; service ghi ID này vào log và response. Client không được dùng các header nội bộ `X-User-Id`, `X-Role` để tự xác định danh tính.

Quy tắc định dạng log chung cho Gateway và năm service được quy định tại
[`docs/logging-contract.md`](logging-contract.md). Mỗi request được ghi một dòng khi
hoàn tất; log không chứa query string, body, thông tin định danh bệnh nhân hoặc credential.

Tạo lịch hẹn phải có:

```http
Idempotency-Key: <client-generated-unique-key>
```

Key nên là UUID hoặc chuỗi ngẫu nhiên tối thiểu 16 ký tự, được giữ nguyên khi retry cùng một yêu cầu.

### Phân trang và lọc

API danh sách nhận:

| Query | Mặc định | Quy tắc |
|---|---:|---|
| `page` | `1` | Số nguyên, tối thiểu 1 |
| `limit` | `20` | Số nguyên từ 1 đến 100 |

List endpoint có thể nhận filter được định nghĩa ở từng endpoint. Thứ tự mặc định là mới nhất trước với tài nguyên có thời gian tạo; lịch hẹn sắp theo `scheduledStartAt` tăng dần. Filter theo patient/doctor phải luôn được giới hạn bởi quyền của actor.

## 3. Response Chung

### Thành công

```json
{
  "success": true,
  "data": {
    "id": "opaque-id"
  }
}
```

Danh sách luôn đặt trong `data.items` và có metadata phân trang:

```json
{
  "success": true,
  "data": {
    "items": [],
    "page": 1,
    "limit": 20,
    "total": 0
  }
}
```

### Lỗi

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      { "field": "scheduledStartAt", "code": "invalid_datetime", "message": "Expected ISO 8601 datetime" }
    ]
  },
  "requestId": "request-id"
}
```

`details` luôn là mảng; không trả stack trace, token, secret hoặc thông tin kết nối nội bộ.

### HTTP status

| Status | Ý nghĩa |
|---:|---|
| `200` | Đọc/cập nhật thành công hoặc retry idempotent đã được xử lý |
| `201` | Tạo tài nguyên thành công |
| `204` | Thành công không có body, chỉ dùng khi endpoint được định nghĩa rõ |
| `400` | JSON hoặc query không hợp lệ |
| `401` | Thiếu hoặc access token không hợp lệ/hết hạn |
| `403` | Actor không đủ quyền |
| `404` | Không tìm thấy tài nguyên hoặc không thuộc phạm vi actor được xem |
| `409` | Xung đột trạng thái, slot hoặc idempotency key |
| `422` | Request hợp lệ về cấu trúc nhưng không hợp lệ theo nghiệp vụ |
| `429` | Vượt rate limit |
| `502` | Service upstream không khả dụng |
| `503` | Service đang không sẵn sàng |
| `504` | Service upstream quá thời gian phản hồi |

## 4. Xác Thực Và Phân Quyền

- Supabase Auth chịu trách nhiệm lưu thông tin đăng nhập và phát hành token, nhưng chỉ User Service giao tiếp với Supabase Auth. Hai frontend gọi `/api/v1/auth/register`, `/login`, `/refresh` và `/logout` qua Gateway; Gateway proxy request nguyên vẹn tới User Service.
- Với API nghiệp vụ, frontend gửi Supabase access token tới Gateway.
- Gateway gọi `User Service /internal/v1/auth/verify` với bearer token của người dùng và `X-Internal-Token` lấy từ biến backend-only `USER_GATEWAY_INTERNAL_API_TOKEN` (cùng giá trị tại Gateway và User Service, tối thiểu 32 byte). User Service xác minh token với Supabase Auth và trả profile/role có thẩm quyền. Không lấy role có thể tự sửa từ user metadata làm nguồn phân quyền. Gateway không chuyển `X-Internal-Token` của client tới bất kỳ public service route nào. Thiếu/sai credential Gateway -> User là lỗi phụ thuộc `503 AUTH_SERVICE_UNAVAILABLE`, không phải lỗi token của người dùng; bearer token người dùng không hợp lệ trả `401 AUTH_TOKEN_INVALID`.
- Gateway truyền danh tính đã xác minh tới service nội bộ qua header do Gateway tự ghi đè: `X-User-Id`, `X-Role`, `X-Request-Id`.
- Các service vẫn kiểm tra quyền nghiệp vụ nhạy cảm, đặc biệt quyền sở hữu patient, doctor phụ trách và trạng thái appointment.
- Trong development chỉ được phép có auth giả lập bằng header khi bật chế độ dev rõ ràng. Tuyệt đối không bật fallback này trong production.

Role: `PATIENT`, `DOCTOR`, `STAFF`, `ADMIN`.

| Use case | PATIENT | DOCTOR | STAFF | ADMIN |
|---|---:|---:|---:|---:|
| Xem chuyên khoa/bác sĩ/slot | Có | Có | Có | Có |
| Xem lịch làm việc định kỳ và thời gian nghỉ | Không | Lịch của mình | Có | Có |
| Xem/sửa hồ sơ cá nhân | Hồ sơ mình | Hồ sơ mình | Hồ sơ mình | Tài khoản theo quyền quản trị |
| Tạo lịch cho bệnh nhân | Cho mình | Không | Có | Có |
| Xem lịch hẹn | Lịch của mình | Lịch được phân công | Theo phạm vi phòng khám | Tất cả |
| Xác nhận/hủy/check-in/no-show | Hủy lịch của mình theo trạng thái | Không | Có | Có |
| Hoàn thành buổi khám | Không | Appointment được phân công | Không | Không mặc định |
| Đọc hồ sơ khám | Hồ sơ của mình | Hồ sơ bệnh nhân thuộc buổi khám được phân công | Không đọc nội dung lâm sàng | Theo quyền kiểm toán được cấp |
| Tạo/sửa chẩn đoán và đơn thuốc | Không | Appointment được phân công | Không | Không mặc định |
| Quản lý user/role | Không | Không | Không | Có |
| Quản lý bác sĩ/chuyên khoa/lịch | Không | Lịch của mình | Theo quyền được cấp | Có |
| Theo dõi health tổng hợp | Không | Không | Không | Có |

Không được xem `403` là biện pháp duy nhất cho dữ liệu riêng tư: truy vấn service phải lọc theo danh tính và phạm vi được phép.

## 5. API Public Qua Gateway

Trong bảng dưới, “đã scaffold” chỉ nói route hiện có trong mã tại thời điểm viết tài liệu; không có nghĩa đã đáp ứng đầy đủ auth, lọc quyền, phân trang hoặc persistence.

### Gateway Và Auth/Profile

| Method | Path | Quyền | Mục đích | Trạng thái scaffold |
|---|---|---|---|---|
| `GET` | `/health` | Public | Health của Gateway; không lộ URL nội bộ | Có |
| `GET` | `/api/v1/system/health` | `ADMIN` | Health tổng hợp, chỉ trả trạng thái từng service | Có, cần tránh trả URL nội bộ |
| `POST` | `/api/v1/auth/register` | Public | Gateway proxy; User Service đăng ký PATIENT qua Supabase Auth | Có |
| `POST` | `/api/v1/auth/login` | Public | Gateway proxy; User Service xác thực và trả session | Có |
| `POST` | `/api/v1/auth/refresh` | Public, cần refresh token | Gateway proxy; User Service làm mới session | Có |
| `POST` | `/api/v1/auth/password/forgot` | Public | Web xác minh TOTP trước khi gửi thư, Flutter chỉ gửi email cho PATIENT | Có |
| `POST` | `/api/v1/auth/password/recovery/exchange` | Public, chế độ link | Đổi token trong liên kết lấy context một lần | Có |
| `POST` | `/api/v1/auth/password/reset` | Public, cần thông tin khôi phục | [Đặt lại mật khẩu theo vai trò](password-recovery.md) và thu hồi phiên | Có |
| `POST` | `/api/v1/auth/logout` | Đã đăng nhập | Gateway proxy; User Service thu hồi session | Có |
| `GET` | `/api/v1/auth/me` | Bất kỳ role đã đăng nhập | Profile nghiệp vụ tương ứng với Supabase Auth user | Có |
| `GET` | `/api/v1/users/me` | Bất kỳ role đã đăng nhập | Lấy profile của actor hiện tại | Có |
| `PATCH` | `/api/v1/users/me` | Bất kỳ role đã đăng nhập | Cập nhật tên/điện thoại của actor | Có |

Supabase Auth vẫn là hệ thống lưu credential và phát hành token. SDK chỉ chạy trong User Service;
Gateway không xử lý credential, còn frontend không nhận cấu hình Supabase.

### User Và Patient

| Method | Path | Quyền | Query/body |
|---|---|---|---|
| `GET` | `/api/v1/users` | `ADMIN` | `page`, `limit`, `role`, `status`, `q` |
| `GET` | `/api/v1/users/{userId}` | `ADMIN` | Không có |
| `PATCH` | `/api/v1/users/{userId}/status` | `ADMIN` | `{ "status": "ACTIVE" \| "INACTIVE" \| "LOCKED" }` |
| `PATCH` | `/api/v1/users/{userId}/role` | `ADMIN` | `role`, `verificationProofId` và `assignment` bắt buộc khi cấp STAFF |
| `GET` | `/api/v1/patients` | `STAFF`, `ADMIN`; `DOCTOR` trong phạm vi lịch khám | `page`, `limit`, `q`; `DOCTOR` bắt buộc gửi `appointmentId` |
| `GET` | `/api/v1/patients/{patientId}` | Bệnh nhân chính mình; `DOCTOR` theo lịch khám; `STAFF`/`ADMIN` | `DOCTOR` bắt buộc gửi `appointmentId` |
| `PATCH` | `/api/v1/patients/{patientId}` | Bệnh nhân chính mình hoặc `ADMIN` | Patient profile fields |

`UserProfile` response gồm `id`, `supabaseAuthUserId` không trả cho frontend, `email`, `fullName`, `phone`, `role`, `status`, `createdAt`, `updatedAt`. `PatientProfile` gồm `id`, `userId`, `dateOfBirth`, `gender`, `address`, `emergencyContact`, `insuranceNumber`, timestamps. Chỉ trả field patient profile cần thiết cho actor; không đưa `insuranceNumber` vào màn hình/response không cần thiết.

Khi actor là `DOCTOR`, User Service đối chiếu `appointmentId` với Doctor Service và Appointment Service qua API nội bộ. Patient của appointment phải đúng với tài nguyên được yêu cầu, doctor phải đang hoạt động và được phân công cho appointment; appointment `CANCELLED` hoặc `NO_SHOW` không cấp quyền truy cập.

#### TOTP đăng nhập của tài khoản mẫu Supabase

User Service quản lý cài đặt trong bộ nhớ của một tiến trình. Gateway xác thực phiên trước khi chuyển yêu cầu tới User Service. Mỗi yêu cầu được kiểm tra lại với người dùng, phiên và trạng thái MFA của ADMIN. Cài đặt yêu cầu đủ [8 tài khoản mẫu trên web](docker-setup.md#totp-đăng-nhập-khi-kiểm-thử). Bản `hh-supabase` luôn khởi động với yêu cầu nhập mã.

Riêng bản Docker Demo `hh-show` dùng Auth và PostgreSQL cục bộ có thể khởi động với `autoVerifyLoginTotp=true`. Khi đó GET trả `requireTotp=false` và `expiresAt=null` cho đến khi ADMIN bật lại yêu cầu nhập mã. Lần khởi động tiếp theo đọc lại cấu hình demo. Thao tác tạm tắt qua PATCH vẫn giới hạn trong 2 giờ.

| Phương thức và đường dẫn | Dữ liệu | Kết quả |
| --- | --- | --- |
| `GET /api/v1/users/settings/sample-login` | Bearer ADMIN | `data` gồm `available`, `requireTotp` và `expiresAt` (ISO 8601 UTC hoặc `null`). Khi `available=false`, web ẩn nút. |
| `PATCH /api/v1/users/settings/sample-login` | `{"requireTotp":false,"verificationProofId":"<uuid>"}` | Tạm ngừng nhập mã trong 2 giờ, không gia hạn nếu đã tạm ngừng. |
| `PATCH /api/v1/users/settings/sample-login` | `{"requireTotp":true}` | Yêu cầu nhập mã ngay từ lần đăng nhập tiếp theo. Giữ nguyên các phiên hiện có. |

Để tạm ngừng, tạo challenge `AUTHORIZE_SENSITIVE_OPERATION` với `context={"operation":"PAUSE_SAMPLE_LOGIN_TOTP"}`. Gửi mã mới đến `POST /api/v1/auth/mfa/verify`, dùng `data.authorization.proofId` một lần trong cùng phiên. PATCH trả về cùng cấu trúc dữ liệu với GET. Body sai trả 400, thiếu xác thực trả 401, sai quyền, sai proof hoặc tính năng không khả dụng khi PATCH trả 403.

Sau khi kiểm tra mật khẩu, User Service chỉ tự gửi mã cho challenge `STAFF_ADMIN_LOGIN` của đúng tài khoản mẫu và vai trò đã đăng ký. Phiên cần vượt qua kiểm tra TOTP thật để chuyển sang `ACTIVE`. Chế độ này không ảnh hưởng đến khôi phục mật khẩu, mở khóa phiên, phân quyền và các yêu cầu xác minh khác.

### Doctor, Specialty Và Schedule

| Method | Path | Quyền | Query/body |
|---|---|---|---|
| `GET` | `/api/v1/specialties` | Bất kỳ role đã đăng nhập | `page`, `limit`, `q`; `isActive` chỉ có hiệu lực với `ADMIN`, role khác chỉ thấy bản ghi active |
| `POST` | `/api/v1/specialties` | `ADMIN` | `{ "name": string, "description"?: string }` |
| `PATCH` | `/api/v1/specialties/{specialtyId}` | `ADMIN` | `{ "name"?: string, "description"?: string, "isActive"?: boolean }` |
| `GET` | `/api/v1/doctors` | Bất kỳ role đã đăng nhập | `page`, `limit`, `specialtyId`, `q`; `isActive` chỉ có hiệu lực với `ADMIN`, role khác chỉ thấy bác sĩ active |
| `GET` | `/api/v1/doctors/me` | `DOCTOR` | Trả hồ sơ bác sĩ đang hoạt động của tài khoản đã xác minh; `404 DOCTOR_NOT_FOUND` nếu chưa có hồ sơ đang hoạt động |
| `POST` | `/api/v1/doctors` | `ADMIN` | `{ "userId": string, "specialtyId": string, "displayName": string, "bio"?: string }` |
| `GET` | `/api/v1/doctors/{doctorId}` | Bất kỳ role đã đăng nhập | Không có |
| `PATCH` | `/api/v1/doctors/{doctorId}` | `ADMIN` | Doctor fields có thể cập nhật |
| `GET` | `/api/v1/doctors/{doctorId}/schedules` | Bác sĩ sở hữu lịch, `STAFF`, `ADMIN` | `page`, `limit`; trả `{ items, page, limit, total }`; `PATIENT` và `DOCTOR` xem lịch người khác nhận `403 ACCESS_DENIED` |
| `POST` | `/api/v1/doctors/{doctorId}/schedules` | Bác sĩ chính mình, `STAFF`, `ADMIN` | `{ "weekday": 0..6, "startTime": "HH:mm", "endTime": "HH:mm", "slotDurationMinutes": integer }` |
| `PATCH` | `/api/v1/schedules/{scheduleId}` | Bác sĩ sở hữu lịch, `STAFF`, `ADMIN` | Các trường lịch có thể cập nhật |
| `GET` | `/api/v1/doctors/{doctorId}/available-slots?date=YYYY-MM-DD` | Bất kỳ role đã đăng nhập | `date` bắt buộc; trả `[{ "startAt": ISODateTime, "endAt": ISODateTime }]` |
| `GET` | `/api/v1/doctors/{doctorId}/time-offs` | Bác sĩ sở hữu lịch, `STAFF`, `ADMIN` | `page`, `limit`; `PATIENT` và bác sĩ ngoài phạm vi sở hữu nhận `403 ACCESS_DENIED` |
| `POST` | `/api/v1/doctors/{doctorId}/time-offs` | Bác sĩ chính mình, `STAFF`, `ADMIN` | `{ "startAt": ISODateTime, "endAt": ISODateTime, "reason"?: string }` |
| `PATCH` | `/api/v1/doctors/{doctorId}/time-offs/{timeOffId}` | Bác sĩ sở hữu, `STAFF`, `ADMIN` | Các trường thời gian nghỉ có thể cập nhật; `timeOffId` phải thuộc `doctorId`, nếu không trả `404 TIME_OFF_NOT_FOUND` |

Trang **Lịch làm việc của tôi** trên web lấy `doctorId` từ `GET /api/v1/doctors/me` và tải lịch định kỳ cùng thời gian nghỉ của chính bác sĩ đó. Màn này bỏ danh sách đồng nghiệp và bộ chọn bác sĩ. Luồng đặt khám tiếp tục dùng `available-slots` để chọn khung giờ.

`weekday`: Chủ Nhật `0`, Thứ Hai `1`, ..., Thứ Bảy `6`. `startTime`/`endTime` là giờ địa phương của phòng khám theo `Asia/Ho_Chi_Minh` (UTC+7); response slot luôn là UTC. `date` trong truy vấn slot là ngày ở Việt Nam. Khoảng thời gian dùng quy ước `[startAt, endAt)`. Doctor phải tồn tại và `isActive=true`; slot phải nằm trọn trong schedule và ngoài time-off. Schedule không qua nửa đêm và các schedule đang hoạt động của cùng bác sĩ không chồng nhau.

Doctor Service sinh slot từ lịch làm việc, trừ thời gian nghỉ, sau đó trừ các khoảng đã đặt còn hiệu lực do Appointment Service cung cấp qua API nội bộ. API nội bộ này đã có nhưng hiện đọc repository in-memory của Appointment Service. Nếu `APPOINTMENT_SERVICE_URL` chưa cấu hình, endpoint chỉ trả slot theo schedule/time-off và không thể bảo đảm slot chưa được đặt; các thao tác sửa lịch phụ thuộc occupancy sẽ trả `503`. Danh sách slot chỉ phản ánh thời điểm đọc, không giữ chỗ. API tạo/đổi lịch của Appointment Service kiểm tra lại slot; ràng buộc database chống double booking vẫn thuộc phạm vi Booking và chưa được triển khai.

Khi thay đổi lịch làm việc, thời gian nghỉ hoặc ngừng hoạt động bác sĩ, Doctor Service phải kiểm tra các lịch hẹn tương lai còn hiệu lực. Thay đổi làm lịch hẹn mất hiệu lực trả `409 SCHEDULE_CONFLICT_WITH_APPOINTMENTS` kèm số lịch bị ảnh hưởng, không tự động hủy/đổi lịch. Nếu không thể kiểm tra Appointment Service, thao tác này từ chối an toàn (`502` hoặc `503`). Các thao tác này cần quy trình phối hợp để xử lý đặt lịch đồng thời với thay đổi lịch làm việc; chưa được coi là bảo đảm nguyên tử xuyên service.

### Appointment

| Method | Path | Quyền | Mục đích |
|---|---|---|---|
| `GET` | `/api/v1/appointments` | Tất cả role đã đăng nhập, dữ liệu được giới hạn theo actor | Danh sách; filters `page`, `limit`, `patientId`, `doctorId`, `status`, `from`, `to` |
| `POST` | `/api/v1/appointments` | `PATIENT`, `STAFF`, `ADMIN` | Tạo lịch; bắt buộc `Idempotency-Key` |
| `GET` | `/api/v1/appointments/{appointmentId}` | Owner patient, doctor được phân công, `STAFF`, `ADMIN` | Chi tiết lịch |
| `PATCH` | `/api/v1/appointments/{appointmentId}/reschedule` | Owner patient, `STAFF`, `ADMIN` | Đổi khung giờ khi trạng thái cho phép |
| `PATCH` | `/api/v1/appointments/{appointmentId}/cancel` | Owner patient, `STAFF`, `ADMIN` | Chuyển `PENDING`/`CONFIRMED` sang `CANCELLED` |
| `PATCH` | `/api/v1/appointments/{appointmentId}/confirm` | `STAFF`, `ADMIN` | `PENDING` sang `CONFIRMED` |
| `PATCH` | `/api/v1/appointments/{appointmentId}/check-in` | `STAFF`, `ADMIN` | `CONFIRMED` sang `CHECKED_IN` |
| `PATCH` | `/api/v1/appointments/{appointmentId}/complete` | Doctor được phân công | `CHECKED_IN` sang `COMPLETED` |
| `PATCH` | `/api/v1/appointments/{appointmentId}/no-show` | `STAFF`, `ADMIN` | `CONFIRMED` sang `NO_SHOW` |

Tạo lịch:

```json
{
  "patientId": "patient-id",
  "doctorId": "doctor-id",
  "specialtyId": "specialty-id",
  "scheduledStartAt": "2026-09-21T01:00:00.000Z",
  "scheduledEndAt": "2026-09-21T01:30:00.000Z",
  "reason": "Khám tổng quát"
}
```

`patientId` có thể bỏ qua khi PATIENT tự đặt; service suy ra patient từ actor đã xác thực. Nếu client gửi ID, service phải xác nhận actor có quyền đặt cho patient đó. `doctorId`, `scheduledStartAt`, `scheduledEndAt` là bắt buộc. Thời gian kết thúc phải sau thời gian bắt đầu.

Tạo lịch lần đầu trả `201`. Retry cùng `Idempotency-Key` và cùng payload trả lại appointment đã tạo với `200`. Dùng lại key cho payload khác trả `409 IDEMPOTENCY_KEY_REUSED`. Slot không còn trống trả `409 APPOINTMENT_SLOT_UNAVAILABLE`; ngoài lịch bác sĩ trả `422 APPOINTMENT_SLOT_INVALID`.

Đổi lịch body:

```json
{
  "scheduledStartAt": "2026-09-21T02:00:00.000Z",
  "scheduledEndAt": "2026-09-21T02:30:00.000Z",
  "reason": "Đổi giờ theo yêu cầu"
}
```

Body transition/cancel nhận `{ "reason"?: string }`. Body rỗng tương thích scaffold hiện tại nhưng client mới nên gửi JSON object.

State transition hợp lệ duy nhất:

```text
PENDING -> CONFIRMED | CANCELLED
CONFIRMED -> CHECKED_IN | CANCELLED | NO_SHOW
CHECKED_IN -> COMPLETED
COMPLETED, CANCELLED, NO_SHOW -> không chuyển tiếp
```

Chuyển trạng thái không hợp lệ trả `409 APPOINTMENT_INVALID_STATUS_TRANSITION`. Appointment response gồm `id`, `patientId`, `doctorId`, `specialtyId?`, `scheduledStartAt`, `scheduledEndAt`, `reason?`, `status`, `createdAt`, `updatedAt`.

#### Phân công tiếp đón

- ADMIN cấp hoặc cập nhật vai trò STAFF qua `PATCH /api/v1/users/{id}/role`. Gửi `assignment: { specialtyId, doctorIds }` trong cả ngữ cảnh MFA `UPDATE_USER_ROLE` và body PATCH. Danh sách bác sĩ có thể rỗng. Các vai trò khác không gửi `assignment`. Khi đổi sang vai trò khác, hệ thống gỡ phân công.
- User Service lưu `staff_assignments` và `staff_doctors` sau migration 006. Mỗi nhân viên thuộc một khoa. Mỗi bác sĩ có tối đa một nhân viên chính. Trả 400 nếu thiếu khoa, 422 nếu khoa hoặc bác sĩ không hoạt động hay không cùng khoa, 409 nếu đã có người phụ trách. Giao dịch bảo vệ cả thay đổi phân công, tiêu thụ proof và thu hồi phiên.
- User Service gọi Doctor Service qua `GET /internal/v1/doctors/reception` với đúng một tham số `specialtyId` hoặc `doctorId`, dùng `DOCTOR_USER_INTERNAL_API_TOKEN`. Khoa lấy từ hồ sơ bác sĩ hiện tại. Appointment Service gọi `GET /internal/v1/users/reception` với `USER_APPOINTMENT_INTERNAL_API_TOKEN`. Truy vấn `staffId` trả `doctorIds`, truy vấn `doctorId` trả `recipientIds`.
- Lọc theo bác sĩ trước phân trang và thống kê. Kiểm tra cùng phạm vi cho chi tiết, tạo, đổi, hủy, xác nhận, check-in và đánh dấu vắng. STAFF chưa có khoa nhận 403 `STAFF_UNASSIGNED`. Lỗi tra cứu trả 503. Nhân viên chính đang hoạt động có quyền xử lý riêng. Bác sĩ chưa có nhân viên chính đang hoạt động dùng hàng chờ chung của khoa. Khi khoa không có nhân viên đang hoạt động, ADMIN nhận thông báo.
- Với `appointment.created`, giữ sự kiện bệnh nhân và chuyển thêm một sự kiện cho mỗi người tiếp đón, có `payload.audience = "reception"` và `eventId = <eventId>:reception:<recipientUserId>`. Notification Service kiểm tra lịch còn PENDING, loại trùng theo eventId và gửi thông báo trong hệ thống. Các thao tác chấp nhận đồng thời được kiểm tra lại theo trạng thái lịch.

Appointment Service đối chiếu PATIENT qua User Service và DOCTOR qua Doctor Service; DOCTOR chỉ xem/hoàn tất lịch gắn với doctor profile đang active của mình. ADMIN xem toàn bộ lịch. STAFF chỉ vận hành lịch thuộc phạm vi phân công bên dưới. Cả hai không hoàn tất lịch thay bác sĩ. Reschedule chỉ áp dụng cho `PENDING`/`CONFIRMED` và phải chọn thời gian tương lai. Khi lookup profile bắt buộc bị lỗi, service trả `503 DEPENDENCY_UNAVAILABLE`; ID appointment sai định dạng trả `400 VALIDATION_ERROR`.

### Medical Record

| Method | Path | Quyền | Query/body |
|---|---|---|---|
| `GET` | `/api/v1/medical-records` | Patient chỉ bản thân; doctor theo lịch được phân công | `page`, `limit`, `patientId`, `doctorId`, `appointmentId` |
| `POST` | `/api/v1/medical-records` | Doctor được phân công cho appointment. Tạo `DRAFT` yêu cầu grant `CURRENT_ENCOUNTER` của phiên và ca đã `CHECKED_IN`. Tạo `FINAL` yêu cầu context chốt và phiên bác sĩ đã xác minh MFA. | Medical record body bên dưới |
| `GET` | `/api/v1/medical-records/{recordId}` | Patient sở hữu; doctor phụ trách | Không có |
| `PATCH` | `/api/v1/medical-records/{recordId}` | Doctor phụ trách. Sửa nháp, kể cả khi bỏ trường `status`, yêu cầu grant `CURRENT_ENCOUNTER`. Chốt `FINAL` yêu cầu context chốt và phiên bác sĩ đã xác minh MFA. | Chỉ các trường lâm sàng được phép sửa; ghi audit |

Client gửi grant trong header `X-Clinical-Grant` và giữ `Idempotency-Key` khi thử lại thao tác lưu nháp. Medical Record Service kiểm tra grant và ca trước khi trả kết quả lưu nháp, kể cả khi replay.

Bác sĩ nhập TOTP khi đăng nhập. Phiên bắt đầu ở `PENDING_MFA`, có hạn tuyệt đối 8 giờ, và hết hạn sau 15 phút không có tín hiệu hoạt động. Web ghi nhận thao tác bấm, gõ hoặc cuộn qua `POST /api/v1/auth/session/activity`, tối đa một lần mỗi phút. Truy vấn đọc nền và refresh token giữ nguyên hạn phiên.

`POST /api/v1/medical-records/access-grants` cấp quyền đọc theo phiên, bác sĩ, bệnh nhân và ca khám. Client có thể bỏ `verificationProofId`. Medical Record Service kiểm tra bearer token và phiên đã xác minh MFA qua User Service, rồi đặt hạn grant bằng hạn tuyệt đối của phiên. Gateway yêu cầu phiên còn hoạt động trên từng request. Khi chốt bệnh án, client gửi `contextId` với bearer token của phiên đã xác minh. Context ràng buộc hồ sơ, phiên bản và nội dung chốt. Trường `verificationProofId` vẫn được xác minh nếu client cũ gửi.

Lịch sử khám của một bệnh nhân dùng `GET /api/v1/medical-records?patientId={patientId}&page=1&limit=20`. Với PATIENT, service phải tự áp dụng patient ID từ profile actor; nếu query chỉ định ID khác, trả `403` hoặc `404` theo policy thống nhất, không trả dữ liệu người khác.

Tạo/cập nhật record:

```json
{
  "appointmentId": "appointment-id",
  "patientId": "patient-id",
  "doctorId": "doctor-id",
  "symptoms": "Đau đầu",
  "diagnosis": "...",
  "notes": "...",
  "treatmentPlan": "...",
  "prescription": [
    { "medicineName": "...", "dosage": "...", "frequency": "...", "duration": "..." }
  ],
  "status": "DRAFT"
}
```

Service phải xác minh appointment và doctor/patient ownership qua Appointment Service; không query schema của Appointment Service. Một appointment tối đa có một record active. Không có endpoint xóa vật lý. Patient chỉ đọc, không tạo/sửa clinical record.

Response gồm `id`, `appointmentId`, `patientId`, `doctorId`, `symptoms?`, `diagnosis?`, `notes?`, `treatmentPlan?`, `prescription`, `status` (`DRAFT`/`FINAL`), `createdBy`, `updatedBy?`, `createdAt`, `updatedAt`.

### Notification

| Method | Path | Quyền | Mục đích |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | Bất kỳ role đã đăng nhập; chỉ notification của actor | `page`, `limit`, `status` |
| `GET` | `/api/v1/notifications/{notificationId}` | Người nhận | Lấy notification |
| `PATCH` | `/api/v1/notifications/{notificationId}/read` | Người nhận | Đánh dấu đã đọc |

Notification response gồm `id`, `recipientUserId`, `type`, `title`, `message`, `payload?`, `status` (`UNREAD`/`READ`/`FAILED`), `readAt?`, `createdAt`.

Public client không được tạo notification trực tiếp. Tạo notification chỉ qua API nội bộ từ event producer.

## 6. API Nội Bộ Service-to-Service

Các route này không được mount vào Gateway public router. Trong MVP gọi HTTP trên private Docker network; không expose port nội bộ ra internet. Mỗi request mang `X-Request-Id` và credential riêng của caller trong `X-Internal-Token`; private network không thay thế xác thực. Gateway không proxy các route `/internal/v1/*`.

| Caller -> Owner | Method/path | Credential (`X-Internal-Token`) | Request/response |
|---|---|---|---|
| Gateway -> User | `GET /internal/v1/auth/verify` | `USER_GATEWAY_INTERNAL_API_TOKEN` | Bearer access token; `{ id, authUserId, role, status }` |
| Medical Record -> User | `GET /internal/v1/auth/clinical-session` | `USER_RECORD_INTERNAL_API_TOKEN` | Bearer access token; trả trạng thái phiên và dấu xác minh MFA để đối chiếu vai trò và session ID |
| Doctor -> User | `GET /internal/v1/users/{userId}/doctor-eligibility` | `USER_DOCTOR_INTERNAL_API_TOKEN` | `{ id, role, status }` |
| Appointment -> User | `GET /internal/v1/patients/{patientId}` and `/by-user/{userId}` | `USER_APPOINTMENT_INTERNAL_API_TOKEN` | `{ id, userId }` |
| Medical Record -> User | Same patient routes | `USER_RECORD_INTERNAL_API_TOKEN` | `{ id, userId }` |
| User -> Doctor | `GET /internal/v1/doctors/by-user/{userId}` | `DOCTOR_USER_INTERNAL_API_TOKEN` | `{ id, userId, isActive }` |
| User -> Appointment | `GET /internal/v1/appointments/{appointmentId}/patient-scope` | `APPOINTMENT_USER_INTERNAL_API_TOKEN` | `{ id, patientId, doctorId, status }` |
| Appointment -> Doctor | `POST /internal/v1/doctors/verify-slot` | `DOCTOR_INTERNAL_API_TOKEN` | Body `{ doctorId, startAt, endAt }`; response `{ success, data: { valid, reason? } }`; sai token trả `401 INTERNAL_AUTH_REQUIRED` |
| Doctor -> Appointment | `GET /internal/v1/appointments/occupied-slots?doctorId={id}&from={ISODateTime}&to={ISODateTime?}` | `DOCTOR_INTERNAL_API_TOKEN` | Khoảng truy vấn `[from,to)`; trả các khoảng giờ active đã lưu, không có dữ liệu bệnh nhân |
| Appointment/Medical Record -> Doctor | `GET /internal/v1/doctors/by-user/{userId}` | `DOCTOR_INTERNAL_API_TOKEN` | `{ id, userId, isActive }`; tách biệt credential User -> Doctor |
| Medical Record -> Appointment | `GET /internal/v1/appointments/{appointmentId}/verify-for-medical-record` | `APPOINTMENT_RECORD_INTERNAL_API_TOKEN` | `{ valid, appointment?: { id, patientId, doctorId, status } }`; thiếu/sai token trả `401 INTERNAL_AUTH_REQUIRED` |
| Medical Record -> Appointment | `POST /internal/v1/appointments/{appointmentId}/complete-from-record` | `APPOINTMENT_RECORD_INTERNAL_API_TOKEN` | Body `{ recordId }`; `200` lần đầu/replay cùng record, `409` trạng thái hoặc record khác, `422` record không hợp lệ/chưa FINAL |
| Appointment -> Medical Record | `GET /internal/v1/medical-records/by-appointment/{appointmentId}` | `APPOINTMENT_RECORD_INTERNAL_API_TOKEN` | Chỉ trả ID, appointment/patient/doctor, status và thông tin audit tối thiểu; thiếu/sai token trả `401 INTERNAL_AUTH_REQUIRED` |
| Appointment/Medical Record -> Notification | `POST /internal/v1/notifications` | `NOTIFICATION_INTERNAL_API_TOKEN` | `{ eventId, type, payload }`; `201` khi nhận lần đầu (kể cả event cũ được bỏ qua), `200` khi event đã xử lý; lỗi lookup Appointment trả `503` |
| Notification -> Appointment | `GET /internal/v1/appointments/{appointmentId}/reminder-context` | `APPOINTMENT_NOTIFICATION_INTERNAL_API_TOKEN` | `{ id, patientId, status, scheduledStartAt }`; chỉ gửi reminder khi appointment còn `CONFIRMED` và patient/thời gian khớp |

Mỗi biến token là secret backend-only ngẫu nhiên riêng, tối thiểu 32 byte; cùng một biến
được cấu hình ở các service tạo và xác minh credential tương ứng. Không dùng chung
`APPOINTMENT_USER_INTERNAL_API_TOKEN` với credential dành cho Medical Record. Compose lấy
các biến từ `.env` gốc; `.env.example` chỉ liệt kê tên và placeholder, không chứa secret thật.

User patient-scope gọi Doctor trước để xác minh hồ sơ bác sĩ đang hoạt động, sau đó gọi
Appointment để lấy phạm vi tối thiểu. User đối chiếu appointment thuộc bác sĩ đó và trạng thái
không phải `CANCELLED` hoặc `NO_SHOW`. Timeout, credential bị từ chối hoặc DTO sai trả
`503 PATIENT_SCOPE_UNAVAILABLE`; tài nguyên không tồn tại hoặc ngoài phạm vi trả
`403 PATIENT_SCOPE_DENIED`. Route `patient-scope` dành riêng cho User, không thay thế route
`verify-for-medical-record`. Doctor dùng `DOCTOR_USER_INTERNAL_API_TOKEN` cho lookup của User;
Appointment dùng `APPOINTMENT_USER_INTERNAL_API_TOKEN` cho route này. Hai token phải khác nhau
và tách biệt với credential User dùng để gọi Doctor/Appointment.

Endpoint xác minh khung giờ của Doctor Service yêu cầu `DOCTOR_INTERNAL_API_TOKEN`; Appointment gửi token này khi xác minh slot. Response occupancy chỉ gồm các khoảng lịch active đã lưu cho bác sĩ và thời gian được yêu cầu. User eligibility và patient-scope dùng credential riêng, không dùng lại credential callback của Medical Record.

Doctor Service yêu cầu `DOCTOR_INTERNAL_API_TOKEN` tối thiểu 32 byte khi khởi động. Appointment Service gửi token này khi xác minh slot và trả `503 DOCTOR_VERIFICATION_UNAVAILABLE` nếu credential thiếu hoặc Doctor Service không thể xác minh. Token chỉ nằm trong cấu hình backend, không gửi tới Gateway hay frontend. `GET /health` của Doctor Service trả `200` khi Doctor database sẵn sàng, hoặc `503 DATABASE_UNAVAILABLE` với envelope lỗi chung khi truy vấn database thất bại.

Notification xử lý `appointment.created`, `appointment.confirmed`, `appointment.rescheduled`, `appointment.cancelled`, `appointment.checked_in`, `medical-record.created`, `medical-record.updated`. `eventId` dùng để deduplicate cả notification và thay đổi reminder trong cùng transaction. Event appointment cũ không được khôi phục reminder đã hủy hoặc gửi thông báo trạng thái lỗi thời. Gửi HTTP đồng bộ không phải durable queue; caller cần outbox, timeout, retry có giới hạn và idempotency. Lỗi notification không được rollback appointment/medical record đã commit.

Payload Notification chỉ gồm ID logic và thời gian cần cho điều hướng/nhắc lịch:
`recipientUserId`, `patientId?`, `appointmentId?`, `recordId?`, `scheduledStartAt?`.
Không đưa chẩn đoán, triệu chứng, ghi chú hoặc đơn thuốc vào event. Medical Record
ghi outbox cùng transaction tạo/cập nhật hồ sơ; callback completion được xử lý trước khi
event thông báo kết quả được gửi. Worker dùng `eventId` cố định và retry hữu hạn.

## 7. Error Code Tối Thiểu

| Code | HTTP | Dùng khi |
|---|---:|---|
| `AUTH_TOKEN_MISSING` | 401 | Không gửi bearer token |
| `AUTH_TOKEN_INVALID` | 401 | Token sai/hết hạn |
| `AUTH_INVALID_CREDENTIALS` | 401 | Email hoặc mật khẩu không đúng |
| `AUTH_EMAIL_NOT_CONFIRMED` | 403 | Email chưa được xác nhận |
| `AUTH_EMAIL_PROVIDER_DISABLED` | 503 | Email provider đang bị tắt trong Supabase Auth |
| `AUTH_EMAIL_INVALID` | 400 | Supabase từ chối địa chỉ email đăng ký |
| `AUTH_RATE_LIMITED` | 429 | Supabase giới hạn tần suất gửi email hoặc request xác thực |
| `USER_PROFILE_NOT_FOUND` | 403 | Token hợp lệ nhưng chưa có profile nghiệp vụ |
| `ACCOUNT_INACTIVE` | 403 | Profile bị khóa hoặc không hoạt động |
| `ACCESS_DENIED` | 403 | Không đủ quyền |
| `AUTH_NOT_CONFIGURED` | 503 | User Service chưa có cấu hình Supabase Auth; hoặc Gateway không có verifier khi dev auth tắt |
| `AUTH_SERVICE_UNAVAILABLE` | 503 | Supabase Auth hoặc User Service không khả dụng khi xác thực |
| `VALIDATION_ERROR` | 400 | Field/query sai cấu trúc |
| `ROUTE_NOT_FOUND` | 404 | Không tồn tại route |
| `USER_NOT_FOUND` | 404 | Không tìm thấy profile |
| `DOCTOR_NOT_FOUND` | 404 | Không tìm thấy bác sĩ |
| `DOCTOR_ACCOUNT_INVALID` | 422 | Tài khoản liên kết không phải bác sĩ đang hoạt động |
| `SPECIALTY_INVALID` | 422 | Chuyên khoa không tồn tại hoặc ngừng hoạt động |
| `SCHEDULE_OVERLAP` | 409 | Lịch làm việc của cùng bác sĩ chồng nhau |
| `SCHEDULE_CONFLICT_WITH_APPOINTMENTS` | 409 | Thay đổi lịch/thời gian nghỉ làm mất hiệu lực appointment tương lai |
| `APPOINTMENT_AVAILABILITY_UNAVAILABLE` | 503 | Chưa cấu hình kiểm tra slot đã đặt từ Appointment Service |
| `DATABASE_UNAVAILABLE` | 503 | Doctor database không khả dụng tại `/health` |
| `APPOINTMENT_NOT_FOUND` | 404 | Không tìm thấy lịch |
| `MEDICAL_RECORD_NOT_FOUND` | 404 | Không tìm thấy record |
| `NOTIFICATION_NOT_FOUND` | 404 | Không tìm thấy notification |
| `APPOINTMENT_INVALID_STATUS_TRANSITION` | 409 | Chuyển trạng thái không hợp lệ |
| `APPOINTMENT_SLOT_UNAVAILABLE` | 409 | Slot đã bị đặt; ở database phải được bảo vệ bằng constraint/transaction |
| `IDEMPOTENCY_KEY_REUSED` | 409 | Key được dùng lại với payload khác |
| `APPOINTMENT_SLOT_INVALID` | 422 | Slot ngoài lịch hoặc bác sĩ không hoạt động |
| `UPSTREAM_SERVICE_UNAVAILABLE` | 502 | Gateway không gọi được service |
| `UPSTREAM_SERVICE_TIMEOUT` | 504 | Service nội bộ không phản hồi trong thời gian chờ của Gateway |
| `UPSTREAM_INVALID_RESPONSE` | 502 | Service nội bộ trả lỗi không đúng response envelope chuẩn |
| `RATE_LIMIT_EXCEEDED` | 429 | Vượt ngưỡng request |
| `INTERNAL_SERVER_ERROR` | 500 | Lỗi không mong đợi; response không lộ chi tiết nội bộ |

## 8. Gateway Routing Và Ownership

| Public prefix | Owner service |
|---|---|
| `/api/v1/auth` | User Service; Gateway chỉ xác thực ngoại lệ cần thiết và proxy theo prefix |
| `/api/v1/users`, `/api/v1/patients` | User Service |
| `/api/v1/specialties`, `/api/v1/doctors`, `/api/v1/schedules` | Doctor Service |
| `/api/v1/appointments` | Appointment Service |
| `/api/v1/medical-records` | Medical Record Service |
| `/api/v1/notifications` | Notification Service |

Gateway chịu trách nhiệm xác thực, rate limit, request ID, CORS, routing và error normalization ở biên. Gateway không thực hiện nghiệp vụ, không đọc schema nghiệp vụ và không ghi database.

## 9. Đối chiếu hợp đồng với mã đang chạy

Các mô tả v1 cần đọc cùng [chính sách phiên, MFA và quyền lâm sàng v2](api-contract-v2.md). Prefix HTTP vẫn là `/api/v1`. Khi có khác biệt, đối chiếu OpenAPI và test của service sở hữu, giữ nguyên kiểm soát quyền và thống nhất với cả bên gọi lẫn bên cung cấp.

[Báo cáo kiến trúc](microservices-audit-report.md) ghi nhận các khoảng trống. [Báo cáo tích hợp](integration-test-report.md) phân biệt kiểm thử với dữ liệu giả lập, PostgreSQL cục bộ và đối chiếu metadata Supabase.

## 10. Quy Trình Thay Đổi Contract

1. Thành viên đề xuất thay đổi trong pull request và nêu lý do/ảnh hưởng.
2. Cập nhật `docs/api-contract.md`, API schema/Swagger và test contract trong cùng pull request.
3. Breaking change phải tăng version prefix ở phase sau; không đổi âm thầm API `/api/v1`.
4. Bên gọi và bên sở hữu service cùng review trước khi merge.

## 11. Trách nhiệm khi thay đổi API

Áp dụng [quy tắc phân công](../.agents/rules.md) và [quy trình Git](git-workflow.md). Mỗi service quản lý route, OpenAPI, quyền truy cập và migration của miền mình. Mọi thay đổi cần được kiểm thử từ Gateway.

## 12. Contract Test Checklist

Với môi trường Docker demo đang chạy, dùng `npm run demo:health` để kiểm tra nội bộ mà không mở cổng dịch vụ. Khi chạy sáu tiến trình backend trực tiếp trên máy, dùng các lệnh sau.

```sh
npm test --workspace=@clinic/openapi-contract-tests
npm run test:live --workspace=@clinic/openapi-contract-tests
```

The first command validates all six checked-in OpenAPI documents, route coverage,
path parameters and authentication declarations. The live check makes read-only
requests to each service's `/openapi.json` and `/docs/`; all six services must be
running from the worktree being verified, so a stale process is reported as a contract
failure. Swagger UI is available at both `/docs/` and `/api-docs/`. Override the local base URLs with `OPENAPI_GATEWAY_URL`,
`OPENAPI_USER_SERVICE_URL`, `OPENAPI_DOCTOR_SERVICE_URL`,
`OPENAPI_APPOINTMENT_SERVICE_URL`, `OPENAPI_MEDICAL_RECORD_SERVICE_URL` and
`OPENAPI_NOTIFICATION_SERVICE_URL` when needed.

- [ ] Mọi public endpoint có OpenAPI operation, request schema, response schema và error response.
- [ ] Thiếu/sai token trả đúng `401`; sai role trả `403`.
- [ ] Patient không đọc/ghi dữ liệu của patient khác bằng cách đổi ID/query.
- [ ] Tất cả list endpoint có pagination thống nhất.
- [ ] Timestamps là ISO 8601 UTC; enum đúng contract.
- [ ] Appointment transition sai trả `409`.
- [ ] Hai request đồng thời cho cùng doctor/slot không thể cùng thành công.
- [ ] Retry cùng idempotency key không tạo lịch thứ hai.
- [ ] Internal route không truy cập được qua Gateway public path.
- [ ] Error response không lộ stack trace, secret hoặc URL nội bộ.
- [ ] Test service-to-service timeout/retry không làm mất appointment đã commit.
