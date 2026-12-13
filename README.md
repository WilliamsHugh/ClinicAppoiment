# Clinic Appointment System

Hệ thống đặt lịch khám theo kiến trúc hướng dịch vụ cho đồ án môn Lập trình hướng dịch vụ.

## Thành Phần

- `apps/patient-app`: ứng dụng Flutter Android dành cho bệnh nhân.
- `apps/clinic-management-web`: frontend Next.js dành cho bác sĩ, nhân viên phòng khám và quản trị viên.
- `gateway/api-gateway`: điểm truy cập duy nhất của hai frontend.
- `services/user-service`: tài khoản, hồ sơ người dùng, hồ sơ bệnh nhân và vai trò.
- `services/doctor-service`: bác sĩ, chuyên khoa, lịch làm việc và khung giờ khám.
- `services/appointment-service`: đặt lịch, đổi lịch, hủy lịch và quản lý trạng thái lịch hẹn.
- `services/medical-record-service`: kết quả khám, chẩn đoán, ghi chú và đơn thuốc cơ bản.
- `services/notification-service`: thông báo và lịch sử gửi thông báo.

## Cài Đặt

```bash
npm ci
cp .env.example .env.backend
```

Mỗi service nghiệp vụ sở hữu một PostgreSQL database riêng. Điền các biến
`USER_DATABASE_URL`, `DOCTOR_DATABASE_URL`, `APPOINTMENT_DATABASE_URL`,
`MEDICAL_RECORD_DATABASE_URL` và `NOTIFICATION_DATABASE_URL` trong `.env.backend` theo
project Supabase tương ứng. Mỗi image nghiệp vụ chứa migration runner và SQL của service đó.
Cấu hình `.env.backend` và CA trước khi build, migrate và khởi động backend.

Với kết nối TLS có xác minh CA, tải Supabase root CA certificate một lần từ
**Database Settings -> SSL Configuration** và lưu thành `.local-certs/supabase-ca.crt`.
Cả năm service dùng chung file CA này nhưng vẫn giữ URL và database riêng. Compose mount
cùng file ở chế độ chỉ đọc vào từng service; khi chạy trực tiếp, `DATABASE_SSL_CA_PATH`
trong mỗi service `.env` trỏ về file dùng chung. Thư mục `.local-certs/` bị Git và Docker
build context loại trừ; không commit hoặc đưa certificate vào image.

Tạo các internal token ngẫu nhiên riêng theo từng tên biến trong `.env.example`; đặt cùng
giá trị ở các caller/provider được liệt kê ở đó. Không dùng chung một token cho các credential
khác tên, không đưa token vào frontend hoặc Git.

### Build và chạy Docker backend

Chạy từ thư mục gốc. Image dùng cùng Node.js Dockerfile cho cả sáu backend. Mỗi service chạy bằng user `node` và giữ cấu trúc workspace cần cho migration.

```bash
docker compose --env-file .env.backend -f infrastructure/compose/docker-compose.yml build api-gateway user-service doctor-service appointment-service medical-record-service notification-service

for service in user-service doctor-service appointment-service medical-record-service notification-service; do
  docker compose --env-file .env.backend -f infrastructure/compose/docker-compose.yml run --rm --no-deps "$service" node dist/migrate.js || exit 1
done

docker compose --env-file .env.backend -f infrastructure/compose/docker-compose.yml up -d api-gateway
docker compose --env-file .env.backend -f infrastructure/compose/docker-compose.yml ps
curl --fail http://localhost:8080/health
```

Gateway khởi động sau khi năm service nghiệp vụ báo healthy. Sau khi đăng nhập ADMIN
và hoàn tất MFA, gọi `GET /api/v1/system/health` qua Gateway để kiểm tra từng service.
Với staging, đặt `NODE_ENV=production` và `AUTH_DEV_MODE=false`. Khi dùng Cloudflare
Tunnel trên cùng máy, đặt `GATEWAY_BIND_HOST=127.0.0.1`.

Có thể chỉ định CA dùng chung qua `CLINIC_DATABASE_CA_FILE`. File CA phải đọc được
bởi user `node` trong container. Với Podman trên host bật SELinux, dùng nhãn
`container_file_t` cho bản sao CA được bind mount.

Supabase Auth thuộc project của User Service. Chỉ User Service nhận `SUPABASE_URL` và
`SUPABASE_ANON_KEY` ở môi trường backend để đăng ký, đăng nhập, refresh và xác minh token.
API Gateway proxy `/api/v1/auth/*` tới User Service và dùng API nội bộ của User Service để
xác minh danh tính trước khi chuyển tiếp request nghiệp vụ.
Đặt các credential nội bộ trong `.env.backend` theo `.env.example`. Mỗi biến token phải có giá trị
ngẫu nhiên riêng, tối thiểu 32 byte; Compose chuyển cùng biến tới caller và provider tương ứng.
Khi chạy service trên host, đặt credential tương ứng trong file `.env` của mỗi service theo
`.env.example` riêng. Không đưa các credential này vào frontend hoặc commit file `.env`.
Flutter và Next.js chỉ nhận URL của API Gateway; hai frontend không nhận Supabase key,
database URL và không gọi trực tiếp service nội bộ. User, Doctor, Medical Record và
Notification Service cần database để khởi động. Doctor Service dùng PostgreSQL riêng
và cần chạy migration trước khi khởi động.
Appointment Service lưu appointment, history, idempotency và outbox trong PostgreSQL
riêng; cần chạy migration của service trước khi khởi động.

