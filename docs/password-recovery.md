# Đặt lại mật khẩu bằng email

User Service xử lý yêu cầu qua API Gateway. Hướng dẫn này dành cho bên tích hợp Flutter, Web và người cấu hình Supabase Auth. Mọi đường dẫn bên dưới đều tương đối với Gateway của môi trường đang chạy.

## Các trường cần hiển thị

| Ứng dụng | Người dùng | Trước khi gửi email |
| --- | --- | --- |
| Flutter | PATIENT | Nhập email và chọn gửi |
| Web | DOCTOR, STAFF, ADMIN | Nhập email, chọn Tiếp tục, nhập mã 6 số từ Authenticator đã liên kết |

Sau khi nhận thư, cả hai ứng dụng chỉ hiển thị ba ô gồm mật khẩu tạm, mật khẩu mới và xác nhận. Giữ lại email trong màn hình khôi phục. Không lưu mật khẩu hay mã trong bộ nhớ lâu dài, URL hoặc log. Backend tra vai trò từ hồ sơ, client không truyền `role`, `userId` hay `factorId`.

**Mật khẩu tạm** là mã dùng một lần do Supabase Auth gửi đến email. Chỉ dùng mã này ở màn hình đặt lại mật khẩu. Yêu cầu gửi thư giữ nguyên mật khẩu và phiên đăng nhập hiện tại. **`otp`** là mã riêng do Authenticator tạo ra. Bệnh nhân không có bước Authenticator.

## 1. Yêu cầu gửi email

`POST /api/v1/auth/password/forgot`, `Content-Type: application/json`, không cần Bearer token.

**Flutter** gửi ngay khi người dùng xác nhận địa chỉ.

```json
{
  "email": "patient@example.invalid"
}
```

Phản hồi HTTP 200 cho địa chỉ hợp lệ về cú pháp, kể cả khi không có tài khoản. Yêu cầu chỉ có email chỉ gửi thư nếu tìm được đúng một hồ sơ PATIENT đang hoạt động.

```json
{ "success": true, "data": { "accepted": true, "mode": "email_otp" } }
```

Hiển thị “Nếu email đã đăng ký, bạn sẽ nhận được mật khẩu tạm. Hãy kiểm tra cả thư rác.” Cho phép gửi lại sau 60 giây. Không dùng phản hồi này để xác nhận email đã được giao.

**Web** kiểm tra định dạng email tại máy rồi chuyển sang ô TOTP. Chỉ gọi API khi đã nhập đủ 6 số. Mỗi lần gửi lại cũng cần xác minh bằng mã mới. API không yêu cầu phiên đăng nhập hay tạo mã QR trong luồng này.

```json
{ "email": "doctor@example.invalid", "otp": "098765" }
```

User Service xác minh Authenticator trước khi yêu cầu Supabase gửi thư. Sai email, sai mã, tài khoản khóa hoặc thiếu yếu tố TOTP hợp lệ đều trả cùng lỗi 403. Khi thành công, giữ `recoveryRequestId` trong bộ nhớ của màn hình hiện tại. Mã gắn với tài khoản, email và vai trò, có hiệu lực tối đa 5 phút và dùng một lần. Nếu đóng hoặc tải lại trang, người dùng phải xác thực lại.

```json
{
  "success": true,
  "data": {
    "accepted": true,
    "mode": "email_otp",
    "recoveryRequestId": "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG"
  }
}
```

## 2. Đặt mật khẩu mới

`POST /api/v1/auth/password/reset`, `Content-Type: application/json`, không cần Bearer token. Các mẫu dưới đây là dữ liệu giả.

**Flutter cho bệnh nhân**

```json
{
  "email": "patient@example.invalid",
  "temporaryPassword": "012345",
  "newPassword": "Sample-new-Password7",
  "confirmPassword": "Sample-new-Password7"
}
```

**Web cho bác sĩ, nhân viên và quản trị viên**

