# Local Test Guide: Backend Services, Web và Patient App

Hướng dẫn này dành cho thành viên UI cần chạy Web hoặc Flutter Patient App cùng backend Health&Human trên môi trường local.

## 1. Luồng kết nối và worktree

```text
Next.js Web ───────┐
                   ├──> API Gateway :8080 -> service sở hữu -> database riêng của service
Flutter Patient ───┘
```

Client chỉ gọi API Gateway. Không cấu hình Web/Flutter gọi trực tiếp service ở cổng `3001–3005` hoặc kết nối database.

Worktree đang dùng trong quá trình tích hợp:

| Phần | Nhánh hiện tại | Worktree hiện tại |
|---|---|---|
| Backend | `feat/m2-integration-006-backend-api-v2` | `backend-openapi` |
| Web và Patient App | `feat/m3-ui-baseline` | `ui-baseline` |

Đường dẫn worktree có thể khác trên máy từng thành viên. Chạy `git worktree list` để xem đường dẫn trên máy mình. Các nhánh cần được đồng bộ từ remote trước khi dùng nếu người phụ trách đã push chúng.

## 2. Yêu cầu trên máy

- Node.js và npm theo phiên bản mà repository/package lock yêu cầu.
- Flutter SDK và Android SDK cho Patient App Android.
- JDK 17 có `javac` cho build/run Android.
- Sáu file `.env` backend đã được cấu hình bằng giá trị của môi trường test; mỗi service dùng database riêng.
- Tài khoản test và dữ liệu tổng hợp được cấp qua kho secrets đã thống nhất của nhóm.

Không đưa file `.env` đã điền, password, TOTP secret, database URL hoặc token nội bộ vào Git, chat, ảnh chụp màn hình hay log.

## 3. Cài dependencies

Chạy trong từng worktree nếu `node_modules` chưa có hoặc lockfile vừa thay đổi:

```bash
cd <backend-worktree>
npm ci
```

```bash
cd <ui-worktree>
npm ci
```

Kiểm tra Flutter toolchain:

```bash
flutter doctor -v
flutter devices
```

Nếu Flutter được cài trong `.tools/flutter`, thêm SDK đó vào `PATH` theo hướng dẫn trong `README.md` của repository.

## 4. Cấu hình môi trường backend

Trong backend worktree, tạo file local từ mẫu tương ứng:

```bash
cp gateway/api-gateway/.env.example gateway/api-gateway/.env
cp services/user-service/.env.example services/user-service/.env
cp services/doctor-service/.env.example services/doctor-service/.env
cp services/appointment-service/.env.example services/appointment-service/.env
cp services/medical-record-service/.env.example services/medical-record-service/.env
cp services/notification-service/.env.example services/notification-service/.env
```

Điền các giá trị từ kho secrets của nhóm:

- Mỗi service dùng `DATABASE_URL` của database do chính service đó sở hữu. Không dùng chung một URL cho nhiều service.
- Chỉ User Service cấu hình Supabase Auth.
- Cặp internal token giữa caller và receiver phải khớp theo chú thích trong từng `.env.example`; không gửi các token này cho nhóm UI.
- Gateway cần URL nội bộ tới User, Doctor, Appointment, Medical Record và Notification Service.
- Gateway cần cho phép Web origin `http://localhost:5174` trong cấu hình CORS.

Các `.env.example` chỉ là mẫu; không dùng URL placeholder để chạy service. Lệnh `dev:*` kết nối tới đúng database được đặt trong `.env` của service đó. Trước khi chạy migration, hãy xác nhận database đích là database test/dev được phép thay đổi.

### Migration

Chỉ chạy migration khi database mới hoặc có migration chưa áp dụng; không chạy trên database production hay database dùng chung nếu chưa phối hợp với người phụ trách backend:

```bash
npm run db:migrate:user
npm run db:migrate:doctor
npm run db:migrate:appointment
npm run db:migrate:medical-record
npm run db:migrate:notification
```

Migration không tự tạo toàn bộ dữ liệu nghiệp vụ và tài khoản test. Nếu môi trường chưa có fixture, nhờ người phụ trách backend seed dữ liệu tổng hợp vào database test được chỉ định. Không chạy script reset/seed E2E trên database dùng chung; hướng dẫn E2E trong backend worktree có các cờ xác nhận riêng cho database disposable.

## 5. Khởi động backend

Mở **sáu terminal riêng** tại root của backend worktree. Chỉ chạy một tiến trình cho mỗi cổng.

Khởi động năm service trước Gateway:

| Terminal | Lệnh | Cổng |
|---|---|---:|
| User | `npm run dev:user` | 3001 |
| Doctor | `npm run dev:doctor` | 3002 |
| Appointment | `npm run dev:appointment` | 3003 |
| Medical Record | `npm run dev:medical-record` | 3004 |
| Notification | `npm run dev:notification` | 3005 |
| API Gateway | `npm run dev:gateway` | 8080 |

Mỗi terminal cần hiển thị sự kiện `service.started` với đúng tên service và port. Giữ các terminal này mở trong lúc test.

### Kiểm tra readiness

Từ một terminal khác:

