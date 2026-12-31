# Chạy Health&Human bằng Docker

Chạy các lệnh từ thư mục gốc. Đã kiểm tra trên Linux với Node.js 22.23.2, npm 10.9.8 và Docker Compose 5.3.1. Dùng plugin Compose hỗ trợ `include` và `!reset`. Lần đầu cần Internet để tải package và image.

## Demo trên desktop Linux

Mở Docker Desktop hoặc Docker Engine. Chuẩn bị Git, Node.js 22, npm, Flutter, Android SDK, JDK 17, một máy ảo Android và `xdg-open`. Chạy `npm ci` một lần sau khi clone. Dùng Docker Compose có hỗ trợ [provider](https://docs.docker.com/compose/how-tos/provider-services/), đã kiểm tra với 5.3.1. Từ thư mục gốc chạy

```sh
docker compose -f compose.demo.yaml create
```

Compose gọi [script trên máy](../scripts/demo/present.mjs) ở bước `create`. Script chuẩn bị APK riêng, khởi động 10 container của `hh-show` nếu cần, kiểm tra các ứng dụng, mở [Web quản lý](http://localhost:15174/auth) rồi cài và mở app trên Android Emulator. Nếu chưa mở máy ảo, script chọn AVD duy nhất. Nếu đã tạo nhiều AVD, mở trước một máy hoặc đặt `HH_AVD=Pixel_API_35` trước lệnh. Trình duyệt và Android chạy trên máy Linux. Không cần cắm điện thoại.

Web dùng Gateway cổng 18080. Android dùng `10.0.2.2:18080` và package `com.clinic.patient_app.demo` riêng. Xem thông tin tài khoản mẫu trong `.local-demo/desktop/fixtures.env` trước khi chia sẻ màn hình. Dùng [hướng dẫn đăng nhập theo vai trò](demo-scenarios.md#2-đăng-nhập-và-quan-sát) với file này. Các lệnh kiểm thử tự động ở phần A dùng môi trường khác.

Chạy lại cùng lệnh để mở lại hai giao diện. Khi mã Flutter thay đổi, script build lại APK. Để ép build sau khi nâng SDK, xóa riêng `.local-demo/desktop/patient.apk.sha256`. Khi thay đổi backend hoặc Web, chạy `HH_DESKTOP_DEMO=1 npm run demo:up` để build lại image. Dùng các lệnh dưới đây khi cần xem trạng thái.

```sh
docker compose -p hh-show ps
HH_DESKTOP_DEMO=1 npm run demo:health
```

Nếu Docker chưa sẵn sàng, kiểm tra `docker info` trước khi thử lại. Nếu máy thiếu RAM, đóng các tác vụ build khác và chạy lại sau khi mở Docker. Nếu app chưa mở, kiểm tra `flutter devices` và `flutter doctor`. Nếu không mở được trình duyệt, truy cập trực tiếp liên kết Web phía trên.

**Dừng demo sẽ mất thay đổi trong PostgreSQL kể từ lần khôi phục gần nhất.** Nếu máy có bộ mẫu riêng đã lưu, lần khởi động mới sẽ khôi phục bộ mẫu đó. Lệnh sau chỉ dừng môi trường trình diễn. Tab trình duyệt, máy ảo và APK vẫn còn.

```sh
docker compose -f compose.demo.yaml down
```

## Supabase trên desktop Linux

Chuẩn bị `.env` và CA như phần C. Từ thư mục gốc chạy

```sh
docker compose -f compose.supabase.yaml create
```

Provider kiểm tra năm đích PostgreSQL Supabase khác nhau, TLS và CA rồi khởi động 7 container trong project `hh-supabase`. [Web](http://localhost:25174/auth) gọi Gateway cổng 28080. Android dùng `10.0.2.2:28080` với package `com.clinic.patient_app.supabase`. Bản này dùng Supabase Auth và dữ liệu thật. Khi khởi động, worker có thể ghi dữ liệu, xử lý outbox và nhắc hẹn. Lệnh không chạy migration, seed hoặc gộp dữ liệu. Kiểm tra [khác biệt đã biết](database-audit-report.md) trước khi nâng cấp schema.

Compose dùng lại image đã có. Khi cần build lại backend hoặc Web, chạy `HH_REBUILD=1 docker compose -f compose.supabase.yaml create`.

Hai ứng dụng trên máy ảo có tên **Health&Human Demo** và **Health&Human Supabase**. Có thể chạy cả hai cùng lúc. Để xem trạng thái rồi dừng riêng bản Supabase, dùng

```sh
docker compose -p hh-supabase ps
docker compose -f compose.supabase.yaml down
```

Dừng container không xóa database Supabase. Không dùng `docker compose up` ở gốc để thay cho hai lệnh desktop. Lệnh ở gốc dùng project `health-human` và có thể chạy trùng worker với `hh-supabase`.

### Bộ mẫu tại thời điểm gộp

Đã gộp hai chiều các bản ghi mẫu ngày 31/12/2026 trên máy trình diễn, giữ ID nghiệp vụ và giữ nguyên tài khoản có sẵn. Mỗi bên có 13 hồ sơ người dùng, 13 hồ sơ bệnh nhân, 3 chuyên khoa, 3 bác sĩ, 10 ca làm việc, 15 lịch hẹn, 3 bệnh án và 13 thông báo. Mật khẩu, khóa MFA, session, quyền truy cập lâm sàng, hàng đợi xử lý, khóa idempotency và lịch sử migration nằm riêng từng bên.

- Bốn địa chỉ theo vai trò ở `.local-demo/desktop/fixtures.env` đăng nhập được trên cả hai bản bằng `M2_E2E_TEST_PASSWORD`. Chỉ dùng mật khẩu chung cho tài khoản mẫu. Giữ kín file này khi trình bày vì còn có thông tin kết nối.
- Với bốn địa chỉ này, bản Demo dùng `M2_E2E_TEST_TOTP_SECRET` cho Web. Bản Supabase dùng khóa TOTP riêng của từng tài khoản mới trong `.local-demo/supabase/imported-logins.json`. Chọn đúng địa chỉ trong ứng dụng Authenticator. Bệnh nhân không cần MFA.
- Chín tài khoản mới ở bản Demo dùng cùng mật khẩu mẫu, với danh sách và khóa MFA riêng tại `.local-demo/desktop/imported-logins.json`. Năm danh tính Auth cũ trên Supabase giữ nguyên đăng nhập, bốn hồ sơ cũ chưa liên kết Auth vẫn giữ nguyên.
- Bộ mẫu riêng `.local-demo/desktop/samples.json` chỉ được phục hồi vào database demo trống. Cần giữ cả thư mục `.local-demo/desktop/` trên máy này. Những file riêng này không vào Git hoặc image. Máy clone mới không có bộ mẫu này sẽ tự tạo bộ demo mặc định.
- Không có đồng bộ liên tục. Khi demo đang chạy và vẫn chỉ có dữ liệu thử, dùng `node scripts/demo/check-samples.mjs` để so sánh ở chế độ chỉ đọc. Mã thoát 0 khi khớp, 1 khi có khác biệt, 2 khi không kiểm tra được. Lệnh chỉ in số lượng theo bảng.

## Chạy riêng các container

| | Demo cô lập để kiểm thử | Dùng database đã cấu hình |
| --- | --- | --- |
| Khởi động | `npm run demo:up` | `npm run docker:up` |
| Tên project | `hh-demo` | `health-human` |
| Ứng dụng | Web, Gateway và 5 service | Cùng 7 ứng dụng |
| Hạ tầng | PostgreSQL 16 tạm, GoTrue, bộ chuyển đường dẫn Auth | 5 database PostgreSQL và Supabase Auth bên ngoài |
| Cấu hình | `.local-demo/fixtures.env` tự sinh | `.env` tại gốc và CA riêng |
| Ghi dữ liệu | Migration, tài khoản và dữ liệu tổng hợp cục bộ | Worker và người dùng có thể ghi lên database đã cấu hình |
| Khi dừng | Dữ liệu PostgreSQL tạm biến mất | Database ngoài Docker giữ nguyên dữ liệu |

Hai chế độ dùng chung cổng mặc định. Chỉ mở một chế độ tại một thời điểm. **`docker compose up` tại gốc chọn chế độ dùng database đã cấu hình.** Dùng nhóm lệnh `demo:*` khi cần kiểm thử an toàn với dữ liệu tổng hợp.

## A. Demo độc lập

```sh
node --version
docker compose version
docker info --format '{{.ServerVersion}}'
npm ci
npm run demo:up
npm run demo:status
npm run demo:health
```

`demo:up` biên dịch công cụ tạo dữ liệu, tạo bộ credential ngẫu nhiên và xác minh đích kết nối trước khi chạy. Sau khi build image, script khởi động PostgreSQL, tạo năm database và năm tài khoản sở hữu riêng, kiểm tra quyền `CONNECT`, sau đó khởi động GoTrue và chạy migration của từng service. Tài khoản, bác sĩ và ca làm việc được tạo ở lần khởi tạo đầu. Compose chờ lần lượt các service, Gateway và Web sẵn sàng.

- [Web quản lý](http://localhost:5174/auth) dùng trình duyệt trên máy chủ.
- [Gateway health](http://127.0.0.1:8080/health) chỉ báo tiến trình Gateway còn hoạt động. [Swagger Gateway](http://127.0.0.1:8080/docs/) mô tả các endpoint do Gateway sở hữu.
- `npm run demo:health` kiểm tra bảy ứng dụng, đo thời gian một lần gọi từ Gateway và in số sự kiện outbox, nhắc hẹn theo trạng thái. `npm run demo:openapi` kiểm tra tài liệu của cả sáu backend.
- Cổng 3001–3005 nằm trong Docker. PostgreSQL và bộ chuyển Auth dùng cổng loopback tạm thời do Docker cấp. Chỉ script thử nghiệm sử dụng trực tiếp hai cổng này.
- [Kịch bản trình diễn](demo-scenarios.md) hướng dẫn test có ghi dữ liệu. [Rà soát database](database-audit-report.md) là bước riêng, tùy chọn.

```sh
npm run demo:down
```

Lệnh trên gỡ container và mạng `hh-demo`, xóa manifest `identities.json`. File credential riêng vẫn nằm trong `.local-demo/` để dùng lại khi mở lần sau. PostgreSQL dùng `tmpfs` nên dừng hoặc khởi động lại chính container database cũng làm mất dữ liệu. Khi PostgreSQL đang chạy, gọi lại `demo:up` giữ lịch đã tạo. Đừng sửa hoặc xóa file fixture khi hệ thống đang chạy.

## B. Flutter trên Android

Flutter chạy ngoài Compose. Cần Flutter SDK có trên PATH hoặc tại `.tools/flutter/bin/flutter`, Android SDK, JDK 17 và thiết bị. Các lệnh dưới đây dùng Bash.

```sh
scripts/flutter-patient.sh devices
scripts/flutter-patient.sh run --device emulator-5554
```

Thay `emulator-5554` bằng ID thật trên máy. Mặc định Android Emulator gọi Gateway qua `http://10.0.2.2:8080`. Nếu dùng điện thoại Android qua USB, có thể dùng `adb reverse tcp:8080 tcp:8080` và đặt `PATIENT_APP_API_BASE_URL=http://127.0.0.1:8080` trước lệnh chạy. Không cần mở database hay cổng service ra LAN. Đã kiểm chứng trên máy ảo API 35.

## C. Kết nối các database hiện có

Chỉ dùng chế độ này sau khi rà schema và xác định có thể cho các worker hoạt động. Nếu mục tiêu chỉ là kiểm tra kết nối và metadata, giữ demo đang chạy và dùng `npm run db:audit`. Không khởi động stack thật cho thao tác đó.

1. Nếu chưa có `.env`, sao chép [.env.example](../.env.example) vào `.env` tại gốc, giữ file hiện có nếu đã cấu hình. Điền năm URL riêng, thông tin Auth của User và các token nội bộ theo từng cặp gọi.
2. Đặt CA dạng PEM tại `.local-certs/supabase-ca.crt` hoặc trỏ `CLINIC_DATABASE_CA_FILE` đến file tuyệt đối. Giữ xác minh chứng chỉ TLS. Nếu các project dùng CA khác nhau, cung cấp bundle phù hợp. Tiến trình Node trong container cần đọc được file mount.
3. Chạy `docker compose config --quiet` để kiểm tra biến bắt buộc mà không in giá trị. Lệnh này chưa kiểm tra schema, chứng chỉ hay đăng nhập.
4. Khi đã sẵn sàng cho việc ghi dữ liệu, dừng demo rồi dùng `npm run docker:up`, `npm run docker:status` và `npm run docker:health`. Lệnh khởi động không tự seed hoặc chạy migration lên cloud. Đọc [khác biệt đã biết](database-audit-report.md) trước khi quyết định nâng cấp.
5. `npm run docker:logs` theo dõi phần cuối log và `npm run docker:down` dừng ứng dụng. Không chia sẻ log thô, cấu hình đã nội suy hoặc thông tin kết nối.

File [compose.yaml](../compose.yaml) nạp [cấu hình ứng dụng](../infrastructure/compose/docker-compose.yml). `NEXT_PUBLIC_API_BASE_URL` được gắn vào Web lúc build. Nếu đổi cổng, đồng bộ URL trình duyệt, CORS, địa chỉ Gateway và cấu hình Android rồi build lại Web.

## Xử lý sự cố

| Biểu hiện | Kiểm tra |
| --- | --- |
| Lỗi `include` hoặc `!reset` | Xem `docker compose version` và dùng plugin có hỗ trợ hai cú pháp trên |
| Cổng 5174 hoặc 8080 bận | Xem `docker compose ls` và tiến trình đang giữ cổng. Dừng đúng stack mình vừa chạy |
| `/health` trả 200 nhưng luồng nghiệp vụ lỗi | Xem `demo:status`, `demo:health` và trạng thái từng service trên trang ADMIN |
| Lỗi xác minh TOTP sau lượt test | Chờ sang chu kỳ 30 giây tiếp theo, kiểm tra giờ máy, dùng đúng secret của lần tạo fixture |
| Trình bày lại sau khi dừng Docker | Dùng `demo:up`. Nếu container tạm đã mất dữ liệu và trạng thái không nhất quán, chạy `demo:down` rồi `demo:up` sau khi chấp nhận mất dữ liệu demo |
