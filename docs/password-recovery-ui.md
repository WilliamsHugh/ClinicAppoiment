# Kế hoạch cấp lại mật khẩu trên web và mobile

Thành viên 2 phụ trách xác thực. Mã công việc tạm dùng là `M2-USER-010` trên nhánh `feat/m2-user-010-forgot-password-ui`, tách từ `origin/main` tại `84654ee`.

## Luồng giao diện

1. Tại trang đăng nhập web của phòng khám hoặc ứng dụng Flutter của bệnh nhân, chọn **Quên mật khẩu?**. Yêu cầu người dùng nhập email đã đăng ký. Chưa gửi yêu cầu khi vừa mở màn hình.
2. Kiểm tra email rồi gọi `POST /api/v1/auth/password/forgot` với `{email}`. Chỉ chuyển bước khi nhận `accepted: true`. Thông báo có điều kiện để tránh tiết lộ email nào đã đăng ký.
3. Nhập mật khẩu tạm thời từ email, mật khẩu mới từ 8 đến 128 ký tự và xác nhận. Cho phép hiện hoặc ẩn từng ô, đổi email hoặc gửi lại. Khi gửi lại thành công, xóa mật khẩu tạm thời cũ và giữ hai ô mật khẩu mới.
4. Kiểm tra xác nhận ngay trên thiết bị. Gọi `POST /api/v1/auth/password/recovery/exchange` với `{tokenHash}` rồi gọi ngay `POST /api/v1/auth/password/reset` với `{recoveryContextId, newPassword}`. Chỉ dùng mã xác nhận một lần trong bộ nhớ. Không gửi ô xác nhận lên máy chủ.
5. Khi đặt lại thành công, xóa các ô mật khẩu và cho quay lại đăng nhập. Giữ luồng MFA hiện có. Nếu mã sai hoặc hết hạn, hướng dẫn kiểm tra hoặc gửi lại.

Hai ứng dụng sử dụng Gateway và User Service theo [hợp đồng API v2](api-contract-v2.md). Các đường dẫn phục hồi công khai đã có trong Gateway dù bảng API cũ chưa liệt kê. Phạm vi thay đổi gồm giao diện xác thực, lớp gọi API xác thực và kiểm thử trong hai ứng dụng.

## Điều kiện gửi email thật

Theo [hướng dẫn User Service](../services/user-service/README.md), cần có SMTP, `PASSWORD_RECOVERY_REDIRECT_URL` hợp lệ trong danh sách cho phép và `PASSWORD_RECOVERY_CONTEXT_KEY` ở backend. Khi dịch vụ chưa được cấu hình, giao diện hiển thị lỗi và giữ bước nhập email.

Mật khẩu tạm thời ở đây là mã khôi phục dùng một lần. Người dùng chỉ dùng mã này trong màn đặt lại mật khẩu. Với API hiện tại, mẫu **Reset password** cần hiển thị biến [`{{ .TokenHash }}` của Supabase](https://supabase.com/docs/guides/auth/auth-email-templates) để người dùng sao chép. Mẫu chỉ chứa liên kết hoặc mã OTP `{{ .Token }}` không đáp ứng cách nhập này.

```html
<h2>Đặt lại mật khẩu Health&amp;Human</h2>
<p>Sao chép mật khẩu tạm thời dưới đây vào màn hình Đặt lại mật khẩu.</p>
<p><code style="word-break:break-all">{{ .TokenHash }}</code></p>
<p>Không chia sẻ mã này với bất kỳ ai. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.</p>
```

## Kiểm tra trước khi phát hành

- Kiểm tra giao diện với email trống, sai định dạng, dịch vụ không khả dụng, mã hết hạn, gửi lại và mật khẩu không khớp.
- Dùng tài khoản thử nghiệm đã được phép để kiểm tra nhận thư thật trên cả hai nền tảng, đặt lại rồi đăng nhập bằng mật khẩu mới. Kiểm tra mã đã dùng không dùng lại được và MFA vẫn hoạt động với tài khoản phòng khám.
- Không lưu mã, mật khẩu hoặc nội dung thư thật vào ảnh, nhật ký hay dữ liệu kiểm thử.