```bash
curl -i http://127.0.0.1:8080/health
curl -i http://127.0.0.1:3001/health
curl -i http://127.0.0.1:3002/health
curl -i http://127.0.0.1:3003/health
curl -i http://127.0.0.1:3004/health
curl -i http://127.0.0.1:3005/health
```

Các service readiness kiểm tra kết nối database của chính service. `503` thường có nghĩa là service không kết nối được database hoặc chưa sẵn sàng; xem log của service đó và kiểm tra `.env` tương ứng. `/api/v1/system/health` là endpoint tổng hợp cần phiên ADMIN đã xác thực; `401/403` khi gọi endpoint này mà chưa đăng nhập không đồng nghĩa các service bị down.

Swagger local của từng service, nếu cần kiểm tra API:

- Gateway: `http://localhost:8080/api-docs/`
- User: `http://localhost:3001/api-docs/`
- Doctor: `http://localhost:3002/api-docs/`
- Appointment: `http://localhost:3003/api-docs/`
- Medical Record: `http://localhost:3004/api-docs/`
- Notification: `http://localhost:3005/api-docs/`

Các cổng service trực tiếp chỉ dùng cho chẩn đoán local; Web và Flutter vẫn phải gọi qua Gateway.

## 6. Chạy Web UI

Trong UI worktree, tạo file cấu hình local:

```bash
cp apps/clinic-management-web/.env.example apps/clinic-management-web/.env.local
```

Đặt cả `NEXT_PUBLIC_API_BASE_URL` và `API_BASE_URL_INTERNAL` về Gateway đang chạy, thường là `http://localhost:8080` khi Web và backend cùng máy.

Khởi chạy Web:

```bash
npm run dev:clinic
```

Mở [http://localhost:5174](http://localhost:5174). Đăng nhập bằng tài khoản test được cấp cho role đang kiểm thử. Không thêm database URL, internal token hoặc Supabase credential vào Web env.

## 7. Chạy Flutter Patient App

Mặc định app Android emulator gọi Gateway trên máy host qua `http://10.0.2.2:8080`.

Liệt kê thiết bị:

```bash
flutter devices
```

Chạy trên Android emulator:

```bash
npm run dev:patient -- --device emulator-5554
```

Thay `emulator-5554` bằng device ID hiển thị trên máy mình. Nếu dùng device khác, đặt Gateway URL phù hợp:

```bash
PATIENT_APP_API_BASE_URL=http://10.0.2.2:8080 npm run dev:patient -- --device emulator-5554
```

Với điện thoại thật, `10.0.2.2` không dùng được: cần dùng địa chỉ Gateway có thể truy cập từ điện thoại, thường là địa chỉ LAN của máy backend, đồng thời cấu hình mạng/firewall phù hợp. Không mở trực tiếp các cổng service hoặc database ra mạng.

## 8. Dữ liệu và cách test an toàn

- Dùng tài khoản `PATIENT` trên Flutter; Web dành cho `DOCTOR`, `STAFF`, `ADMIN`.
- Lấy email/password/TOTP test từ kho secrets của nhóm; không ghi chúng vào tài liệu này hoặc mã nguồn.
- Nếu dữ liệu không hiện, trước tiên kiểm tra Gateway/service health, đăng nhập đúng role, database từng service và fixture có trong môi trường test. Không truy cập database trực tiếp từ UI.
- Dữ liệu lưu ở database mà `DATABASE_URL` của từng service đang trỏ tới. Việc chạy app không tự chuyển dữ liệu sang local PostgreSQL hay Supabase khác.
- `localhost` chỉ truy cập được từ chính máy chạy service. Thành viên UI ở máy khác cần Gateway dev/staging có thể truy cập; chia sẻ branch hoặc `.env` chứa `localhost` không làm backend trên máy bạn trở nên truy cập được từ máy họ.
- Chỉ dùng dữ liệu tổng hợp. Không dùng database production cho thử nghiệm ghi/xóa.

## 9. Dừng và xử lý lỗi thường gặp

- Dừng mỗi tiến trình bằng `Ctrl+C` trong terminal tương ứng.
- Nếu báo `EADDRINUSE` hoặc không thấy log ở terminal vừa mở, có thể đã có một tiến trình khác giữ cổng. Dừng bản chạy trùng trước; không khởi động thêm bản thứ hai.
- Nếu Web báo CORS, xác nhận origin `http://localhost:5174` có trong `CORS_ORIGINS` của Gateway và khởi động lại Gateway.
- Nếu Android không kết nối được, kiểm tra emulator dùng `10.0.2.2:8080`; Web browser cùng máy dùng `localhost:8080`.
- Nếu service trả `503`, kiểm tra riêng database URL, TLS/CA và migration của service đó. Không thay bằng URL database của service khác.
- Nếu đăng nhập được nhưng request nghiệp vụ lỗi, xem request ID ở response/log Gateway rồi đối chiếu log của service sở hữu endpoint; không gửi token hoặc payload chứa dữ liệu nhạy cảm vào báo cáo.

## 10. Tham chiếu

- [API Contract v2](../../api-contract-v2.md)
- Backend worktree: `docs/m2-integration-006-e2e.env.example` và `docs/m2-integration-006-live-e2e-report.md` cho môi trường disposable/live E2E.
- Root `README.md` trong repository mô tả lệnh chạy local và cổng mặc định.
