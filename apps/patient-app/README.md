# Health&Human · Flutter Android cho bệnh nhân

Ứng dụng dành cho tài khoản **PATIENT**. Bác sĩ, nhân viên và quản trị viên dùng [Web quản lý](../clinic-management-web/README.md). Flutter chỉ gọi API Gateway. Không đặt khóa Supabase, URL database hay token nội bộ trong app.

**Windows x64 chưa có máy ảo** · Từ gốc repo chạy `npm.cmd run start:demo` để [tự cài máy ảo](../../docs/android-setup.md#tự-cài-máy-ảo-trên-windows) và mở cả app lẫn web. Với [Supabase thật](../../docs/docker-setup.md#khởi-động-trên-windows), dùng `npm.cmd run start:supabase`.

**Cài thủ công** · Làm theo [hướng dẫn cài Flutter, Android Studio và Android Emulator trên Windows, Linux, macOS](../../docs/android-setup.md). Nếu đã có SDK, [tải ảnh Android và tạo máy ảo đầu tiên](../../docs/android-setup.md#4-tạo-máy-ảo-đầu-tiên).

| Bạn đang dùng | Bắt đầu ở đâu |
| --- | --- |
| Windows PowerShell cần hot reload | [Mở backend và web](#1-khởi-động-backend-và-web) → [chọn máy](#2-chọn-thiết-bị-android) → [chạy Flutter trên Windows](#3-windows-powershell) |
| macOS hoặc Linux | [Khởi động và chọn thiết bị](#chạy-flutter-với-hot-reload) → [chạy bằng Bash hoặc Zsh](#3-linux-và-macos) |
| Linux muốn mở cả hai giao diện bằng Compose | [Mở nhanh](#mở-nhanh-trên-linux) |
| Điện thoại thật | [Kết nối qua USB](#điện-thoại-android-qua-usb) |
| Không thấy Android | [Sửa lỗi máy ảo](../../docs/android-setup.md#khi-không-thấy-máy-ảo) · [Lỗi build và kết nối](#xử-lý-lỗi-thường-gặp) |

## Mở nhanh trên Linux

Từ **thư mục gốc của repo**, mở Docker Desktop hoặc Docker Engine. Sau khi clone, chạy `npm ci` một lần với Node.js 22. Cần Git, Docker Compose hỗ trợ provider, `xdg-open`, Flutter SDK, Android SDK, JDK 17 và một máy ảo Android (AVD).

Chọn **một** lệnh theo dữ liệu muốn dùng. Compose khởi động các container, mở trình duyệt rồi cài và mở APK trên máy ảo. Nếu chỉ có một AVD, script có thể tự khởi động máy đó.

| Môi trường | Lệnh từ gốc repo | App trên Android | Gateway từ máy ảo |
| --- | --- | --- | --- |
| Demo cục bộ | `docker compose -f compose.demo.yaml create` | Health&Human Demo | `http://10.0.2.2:18080` |
| Supabase thật | `docker compose -f compose.supabase.yaml create` | Health&Human Supabase | `http://10.0.2.2:28080` |

Bản Supabase cần [cấu hình backend và chứng chỉ CA](../../docs/docker-setup.md#c-kết-nối-các-database-hiện-có). **Đặt, đổi hoặc hủy lịch ở bản này sẽ ghi lên Supabase.** Hai app có bộ nhớ phiên riêng. Dữ liệu mẫu được khởi tạo cùng lúc trên máy trình diễn.

Xem [đăng nhập](#đăng-nhập) và [cách dừng từng bản trên Linux](../../README.md#kiểm-tra-và-dừng).

## Chạy Flutter với hot reload

Dùng cách này trên Windows, macOS hoặc Linux. Nếu Gateway đã chạy đúng cổng, chuyển tới bước 2. Để dùng hot reload, mở web bằng liên kết và chạy Flutter trong terminal.

### 1. Khởi động backend và web

Mở Docker Desktop với Linux containers hoặc Docker Engine. Dùng Node.js 22 và một terminal tại **gốc repo** (nơi có `package.json`). Chọn một môi trường. Để thử trên máy mới, chọn **Demo**. Chỉ cần chạy lệnh `ci` sau khi clone hoặc khi thay đổi dependency.

**Demo trên Windows PowerShell**

```powershell
npm.cmd ci
$env:HH_DESKTOP_DEMO = '1'
npm.cmd run demo:up
npm.cmd run demo:health
```

**Demo trên Linux hoặc macOS**

```sh
npm ci
HH_DESKTOP_DEMO=1 npm run demo:up
HH_DESKTOP_DEMO=1 npm run demo:health
```

Kiểm tra [Gateway Demo](http://127.0.0.1:18080/health) rồi mở [Web quản lý](http://localhost:15174/auth). Khi trình diễn xong, dừng bằng `npm.cmd run demo:down` trong **cùng cửa sổ PowerShell có `HH_DESKTOP_DEMO=1`** hoặc `HH_DESKTOP_DEMO=1 npm run demo:down` trên Bash/Zsh. **Dừng sẽ mất thay đổi trong database tạm.** Đóng cửa sổ PowerShell này trước khi chuyển sang môi trường kiểm thử 8080.

**Supabase** · Nếu muốn dùng dữ liệu trên cloud, làm theo [cách mở backend Supabase riêng](../../docs/docker-setup.md#chạy-supabase-khi-mở-flutter-thủ-công). Kiểm tra [Gateway Supabase](http://127.0.0.1:28080/health) và mở [Web quản lý](http://localhost:25174/auth). Các thao tác có thể thay đổi dữ liệu thật.

### 2. Chọn thiết bị Android

Mở terminal thứ hai ở gốc repo. Các lệnh ở bước 2 dùng chung cho PowerShell, Bash và Zsh. Nếu chưa gọi được `flutter` hoặc thiếu Android SDK, xem [cài đặt theo hệ điều hành](../../docs/android-setup.md).

```sh
flutter doctor -v
flutter emulators
flutter devices
```

Nếu `flutter emulators` trống, [tạo AVD trong Android Studio](../../docs/android-setup.md#4-tạo-máy-ảo-đầu-tiên). Nếu đã có AVD nhưng chưa mở, thay `Pixel_API_35` bằng ID từ `flutter emulators`. Sau lệnh đầu, đợi màn hình chính Android xuất hiện rồi chạy lệnh thứ hai.

```sh
flutter emulators --launch Pixel_API_35
flutter devices
```

Dùng **ID thiết bị** từ `flutter devices` thay cho `emulator-5554` trong các lệnh bên dưới. Với Compose, chỉ để một máy ảo chạy. Nếu có nhiều AVD và chưa mở máy nào, có thể chọn bằng `HH_AVD=Pixel_API_35 docker compose -f compose.demo.yaml create`.

### 3. Windows PowerShell

Script `npm run dev:patient` gọi file `.sh`. Trên PowerShell, gọi Flutter trực tiếp. Từ gốc repo, vào thư mục app một lần.

```powershell
Set-Location apps\patient-app
flutter pub get
```

Chọn **một** trong hai khối bên dưới. Biến môi trường chỉ áp dụng cho cửa sổ hiện tại.

```powershell
# Demo
$env:ORG_GRADLE_PROJECT_hhDesktopVariant = 'demo'
flutter run -d emulator-5554 --dart-define=API_BASE_URL=http://10.0.2.2:18080
```

```powershell
# Supabase
$env:ORG_GRADLE_PROJECT_hhDesktopVariant = 'supabase'
flutter run -d emulator-5554 --dart-define=API_BASE_URL=http://10.0.2.2:28080
```

Để trở về package mặc định, mở cửa sổ mới hoặc chạy `Remove-Item Env:ORG_GRADLE_PROJECT_hhDesktopVariant -ErrorAction SilentlyContinue`.

### 3. Linux và macOS

Từ gốc repo, chạy bằng npm trong Bash hoặc Zsh.

**Demo cục bộ** dùng cổng 18080.

```sh
ORG_GRADLE_PROJECT_hhDesktopVariant=demo \
PATIENT_APP_API_BASE_URL=http://10.0.2.2:18080 \
npm run dev:patient -- --device emulator-5554
```

**Supabase thật** dùng cổng 28080. Khởi động bản Supabase trước nếu chưa chạy.

```sh
ORG_GRADLE_PROJECT_hhDesktopVariant=supabase \
PATIENT_APP_API_BASE_URL=http://10.0.2.2:28080 \
npm run dev:patient -- --device emulator-5554
```

Biến `ORG_GRADLE_PROJECT_hhDesktopVariant` chọn package Android. `PATIENT_APP_API_BASE_URL` chọn Gateway. Giữ đúng cặp để tránh gửi phiên đăng nhập của môi trường này sang môi trường kia. Script npm ưu tiên biến đã đặt trong terminal rồi mới đọc `.env` ở gốc.

### Hoặc chạy trực tiếp từ apps/patient-app

Từ gốc repo, vào thư mục chứa `pubspec.yaml` và tải các gói Flutter.

```sh
cd apps/patient-app
flutter pub get
```

Chọn một trong hai lệnh dưới đây. Khi gọi Flutter trực tiếp, truyền `API_BASE_URL` qua `--dart-define`. App không tự đọc file `.env`.

```sh
# Demo
ORG_GRADLE_PROJECT_hhDesktopVariant=demo \
flutter run -d emulator-5554 --dart-define=API_BASE_URL=http://10.0.2.2:18080
```

```sh
# Supabase
ORG_GRADLE_PROJECT_hhDesktopVariant=supabase \
flutter run -d emulator-5554 --dart-define=API_BASE_URL=http://10.0.2.2:28080
```

## Đăng nhập

Trên máy trình diễn, dùng `patient1@hh-demo.test` đến `patient4@hh-demo.test`. Xem [mật khẩu và tài khoản mẫu](../../docs/docker-setup.md#bộ-mẫu-phân-công-theo-khoa). Bệnh nhân không cần TOTP. Tab lịch và phiếu khám đang mở tự tải lại sau mỗi 15 giây và khi trở về từ nền. Có thể kéo xuống để làm mới danh sách ngay.


Trong terminal đang chạy Flutter trên mọi hệ điều hành, nhấn `r` để hot reload, `R` để hot restart và `q` để thoát. Khi đổi cổng hoặc package, thoát rồi chạy lại lệnh tương ứng.

## Điện thoại Android qua USB

Bật USB debugging trong Developer options và xác nhận quyền trên điện thoại. Ví dụ sau dùng bản Demo đang chạy trên cổng 18080. Từ gốc repo, thay `DEVICE_ID` bằng ID điện thoại trong `adb devices`.

**Windows PowerShell**

```powershell
adb devices
adb -s DEVICE_ID reverse tcp:18080 tcp:18080
Set-Location apps\patient-app
flutter pub get
$env:ORG_GRADLE_PROJECT_hhDesktopVariant = 'demo'
flutter run -d DEVICE_ID --dart-define=API_BASE_URL=http://127.0.0.1:18080
```

**Linux và macOS**

```sh
adb devices
adb -s DEVICE_ID reverse tcp:18080 tcp:18080
ORG_GRADLE_PROJECT_hhDesktopVariant=demo \
PATIENT_APP_API_BASE_URL=http://127.0.0.1:18080 \
npm run dev:patient -- --device DEVICE_ID
```

Để chạy bản Supabase, đổi `demo` thành `supabase` và thay mọi `18080` trong các lệnh trên bằng `28080`. Địa chỉ `10.0.2.2` dành cho Android Emulator.

## Môi trường kiểm thử mặc định

Lệnh `npm run demo:up` ở gốc repo khi không đặt `HH_DESKTOP_DEMO` tạo môi trường `hh-demo` riêng với Gateway 8080, web 5174 và tài khoản trong `.local-demo/fixtures.env`. Dùng terminal mới để không giữ biến chọn package. Trên Bash/Zsh, chạy bản Android mặc định `com.clinic.patient_app` từ gốc repo.

```sh
PATIENT_APP_API_BASE_URL=http://10.0.2.2:8080 npm run dev:patient -- --device emulator-5554
```

Trong `apps/patient-app`, lệnh tương đương là `flutter run -d emulator-5554`. Khi không truyền `API_BASE_URL`, Flutter mặc định dùng `http://10.0.2.2:8080`.

## Xử lý lỗi thường gặp

| Triệu chứng | Cách kiểm tra |
| --- | --- |
| `No devices found`, chỉ thấy Chrome, không có AVD hoặc `offline` | [Kiểm tra SDK, ADB, máy ảo và tăng tốc](../../docs/android-setup.md#khi-không-thấy-máy-ảo). |
| PowerShell báo không chạy được `npm.ps1` hoặc không hiểu `VAR=value` | Dùng `npm.cmd` và cú pháp `$env:VAR = 'value'` ở [bước 1](#1-khởi-động-backend-và-web). |
| `No pubspec.yaml file found` | Chạy Flutter trong `apps/patient-app` hoặc dùng script npm từ gốc. |
| `Select a concrete Flutter device ID` | Kiểm tra `flutter devices`. Giữ dấu `--` trước `--device` hoặc đặt `FLUTTER_DEVICE_ID`. |
| Gradle báo `JAVA_COMPILER`, thiếu `javac` hoặc chỉ build được khi chạy bằng npm | [Chọn lại JDK 17 trong terminal chạy Flutter](../../docs/android-setup.md#gradle-báo-thiếu-java_compiler). Script npm tự tìm JDK ở một số thư mục trên Linux. Kiểm tra Java mà Flutter đang dùng với `flutter doctor -v`. |
| Lỗi Android SDK hoặc giấy phép | [Kiểm tra SDK Location, cài Command-line Tools và chấp nhận giấy phép](../../docs/android-setup.md#3-kết-nối-flutter-với-android-sdk). |
| Gradle báo `immutable workspace` thiếu metadata | Dừng build, chuyển riêng thư mục cache mà Gradle nêu trong lỗi sang chỗ dự phòng rồi build lại. |
| App mở được nhưng đăng nhập lỗi | Kiểm tra [Gateway Demo](http://127.0.0.1:18080/health) hoặc [Gateway Supabase](http://127.0.0.1:28080/health) trên máy tính. Đối chiếu tên app, cổng, tài khoản và trạng thái User Service. |

## Kiểm tra và build APK

Từ `apps/patient-app`, chạy `flutter analyze` và `flutter test`. Để build bản Demo trên PowerShell, dùng

```powershell
$env:ORG_GRADLE_PROJECT_hhDesktopVariant = 'demo'
flutter build apk --debug --dart-define=API_BASE_URL=http://10.0.2.2:18080
```

Trên Bash/Zsh, dùng

```sh
ORG_GRADLE_PROJECT_hhDesktopVariant=demo \
flutter build apk --debug --dart-define=API_BASE_URL=http://10.0.2.2:18080
```

APK được tạo tại `build/app/outputs/flutter-apk/app-debug.apk`. Để chạy bốn ca tích hợp có ghi dữ liệu trên `hh-demo` cổng 8080, dùng `npm run demo:patient` từ gốc sau `npm run demo:up`. Xem [kịch bản kiểm thử](../../docs/demo-scenarios.md).

## Điểm tích hợp

- [main.dart](lib/main.dart) khởi tạo `GatewaySessionProvider`. Đăng nhập và quản lý phiên đi qua Gateway.
- [ClinicApiClient](lib/core/api/clinic_api_client.dart) nhận `TokenProvider` và HTTP transport có thể thay bằng bản giả khi kiểm thử. Client hỗ trợ GET, POST, PATCH, query, idempotency key, hủy request, timeout, request ID, lỗi có cấu trúc và phân trang. Gateway xác định danh tính và vai trò.
- [AppRoutes](lib/app/app_routes.dart) đăng ký các màn hình cho `PATIENT`. Luồng đặt lịch dùng `available-slots` theo ngày tại phòng khám. Lịch làm việc định kỳ và ngày nghỉ thuộc Web quản lý.

| Route | Chức năng |
| --- | --- |
| `/profile` | Hồ sơ bệnh nhân |
| `/doctors` | Chuyên khoa, bác sĩ và khung giờ có thể đặt |
| `/appointments` | Đặt và quản lý lịch hẹn |
| `/records` | Hồ sơ khám và đơn thuốc |
| `/notifications` | Thông báo |