```json
{
  "email": "doctor@example.invalid",
  "temporaryPassword": "012345",
  "newPassword": "Sample-new-Password7",
  "confirmPassword": "Sample-new-Password7",
  "recoveryRequestId": "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG"
}
```

- Truyền mật khẩu tạm dưới dạng chuỗi để giữ số 0 ở đầu. `temporaryPassword` nhận 6–10 chữ số theo cấu hình Auth. Web dùng `recoveryRequestId` từ bước 1 và không gửi lại `otp`.
- `newPassword` dài 8–128 ký tự, khác mật khẩu tạm và phải đáp ứng chính sách Supabase của dự án. `confirmPassword` phải khớp chính xác. Backend kiểm tra hai ô này trước khi đổi mã email.
- Tài khoản phải có hồ sơ `ACTIVE` khớp email và danh tính Auth. Với DOCTOR, STAFF và ADMIN, server chọn yếu tố TOTP đã xác minh. Nếu mất thiết bị hoặc chưa đăng ký yếu tố, liên hệ người quản trị để xác minh danh tính theo quy trình riêng. API này không đăng ký hay bỏ qua MFA.

Khi thành công, HTTP 200 trả về

```json
{ "success": true, "data": null }
```

User Service đã yêu cầu thu hồi mọi phiên ứng dụng của tài khoản và thông báo cho Gateway xóa cache. Xóa phiên cục bộ, chuyển về đăng nhập và giữ nguyên quy trình MFA theo vai trò. Nếu mã Authenticator vừa được dùng, đợi mã tiếp theo. API khôi phục không trả token đăng nhập.

## Xử lý lỗi

Đọc `error.code` trong phản hồi chuẩn của Gateway. Không tự gửi lại yêu cầu ghi khi mất kết nối.

| HTTP | `error.code` | Thao tác |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Kiểm tra email, độ dài, định dạng mã và tên trường. |
| 400 | `PASSWORD_CONFIRMATION_MISMATCH` | Sửa ô xác nhận. Mã email chưa bị sử dụng. |
| 400 | `AUTH_RECOVERY_INVALID` | Kiểm tra địa chỉ và mật khẩu tạm. Yêu cầu thư mới nếu mã hết hạn hoặc đã dùng. |
| 403 | `MFA_CODE_INVALID` | Ở bước gửi thư, kiểm tra lại email và mã Authenticator. Nếu đã dùng mã, chờ mã tiếp theo. Chưa gửi thư. |
| 403 | `STEP_UP_MFA_REQUIRED` | Ở bước đặt mật khẩu, xác nhận TOTP đã hết hạn, thiếu hoặc không khớp tài khoản. Chọn Gửi lại email và xác thực lại. |
| 400 | `AUTH_PASSWORD_UPDATE_FAILED` | Nhà cung cấp từ chối mật khẩu. Yêu cầu thư mới và chọn mật khẩu khác. |
| 429 | `AUTH_RATE_LIMITED`, `RATE_LIMIT_EXCEEDED` | Chờ theo `Retry-After` nếu có. User Service giới hạn 5 lần thử gửi trong 5 phút, tối đa 1 yêu cầu thành công mỗi phút theo email và luồng. Chế độ `email_otp` giới hạn thêm 5 lần thử đặt lại mỗi 5 phút. Hạn mức tính trên mỗi tiến trình. Gateway và Supabase cũng áp dụng hạn mức. |
| 503 | `AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED` | Kiểm tra chế độ khôi phục trên User Service. |
| 502, 503, 504 | Lỗi dịch vụ hoặc timeout | Nếu vừa gửi yêu cầu đặt lại, thử đăng nhập bằng mật khẩu mới trước. Có thể dịch vụ đã cập nhật mật khẩu nhưng chưa xác nhận được việc thu hồi phiên. |

## Cấu hình hộp thư gửi

