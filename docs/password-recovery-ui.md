# Giao diện quên mật khẩu

TV2 · `M2-USER-010` · [Hợp đồng API, mẫu JSON và cấu hình email](password-recovery.md)

## Web quản lý

1. Chọn **Quên mật khẩu?**, nhập email, chọn **Tiếp tục**. Web kiểm tra định dạng tại máy. Chưa gửi yêu cầu đến Gateway.
2. Nhập mã 6 số vào [ô TOTP dùng chung với màn hình đăng nhập](../apps/clinic-management-web/src/features/users/totp-input.tsx). Chọn **Xác thực và gửi email**. Web gọi `password/forgot` với email và mã TOTP. Màn hình này chỉ dùng Authenticator đã liên kết, không mở đăng ký MFA.
3. [Màn hình đặt lại mật khẩu](../apps/clinic-management-web/src/features/users/password-recovery.tsx) giữ `recoveryRequestId` trong bộ nhớ. Trong 5 phút, nhập mật khẩu tạm từ email, mật khẩu mới và xác nhận. Gửi kèm `recoveryRequestId` khi đặt lại. Không nhập lại TOTP tại bước này.
4. **Gửi lại email** đưa người dùng về bước TOTP và giữ hai ô mật khẩu mới. Có thể chọn **Dùng email trước** nếu chưa gửi lại. Khi đã gửi lại, dùng thư mới nhất. **Đổi email** xóa mật khẩu và mã xác nhận trước đó.

## Flutter cho bệnh nhân

[Màn hình Flutter](../apps/patient-app/lib/features/auth/password_recovery_page.dart) gọi `password/forgot` với email. Bệnh nhân nhập ba ô mật khẩu và có thể gửi lại mà không cần Authenticator. Nếu email không thuộc bệnh nhân đang hoạt động, dịch vụ vẫn trả phản hồi chung và không gửi thư.

## Kiểm tra trước khi phát hành

- Cả hai ứng dụng dùng `mode` trong phản hồi để chọn quy trình mã số `email_otp` hoặc đổi `tokenHash` của chế độ `link`. Dùng đúng mẫu email tương ứng trong [hướng dẫn cấu hình](password-recovery.md#cấu-hình-hộp-thư-gửi).
- Thử sai định dạng, mất mạng, gửi lại, mã hết hạn và hai mật khẩu không khớp. Trên Web, xác minh chưa gửi thư khi TOTP sai và không thể dùng lại mã xác nhận cũ.
- Kiểm thử trên tài khoản được phép nhận thư. Sau khi đặt lại, quay về đăng nhập với mật khẩu mới. Phiên cũ bị thu hồi, quy trình MFA khi đăng nhập vẫn giữ nguyên.