Flutter SDK được đặt local tại `.tools/flutter`. Nếu máy chưa nhận Flutter toàn cục, dùng trực tiếp binary này.

Để dùng lệnh `flutter` trong terminal hiện tại:

```bash
export PATH="$PWD/.tools/flutter/bin:$PATH"
flutter doctor -v
```

Để chạy Android, cần cài Android Studio và Android SDK, sau đó cấu hình bằng
`flutter config --android-sdk <đường-dẫn-android-sdk>` nếu SDK không nằm ở vị trí mặc định.

Tài liệu và trạng thái triển khai: [docs/README.md](docs/README.md).

## Tổ chức mã backend

Gateway và các service dùng Express/TypeScript. Quy tắc thêm/bỏ module, middleware,
Swagger và dependency được mô tả trong [backend-module-structure.md](docs/backend-module-structure.md).

## Chạy Local

```bash
npm run dev:gateway
npm run dev:clinic
npm run dev:user
npm run dev:doctor
npm run dev:appointment
npm run dev:medical-record
npm run dev:notification
```

Mỗi lệnh backend trên tự nạp file `gateway/api-gateway/.env` hoặc
`services/<service>/.env`. Tạo file đó từ `.env.example` tương ứng và không commit
credential thật. Chỉ User Service được cấu hình `SUPABASE_URL` và
`SUPABASE_ANON_KEY`; các service còn lại chỉ nhận `DATABASE_URL` của database mình sở hữu.

Các lệnh `npm run dev:<service>` ở trên là cách chạy chuẩn từ thư mục gốc dự án trên cả
Windows và Linux. Chúng dùng `scripts/with-env.mjs` để nạp đúng file `.env` và gọi npm
qua Node, không phụ thuộc cú pháp gán biến môi trường của Bash hay `cmd.exe`. Không cần
mở Git Bash để chạy Gateway hoặc các backend service. Lệnh workspace như
`npm run dev -w @clinic/api-gateway` chỉ chạy script của package; hãy dùng lệnh root
`npm run dev:gateway` để tự nạp file env tương ứng.

Chạy Patient App trên Android emulator:

```bash
npm run dev:patient -- --device emulator-5554
```

Hoặc đặt `FLUTTER_DEVICE_ID` trong `.env`. Android build cần JDK có `javac`; script ưu tiên
`JAVA_HOME`, JDK trong `.tools/jdk-17`, rồi Temurin 17 tại `~/.local/opt/temurin-17`.

Mặc định:

- Patient App: Flutter Android emulator, gọi Gateway qua `http://10.0.2.2:8080`
- Clinic Management Web (Next.js): http://localhost:5174
- API Gateway: http://localhost:8080
- User Service: http://localhost:3001
- Doctor Service: http://localhost:3002
- Appointment Service: http://localhost:3003
- Medical Record Service: http://localhost:3004
- Notification Service: http://localhost:3005

API Gateway cung cấp OpenAPI JSON tại `http://localhost:8080/openapi.json` và Swagger UI tại
`http://localhost:8080/docs`. OpenAPI nghiệp vụ Auth nằm tại User Service. `AUTH_DEV_MODE=true`
chỉ dành cho local scaffold; khi triển khai thật phải đặt `AUTH_DEV_MODE=false` và cấu hình
Supabase Auth trong User Service.

## Kiểm Tra

```bash
npm run build
npm run build:patient
npm run lint
npm test
npm run analyze:patient
npm run test:patient
npm audit --omit=dev --audit-level=high
```

Cả 5 service nghiệp vụ (User, Doctor, Appointment, Medical Record, Notification)
đều đã có PostgreSQL database riêng trên Supabase, nạp CA certificate và hoàn tất
toàn bộ migration lược đồ dữ liệu. Hợp đồng tích hợp backend Milestone 2 (M2) đã
được nghiệm thu và kiểm thử thành công.

## Tài Liệu

Xem [chỉ mục tài liệu đang sử dụng](docs/README.md) và [phân công UI song song](docs/web-ui-parallel-tasks.md). Kế hoạch nghiệm thu/handoff cũ đã chuyển vào `docs/archive/` để tránh giao lại các task đã tích hợp.

- Quy tắc bắt buộc cho agent và phối hợp nhánh: [.agents/rules.md](.agents/rules.md)
- Thiết kế hệ thống: `docs/system-design.md`
- Hợp đồng API v1: `docs/api-contract.md`
- Hợp đồng API đích v2 và thiết kế cache: `docs/api-contract-v2.md`, `docs/backend-cache-design.md` (chưa phải tuyên bố triển khai)
- Hợp đồng thiết kế UI cho thành viên và agent: `docs/ui-design-contract.md`
- Supabase migrations riêng từng service: `infrastructure/supabase/<service>/schema.sql`
