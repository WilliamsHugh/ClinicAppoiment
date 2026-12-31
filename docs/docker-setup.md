# Chạy Health&Human bằng Docker

Chạy các lệnh từ thư mục gốc. Đã kiểm tra trên Linux với Node.js 22.23.2, npm 10.9.8 và Docker Compose 5.3.1. Dùng plugin Compose hỗ trợ `include` và `!reset`. Lần đầu cần Internet để tải package và image.

## Khởi động trên Windows

Dùng **PowerShell của Windows 10/11 x64** tại thư mục có `package.json`. Cần [Git, Flutter và JDK 17](android-setup.md#windows-10-hoặc-11-x64), [Node.js 22.13+](https://nodejs.org/) và [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) dùng Linux containers. Hoàn tất màn hình thiết lập Docker Desktop lần đầu. Cần Internet và dung lượng trống để tải SDK, ảnh Android, Gradle và các image Docker. Có thể bỏ qua bước cài Android Studio khi dùng lệnh tự động.

| Dữ liệu | Lệnh chạy | Web | Gateway từ Android | Lệnh dừng |
| --- | --- | --- | --- | --- |
| Demo cục bộ | `npm.cmd run start:demo` | [15174](http://localhost:15174/auth) | `10.0.2.2:18080` | `npm.cmd run stop:demo` |
| Supabase thật | `npm.cmd run start:supabase` | [25174](http://localhost:25174/auth) | `10.0.2.2:28080` | `npm.cmd run stop:supabase` |

**Chọn Demo khi thử trên máy mới.** Script tự chạy `npm ci` nếu thiếu thư mục `node_modules`. Xem [mật khẩu và MFA của bộ mẫu](#bộ-mẫu-phân-công-theo-khoa). Supabase cần [cấu hình và chứng chỉ](#c-kết-nối-các-database-hiện-có) trước khi chạy. Các thao tác và worker của bản này dùng dữ liệu thật. Tránh mở nhiều bộ worker cùng kết nối tới các database đó.

Mỗi lần chạy, script kiểm tra Docker Desktop và khởi động nếu cần, [chuẩn bị Android](android-setup.md#tự-cài-máy-ảo-trên-windows), build hoặc dùng lại APK. Sau khi container và Gateway sẵn sàng, script mở trình duyệt, khởi động máy ảo, cài app rồi kiểm tra kết nối từ Android. Chờ đến dòng `Ready`. Hai bản có tên app, cổng và phiên đăng nhập riêng.

- **Nhiều máy ảo** · Mở sẵn đúng một máy hoặc đặt `$env:HH_AVD = 'Pixel_API_35'` theo tên thực tế rồi chạy lại. Bỏ lựa chọn bằng `Remove-Item Env:HH_AVD`.
- **Cần build lại backend hoặc web** · Đặt `$env:HH_REBUILD = '1'`, chạy lại lệnh đã chọn, sau đó dùng `Remove-Item Env:HH_REBUILD`. Nếu đổi dependency, chạy `npm.cmd ci` trước.
- **Không mở được Docker** · Kiểm tra `docker info` và `docker compose version`. Nếu thấy Windows containers, chuyển Docker Desktop sang Linux containers. Để xem trạng thái chạy `docker compose -p hh-show ps` hoặc `docker compose -p hh-supabase ps`.
- **Android không khởi động** · [Kiểm tra ảo hóa, ADB và SDK](android-setup.md#khi-không-thấy-máy-ảo). Nếu build lỗi, chạy `flutter doctor -v` rồi kiểm tra JDK và giấy phép.
- **Dừng** · Lệnh dừng gỡ các container của đúng bản đã chọn. **Các thay đổi trong PostgreSQL tạm của Demo sẽ mất.** Dữ liệu trên Supabase được giữ nguyên. Đóng tab trình duyệt và cửa sổ máy ảo khi dùng xong.

Trên macOS hoặc khi cần hot reload, [mở web và chạy Flutter thủ công](../apps/patient-app/README.md#chạy-flutter-với-hot-reload).

## Demo trên desktop Linux

Mở Docker Desktop hoặc Docker Engine. Chuẩn bị Git, Node.js 22, npm, Flutter, Android SDK, JDK 17, một máy ảo Android và `xdg-open`. Chạy `npm ci` một lần sau khi clone. Dùng Docker Compose có hỗ trợ [provider](https://docs.docker.com/compose/how-tos/provider-services/), đã kiểm tra với 5.3.1. Từ thư mục gốc chạy

```sh
docker compose -f compose.demo.yaml create
```

Compose gọi [script trên máy](../scripts/demo/present.mjs) ở bước `create`. Script chuẩn bị APK riêng, khởi động 10 container của `hh-show` nếu cần, kiểm tra các ứng dụng, mở [Web quản lý](http://localhost:15174/auth) rồi cài và mở app trên Android Emulator. Nếu chưa mở máy ảo, script chọn AVD duy nhất. Nếu đã tạo nhiều AVD, mở trước một máy hoặc đặt `HH_AVD=Pixel_API_35` trước lệnh. Trình duyệt và Android chạy trên máy Linux. Không cần cắm điện thoại.

Web dùng Gateway cổng 18080. Android dùng `10.0.2.2:18080` và package `com.clinic.patient_app.demo` riêng. Xem [bộ mẫu phân khoa](#bộ-mẫu-phân-công-theo-khoa) trước khi chia sẻ màn hình. Xem [đăng nhập trên Web](../apps/clinic-management-web/README.md#đăng-nhập-trên-máy-trình-diễn) và [đăng nhập trên Android](../apps/patient-app/README.md#mở-nhanh-trên-linux). Các lệnh kiểm thử tự động ở phần A dùng môi trường khác.

Chạy lại cùng lệnh để mở lại hai giao diện. Khi mã Flutter thay đổi, script build lại APK. Để ép build sau khi nâng SDK, xóa riêng `.local-demo/desktop/patient.apk.sha256`. Khi thay đổi backend hoặc Web, chạy `HH_DESKTOP_DEMO=1 npm run demo:up` để build lại image. Để chạy riêng Flutter khi sửa mã, xem [hướng dẫn hot reload](../apps/patient-app/README.md#chạy-flutter-với-hot-reload). Dùng các lệnh dưới đây khi cần xem trạng thái.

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

### Bộ mẫu phân công theo khoa

Trên máy trình diễn, hai bản được khởi tạo với 12 tài khoản, 2 khoa, 4 bác sĩ, 56 ca làm việc, một khoảng nghỉ, 11 lịch hẹn ở cả 6 trạng thái, 3 bệnh án và 18 thông báo. Phiên đăng nhập, xác minh MFA và các quyền truy cập lâm sàng phát sinh khi sử dụng. Hai môi trường có danh tính Auth và khóa MFA riêng. Thay đổi sau khi khởi tạo chỉ có hiệu lực trên bản đang dùng.

| Email | Vai trò và phạm vi |
| --- | --- |
| `admin@hh-demo.test` | Quản trị viên xem toàn bộ lịch và phân công nhân viên |
| `staff1@hh-demo.test` | Nội tổng quát, BS. Lê Thanh Bình |
| `staff2@hh-demo.test` | Nội tổng quát, BS. Vũ Phương Mai |
| `staff3@hh-demo.test` | Tim mạch, BS. Trịnh Quốc Việt |
| `doctor1@hh-demo.test` đến `doctor4@hh-demo.test` | Ba bác sĩ theo thứ tự trên và BS. Lý Minh Châu thuộc Nội tổng quát |
| `patient1@hh-demo.test` đến `patient4@hh-demo.test` | Bệnh nhân đăng nhập Flutter, không cần MFA |

**Đăng nhập.** Mật khẩu mẫu trên máy trình diễn nằm tại trường `password` của `.local-demo/desktop/reception.json`. Dùng `totpSecret` theo đúng email và môi trường trong `.local-demo/desktop/reception-logins.json` hoặc `.local-demo/supabase/reception-logins.json`. Nhập khóa vào Authenticator với TOTP 6 chữ số, SHA-1, chu kỳ 30 giây. Giữ các file này ngoài Git và màn hình trình chiếu. Mật khẩu chung chỉ dành cho bộ dữ liệu thử.

**Demo phân quyền.** Mở hai hồ sơ trình duyệt cho staff1 và staff2. Đặt lịch với BS. Lê Thanh Bình trên Flutter. Chỉ staff1 nhận thông báo tiếp đón. Đặt với BS. Lý Minh Châu để cả hai cùng nhận. Staff3 chỉ thấy lịch Tim mạch. Sau khi một người xác nhận rồi check-in, quan sát tab lịch hoặc phiếu khám đang mở trên Flutter. App kiểm tra lại sau mỗi 15 giây khi đang hiển thị. Web kiểm tra số thông báo chưa đọc mỗi 15 giây, sau khi worker chuyển sự kiện.

**Mật khẩu cố định trên Docker Demo.** Trình khởi động `hh-show` đọc trường `password` từ `.local-demo/desktop/reception.json` trên máy này. Khi có trường này, cả 12 tài khoản mẫu dùng chung mật khẩu khi khởi tạo. Script không tạo thêm mật khẩu đăng nhập trong `fixtures.env`. Giữ file riêng tư và ngoài Git. Sửa file không đổi mật khẩu của tài khoản đã tồn tại trong Auth.

**Khôi phục.** Database demo dùng bộ nhớ tạm. Khi tạo lại database, trình khởi động nạp trường `data` đã lưu trong `reception.json` hoặc tạo dữ liệu theo ngày khởi động nếu thiếu trường này. Máy chưa cấu hình mật khẩu riêng dùng giá trị tự sinh `M2_E2E_TEST_PASSWORD` trong `.local-demo/desktop/fixtures.env`. Nếu có bản lưu cũ `samples.json` và thiếu `reception.json`, hệ thống giữ đường khôi phục cũ, admin cần phân khoa cho STAFF sau khi đăng nhập. Môi trường kiểm thử `hh-demo` cổng 8080 vẫn dùng bộ bốn tài khoản riêng.

Để đối chiếu các bảng nghiệp vụ gồm phân công khi cả hai bản đang chạy, dùng `node scripts/demo/check-samples.mjs`. Lệnh chỉ đọc, in số lượng và trả mã 0 nếu khớp, 1 nếu khác, 2 nếu không kiểm tra được. Không so sánh bí mật, phiên đăng nhập, hàng đợi đang xử lý hoặc mã xác thực.

### TOTP đăng nhập khi kiểm thử

**Docker Demo trên máy cá nhân (`hh-show`).** Để tự xác minh TOTP khi đăng nhập tại [Web Demo](http://localhost:15174/auth), đặt trường `autoVerifyLoginTotp` thành `true` trong `.local-demo/desktop/reception.json`. Trình khởi động chỉ áp dụng `docker-compose.desktop-login.yml` sau khi đã tạo `reception-logins.json`. User Service cần đủ 8 tài khoản web, đúng Auth và database của bản demo. Chế độ này không tự hết hạn. ADMIN có thể chọn **Bật lại TOTP đăng nhập** trong [Tài khoản](http://localhost:15174/users) cho đến khi User Service khởi động lại. Để luôn yêu cầu nhập mã sau khi khởi động lại, đặt `autoVerifyLoginTotp` thành `false` rồi áp dụng lại cấu hình bằng `HH_DESKTOP_DEMO=1 npm run demo:up` trên Linux.

**Supabase trên desktop (`hh-supabase`).** Bản này luôn yêu cầu nhập mã khi khởi động. Trình khởi động ghép `docker-compose.sample-login.yml` nếu có `.local-demo/supabase/reception-logins.json` và chỉ gắn file cho User Service ở chế độ đọc. Khi có đủ 8 tài khoản web mẫu, ADMIN có thể vào [Web Supabase → Tài khoản](http://localhost:25174/users), chọn **Tạm tắt TOTP đăng nhập**, nhập mã mới và chọn **Tạm tắt trong 2 giờ**. Web hiển thị thời điểm tự bật lại theo giờ Việt Nam. Chọn **Bật lại TOTP đăng nhập** hoặc khởi động lại User Service để kết thúc sớm. Phiên đã mở giữ nguyên hạn. Bản này ghi dữ liệu vào Supabase.

Chỉ dùng trên máy kiểm thử và giữ cổng ở loopback. Trong thời gian tự xác minh, ai truy cập được web và biết mật khẩu mẫu đều có thể đăng nhập các tài khoản mẫu, kể cả ADMIN. User Service vẫn xác minh mã riêng của từng tài khoản. Nếu đăng nhập lại cùng tài khoản trong cùng chu kỳ 30 giây, hãy chờ chu kỳ mới rồi đăng nhập lại. Khôi phục mật khẩu, mở khóa và thay đổi quyền vẫn cần nhập mã.

## Chạy Supabase khi mở Flutter thủ công

Trên PowerShell, Bash hoặc Zsh, mở terminal ở gốc repo với Node.js 22 và Docker đang chạy. Hoàn tất các bước 1–3 ở [phần C](#c-kết-nối-các-database-hiện-có). Tránh chạy đồng thời các worker trỏ tới cùng database trên nhiều máy. **Bản này dùng dữ liệu thật**, kể cả khi worker thực hiện tác vụ nền.

Lệnh dưới đây gọi cùng [mã kiểm tra cấu hình và khởi động](../scripts/demo/supabase.mjs) với bản Linux. Lệnh kiểm tra năm đích Supabase và các file CA trước khi mở project `hh-supabase`.

```sh
node --input-type=module -e "import { init, start } from './scripts/demo/supabase.mjs'; try { init(); start(console.log) } catch { console.error('Check .env, certificates and Docker'); process.exitCode = 1 }"
```

Kiểm tra [Gateway 28080](http://127.0.0.1:28080/health), mở [Web 25174](http://localhost:25174/auth) rồi [chọn thiết bị Android](../apps/patient-app/README.md#2-chọn-thiết-bị-android) và chạy bản `supabase`. Để dừng các container mà vẫn giữ dữ liệu trên cloud, chạy từ gốc repo

```sh
node --input-type=module -e "import { compose } from './scripts/demo/supabase.mjs'; compose(['down'])"
```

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

Trên máy mới, [cài Flutter và tạo máy ảo Android](android-setup.md). [README Flutter](../apps/patient-app/README.md) hướng dẫn chọn thiết bị, chạy từ gốc repo hoặc từ `apps/patient-app`, dùng điện thoại USB và xử lý lỗi Gradle.

| Backend đang chạy | Gateway từ Android Emulator | Package Android |
| --- | --- | --- |
| Demo trên desktop (`hh-show`) | `http://10.0.2.2:18080` | `com.clinic.patient_app.demo` |
| Supabase trên desktop (`hh-supabase`) | `http://10.0.2.2:28080` | `com.clinic.patient_app.supabase` |
| Demo kiểm thử ở phần A (`hh-demo`) | `http://10.0.2.2:8080` | `com.clinic.patient_app` |

Với môi trường kiểm thử ở phần A, chạy từ gốc repo trong Bash/Zsh và thay `emulator-5554` bằng ID do lệnh đầu tiên trả về. Trên Windows, mở PowerShell mới tại `apps/patient-app`, chạy `flutter pub get`, `flutter devices` rồi `flutter run -d emulator-5554` với ID tương ứng.

```sh
scripts/flutter-patient.sh devices
PATIENT_APP_API_BASE_URL=http://10.0.2.2:8080 npm run dev:patient -- --device emulator-5554
```

## C. Kết nối các database hiện có

Chỉ dùng chế độ này sau khi rà schema và xác định có thể cho các worker hoạt động. Nếu mục tiêu chỉ là kiểm tra kết nối và metadata, giữ demo đang chạy và dùng `npm run db:audit`. Không khởi động stack thật cho thao tác đó.

1. Nếu chưa có `.env`, sao chép [.env.example](../.env.example) vào `.env` tại gốc, giữ file hiện có nếu đã cấu hình. Điền năm URL riêng, thông tin Auth của User và các token nội bộ theo từng cặp gọi.
2. Đặt CA dạng PEM tại `.local-certs/supabase-ca.crt` hoặc trỏ `CLINIC_DATABASE_CA_FILE` đến file tuyệt đối. Giữ xác minh chứng chỉ TLS. Nếu các project dùng CA khác nhau, cung cấp bundle phù hợp. Tiến trình Node trong container cần đọc được file mount.
3. Chạy `docker compose config --quiet` để kiểm tra biến bắt buộc mà không in giá trị. Lệnh này chưa kiểm tra schema, chứng chỉ hay đăng nhập.
4. Để mở cả Web và Flutter, chọn [Supabase trên desktop Linux](#supabase-trên-desktop-linux) hoặc [khởi động thủ công](#chạy-supabase-khi-mở-flutter-thủ-công). Bản Demo `hh-show` có thể tiếp tục chạy. Hai bản dùng cổng khác nhau.
5. Nếu chỉ cần project `health-human` trên cổng mặc định, kiểm tra cổng 5174 và 8080 đang trống và dừng `hh-supabase` trước để tránh trùng worker. Dùng `npm run docker:up`, `npm run docker:status` và `npm run docker:health`. Lệnh khởi động không tự seed hoặc chạy migration lên cloud. Đọc [khác biệt đã biết](database-audit-report.md) trước khi quyết định nâng cấp.
6. `npm run docker:logs` theo dõi phần cuối log và `npm run docker:down` dừng ứng dụng. Không chia sẻ log thô, cấu hình đã nội suy hoặc thông tin kết nối.

File [compose.yaml](../compose.yaml) nạp [cấu hình ứng dụng](../infrastructure/compose/docker-compose.yml). `NEXT_PUBLIC_API_BASE_URL` được gắn vào Web lúc build. Nếu đổi cổng, đồng bộ URL trình duyệt, CORS, địa chỉ Gateway và cấu hình Android rồi build lại Web.

## Xử lý sự cố

| Biểu hiện | Kiểm tra |
| --- | --- |
| Lỗi `include` hoặc `!reset` | Xem `docker compose version` và dùng plugin có hỗ trợ hai cú pháp trên |
| Cổng Web hoặc Gateway bận | Xem `docker compose ls` và tiến trình đang giữ cổng. Dừng đúng stack mình vừa chạy |
| `/health` trả 200 nhưng luồng nghiệp vụ lỗi | Xem `docker compose -p hh-show ps` hoặc `docker compose -p hh-supabase ps` theo bản đang chạy. Với `hh-demo`, dùng `npm run demo:health` |
| Lỗi xác minh TOTP sau lượt test | Chờ sang chu kỳ 30 giây tiếp theo, kiểm tra giờ máy, dùng đúng secret của lần tạo fixture |
| Mở lại sau khi dừng Docker | Chạy lại lệnh `create` của đúng bản desktop. Chỉ dùng `npm run demo:up` cho môi trường kiểm thử `hh-demo` |