1. Trong **dự án Supabase của User Service**, mở Authentication → SMTP Settings và bật [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp). Điền địa chỉ gửi do bạn sở hữu, tên người gửi, máy chủ SMTP, cổng, tên đăng nhập và thông tin xác thực do nhà cung cấp email cấp. Hoàn tất xác minh địa chỉ hoặc tên miền nếu nhà cung cấp yêu cầu. Giữ thông tin SMTP trong Supabase.
2. Vào Authentication → Email Templates → **Reset Password**. Lưu bản sao mẫu hiện tại trước khi đổi. Đặt tiêu đề “Mật khẩu tạm của Health&Human” và dùng [biến `{{ .Token }}`](https://supabase.com/docs/guides/auth/auth-email-templates) trong nội dung. Mẫu này áp dụng chung cho dự án Auth, cần phối hợp khi còn client dùng liên kết.

```html
<p>Bạn vừa yêu cầu đặt lại mật khẩu Health&amp;Human.</p>
<p>Mật khẩu tạm của bạn là <strong>{{ .Token }}</strong></p>
<p>Quay lại màn hình đặt lại mật khẩu và nhập mã này cùng mật khẩu mới.</p>
<p>Không chia sẻ mã với bất kỳ ai. Nếu bạn không yêu cầu, hãy bỏ qua email này.</p>
```

3. Kiểm tra thời gian hết hạn của email OTP trong Supabase Auth. Khuyến nghị 5 phút. Thời hạn thực tế do dự án Auth quản lý. Kiểm tra [hạn mức gửi và xác minh](https://supabase.com/docs/guides/auth/rate-limits).
4. Đặt dòng sau trong `.env` gốc cho Docker và `services/user-service/.env` khi chạy trực tiếp. Chế độ này chỉ cần cấu hình Supabase Auth hiện có và biến chọn chế độ. Để trống `PASSWORD_RECOVERY_REDIRECT_URL` và `PASSWORD_RECOVERY_CONTEXT_KEY`. Không đặt khóa SMTP hoặc Supabase vào app, Web hay Gateway.

```dotenv
PASSWORD_RECOVERY_MODE=email_otp
```

5. Khởi động lại User Service. Với `npm run dev:user`, dừng lệnh cũ và chạy lại từ gốc repo. Với bản [Docker Supabase](docker-setup.md#supabase-trên-desktop-linux), đặt `HH_REBUILD=1` cho lần khởi động đầu sau khi cập nhật mã để build lại image. Bản Demo cô lập dùng GoTrue riêng và không tự lấy cấu hình gửi thư của cloud.
6. Kiểm tra trên tài khoản thử nghiệm có hộp thư thật. Thử nhập sai xác nhận, dùng đúng mã, thử lại mã đã dùng, đăng nhập bằng mật khẩu mới và kiểm tra phiên cũ bị từ chối. Với Web, kiểm tra thêm trường hợp sai hoặc thiếu Authenticator. Không dùng tài khoản đang phục vụ người dùng thật để thử.

## Tương thích và kiểm thử

Khi chưa đặt biến, User Service dùng chế độ `link` cũ. Chế độ này cần URL được Supabase cho phép và khóa ngẫu nhiên 32 byte dạng hex trong hai biến cấu hình cũ. Mẫu thư cần hiển thị `{{ .TokenHash }}` để người dùng sao chép. Client gọi `POST /api/v1/auth/password/recovery/exchange` với `tokenHash` rồi dùng `recoveryContextId` trong 5 phút cùng `newPassword` để đặt lại. Web vẫn xác minh `otp` ở bước gửi thư và truyền thêm `recoveryRequestId` ở bước reset. Chế độ `email_otp` chặn đổi liên kết và chặn reset bằng context.

Chạy `npm test -w @clinic/user-service` để kiểm tra logic. `npm run test:postgres` dùng Docker để tạo PostgreSQL tạm, kiểm tra sử dụng mã đồng thời và gọi thật qua Gateway tới User Service với máy chủ Auth giả lập. Các bài này không gửi email ra ngoài.
