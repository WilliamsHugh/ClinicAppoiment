# Cài Flutter và Android Emulator trên máy mới

Trên **Windows x64**, bạn có thể [tự cài máy ảo bằng một lệnh](#tự-cài-máy-ảo-trên-windows) sau khi chuẩn bị các công cụ ở mục 1. Nếu đã có thiết bị Android trong `flutter devices`, chuyển đến [chạy app với Gateway](../apps/patient-app/README.md#chạy-flutter-với-hot-reload). Nếu đã cài Android Studio nhưng danh sách máy ảo trống, bắt đầu từ [tải các gói Android](#2-tải-các-gói-android) rồi [tạo máy ảo](#4-tạo-máy-ảo-đầu-tiên).

Cấu hình đã chạy trên Linux gồm Flutter 3.47.3 stable (Dart 3.13.3), JDK 17, Android SDK Platform 36 và máy ảo Android 15 API 35. Dùng cùng bản Flutter trên các máy để giảm chênh lệch khi build. [pubspec.lock](../apps/patient-app/pubspec.lock) hiện cần Dart từ 3.11 đến dưới 4. Flutter SDK đã kèm Dart.

## 1. Cài công cụ

### Windows 10 hoặc 11 x64

1. Cài [Git for Windows](https://git-scm.com/download/win). Dùng **PowerShell trên Windows** cho toàn bộ các bước dưới đây. Giữ Flutter, Android Studio, ADB và máy ảo trong cùng tài khoản Windows. Tránh chạy một phần trong WSL.
2. Tải bản Windows từ [kho Flutter SDK](https://docs.flutter.dev/install/archive). Giải nén vào `C:\dev` sao cho có `C:\dev\flutter\bin\flutter.bat`. Dùng thư mục có quyền ghi, đường dẫn ngắn và không có khoảng trắng. [Hướng dẫn giải nén Flutter](https://docs.flutter.dev/install/manual).
3. Tìm **Edit environment variables for your account** trong Start. Ở **User variables → Path → Edit → New**, thêm `C:\dev\flutter\bin`. Giữ nguyên các mục cũ. Đóng rồi mở lại PowerShell và IDE sau khi đổi biến.
4. Cài [JDK 17](https://adoptium.net/temurin/releases/?version=17) bản JDK. Nếu dùng trình cài đặt MSI, bật tùy chọn đặt `JAVA_HOME` và thêm Java vào `Path`. Nếu đặt thủ công, `JAVA_HOME` trỏ tới thư mục JDK chứa `bin\javac.exe`, thêm `%JAVA_HOME%\bin` vào Path.
5. **Chỉ cần khi cài thủ công** · Tải [Android Studio](https://developer.android.com/studio), chạy file `.exe`, chọn Android Virtual Device nếu được hỏi. Mở Studio, chọn **Standard** trong Setup Wizard, chấp nhận giấy phép và đợi tải xong. Có thể cài bổ sung máy ảo ở bước 4.

Trong PowerShell mới, kiểm tra đúng bản SDK và Java.

```powershell
Get-Command git, flutter, javac
flutter --version
javac -version
```

### Tự cài máy ảo trên Windows

Sau các bước 1–4 ở trên, cài Node.js 22.13+ và Docker Desktop dùng Linux containers. Mở PowerShell tại **gốc repo** rồi chạy

```powershell
npm.cmd run start:demo
```

Để dùng dữ liệu thật, [chuẩn bị Supabase](docker-setup.md#c-kết-nối-các-database-hiện-có) rồi chọn `npm.cmd run start:supabase`. Cả hai lệnh dùng chung bộ công cụ Android trên máy Windows.

1. Script tìm SDK theo thứ tự `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `%LOCALAPPDATA%\Android\Sdk`. Nếu đã cài SDK ở ổ khác, đặt `$env:ANDROID_HOME = 'D:\Android\Sdk'` theo vị trí thực tế trước khi chạy.
2. Nếu cần công cụ mà máy chưa có, script hỏi ý kiến trước khi tải [Android Command-line Tools](https://developer.android.com/studio#command-tools) từ Google và kiểm tra SHA-256 trước khi giải nén. Đọc giấy phép và chỉ nhập `y` nếu đồng ý. [sdkmanager](https://developer.android.com/tools/sdkmanager) có thể hỏi thêm khi cài Platform-Tools, Emulator, Platform 36, Build-Tools 36.0.0 hoặc ảnh Android.
3. Script ưu tiên máy đang chạy, sau đó chọn máy theo `HH_AVD`, máy duy nhất hoặc `HealthHuman_API_35` nếu có. Khi danh sách trống, [avdmanager](https://developer.android.com/tools/avdmanager) tạo `HealthHuman_API_35` với ảnh Android 15 Google APIs x86_64. Máy ảo hiện có được giữ nguyên. Để chạy lại, dùng cùng lệnh.
4. Nếu Android không khởi động, [kiểm tra ảo hóa và Windows Hypervisor Platform](#khi-không-thấy-máy-ảo). Việc bật tính năng Windows có thể cần quyền quản trị và khởi động lại. Script chỉ đặt biến môi trường cho tiến trình đang chạy. Để dùng `adb` hoặc `emulator` ở terminal khác, cấu hình Path như mục 3.

Khi đã thấy `Ready`, bạn có thể bỏ qua các bước cài thủ công bên dưới. Xem [cách dừng, build lại và chọn AVD](docker-setup.md#khởi-động-trên-windows).

### Linux và macOS

1. Cài Git và các công cụ giải nén theo [hướng dẫn Flutter cho hệ điều hành của bạn](https://docs.flutter.dev/install/manual). Trên macOS có thể cài công cụ dòng lệnh bằng `xcode-select --install`.
2. Tải [Flutter SDK](https://docs.flutter.dev/install/archive) đúng hệ điều hành và CPU. Giải nén để có `$HOME/develop/flutter/bin/flutter`. Cài [JDK 17](https://adoptium.net/temurin/releases/?version=17) và đặt `JAVA_HOME` trỏ tới thư mục JDK. Trên macOS có thể dùng `export JAVA_HOME="$(/usr/libexec/java_home -v 17)"`.
3. Cài [Android Studio](https://developer.android.com/studio/install). Trên Linux giải nén rồi chạy `bin/studio.sh` trong thư mục Android Studio. Trên macOS mở `.dmg` và kéo Android Studio vào Applications. Mở Studio và hoàn tất Setup Wizard.
4. Thêm dòng bên dưới vào `~/.bashrc` nếu dùng Bash trên Linux hoặc `~/.zprofile` nếu dùng Zsh trên macOS. Thay đường dẫn nếu đã cài Flutter ở nơi khác. [Cách cấu hình PATH](https://docs.flutter.dev/install/add-to-path).

```sh
export PATH="$HOME/develop/flutter/bin:$PATH"
```

Mở terminal mới, chạy `command -v flutter`, `flutter --version` và `javac -version`. Nếu dùng SDK cục bộ của repo, đường dẫn cần thêm là thư mục `.tools/flutter/bin` bên trong bản clone của bạn.

## 2. Tải các gói Android

Tại màn hình chào của Android Studio, mở **More Actions → SDK Manager**. Nếu đang mở dự án, chọn **Tools → SDK Manager**. Ghi lại **Android SDK Location** để dùng ở bước 3.

1. Trong **SDK Platforms**, chọn **Android 16 (API 36)** để biên dịch với bản Flutter nêu trên.
2. Trong **SDK Tools**, chọn **Android SDK Build-Tools**, **Android SDK Platform-Tools** (chứa `adb`), **Android SDK Command-line Tools (latest)**, **Android Emulator**, **CMake** và **NDK (Side by side)**. Nếu Gradle yêu cầu phiên bản cụ thể, bật **Show Package Details** rồi chọn đúng bản đó.
3. Bấm **Apply → OK**, đồng ý giấy phép và đợi **Finish**. [Danh sách công cụ Android cho Flutter](https://docs.flutter.dev/platform-integration/android/setup).

**Android Emulator** là chương trình chạy máy ảo. **System Image** là hệ điều hành Android sẽ tải ở bước 4. **AVD** là cấu hình một máy ảo dùng ảnh đó. Cài xong SDK Platform vẫn có thể chưa có AVD nào.

## 3. Kết nối Flutter với Android SDK

Dùng đúng **Android SDK Location** ở bước 2. Các đường dẫn dưới đây là ví dụ. Nếu đã có `ANDROID_SDK_ROOT` từ bản cài cũ, kiểm tra để tránh trỏ tới SDK khác với `ANDROID_HOME`. [Biến môi trường Android](https://developer.android.com/tools/variables).

**Windows PowerShell** · Trong User variables, tạo `ANDROID_HOME` với đường dẫn SDK thực tế. Thêm hai thư mục `platform-tools` và `emulator` bên trong SDK vào Path. Ví dụ, có thể dùng `%ANDROID_HOME%\platform-tools` và `%ANDROID_HOME%\emulator`. Mở lại terminal. Để thử ngay trong cửa sổ hiện tại với SDK ở vị trí mặc định, chạy

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\emulator;$env:Path"
Test-Path "$env:ANDROID_HOME\emulator\emulator.exe"
Test-Path "$env:ANDROID_HOME\platform-tools\adb.exe"
flutter config --android-sdk "$env:ANDROID_HOME"
```

Cả hai kiểm tra phải trả về `True`. Nếu có `False`, kiểm tra lại SDK Location và cài gói còn thiếu ở bước 2.

**Linux hoặc macOS** · Thêm các dòng tương ứng vào file cấu hình shell ở bước 1 và chạy trong terminal hiện tại.

```sh
# Linux
export ANDROID_HOME="$HOME/Android/Sdk"
```

```sh
# macOS
export ANDROID_HOME="$HOME/Library/Android/sdk"
```

```sh
# Cả hai
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
flutter config --android-sdk "$ANDROID_HOME"
```

**Mọi hệ điều hành** · Đọc và chấp nhận từng giấy phép bằng `y` khi được hỏi.

```sh
flutter doctor --android-licenses
flutter doctor -v
adb version
emulator -accel-check
```

Kiểm tra mục **Android toolchain** và đường dẫn **Java binary at**. Nếu Gradle báo thiếu trình biên dịch, xem [chọn lại JDK](#gradle-báo-thiếu-java_compiler). Cảnh báo riêng về Visual Studio cho Windows desktop hay Xcode cho iOS không cản build Android.

## 4. Tạo máy ảo đầu tiên

1. Mở Android Studio → **More Actions → Virtual Device Manager**. Nếu đang mở dự án, chọn **View → Tool Windows → Device Manager**.
2. Trong tab **Virtual**, bấm **+ → Create Virtual Device** (hoặc **Create Device**). Chọn **Phone**, chọn một mẫu Pixel, bấm **Next**.
3. Chọn **System Image** Android 15 (API 35), Google APIs. Máy Intel/AMD x64 dùng **x86_64**, Mac Apple Silicon dùng **arm64-v8a**. Nếu chưa cài, bấm biểu tượng tải xuống cạnh ảnh, đồng ý giấy phép và chờ tải xong. Nếu cần, mở danh sách ảnh khác để chọn đúng kiến trúc.
4. Bấm **Next**, đặt tên ví dụ `Pixel_API_35`, để Graphics ở **Automatic**, rồi bấm **Finish**. Bấm nút **▶** cạnh máy vừa tạo. Chờ tới khi Android hiện màn hình chính. [Hướng dẫn Device Manager có hình minh họa](https://developer.android.com/studio/run/managing-avds).
5. Kiểm tra trong PowerShell hoặc terminal.

```sh
emulator -list-avds
flutter emulators
adb devices
flutter devices
```

| Kết quả ví dụ | Mục đích |
| --- | --- |
| `Pixel_API_35` trong `flutter emulators` | ID cấu hình AVD. Những lần sau có thể mở bằng `flutter emulators --launch Pixel_API_35` thay cho nút ▶. |
| `emulator-5554    device` trong `adb devices` | ADB đã kết nối. Nếu còn `offline`, đợi máy khởi động xong rồi kiểm tra lại. |
| `emulator-5554` và `android-x64` hoặc `android-arm64` trong `flutter devices` | ID dùng cho `flutter run -d emulator-5554`. ID có thể đổi giữa các lần chạy. |

Khi đã thấy dòng Android, [mở Web và chạy app bệnh nhân](../apps/patient-app/README.md#chạy-flutter-với-hot-reload). Mỗi máy nên chạy Gateway của chính mình. [Địa chỉ 10.0.2.2 trên Android Emulator](https://developer.android.com/studio/run/emulator-networking) trỏ về máy đang chạy máy ảo. Các cổng Docker của bản demo chỉ lắng nghe trên loopback.

## Khi không thấy máy ảo

| Dấu hiệu | Cách xử lý |
| --- | --- |
| `flutter`, `adb` hoặc `emulator` không được nhận diện | Mở terminal mới. Dùng `where.exe flutter`, `where.exe adb`, `where.exe emulator` trên Windows hoặc `type -a flutter adb emulator` trên Bash/Zsh. So sánh với bước 1 và 3. Nếu có nhiều SDK, ưu tiên bản Android Studio đang dùng. |
| `Unable to locate Android SDK`, `cmdline-tools component is missing` hoặc `sdkmanager not found` | Cài lại đúng gói ở bước 2, trỏ Flutter tới SDK Location rồi chạy lại `flutter doctor --android-licenses`. |
| `emulator -list-avds` trống | Tạo AVD ở bước 4. Nếu Device Manager đã có máy, kiểm tra tài khoản đăng nhập, biến `ANDROID_AVD_HOME` và SDK đang dùng. Trên Windows đừng dùng AVD của WSL. |
| `emulator -list-avds` có máy nhưng `flutter emulators` trống | Kiểm tra đường dẫn SDK trong `flutter doctor -v`, cấu hình lại bằng bước 3. Có thể mở trực tiếp bằng nút ▶ rồi kiểm tra `flutter devices`. |
| `flutter devices` chỉ thấy Chrome hoặc máy tính | Mở AVD, đợi Android khởi động, chạy `adb devices` rồi `flutter devices` lại. Chọn dòng Android khi chạy app. |
| AVD thoát ngay, báo thiếu tăng tốc hoặc chạy rất chậm | Kiểm tra [ảo hóa phần cứng](#kiểm-tra-ảo-hóa), kiến trúc System Image, RAM và dung lượng trống của ổ chứa AVD. |
| Màn hình đen, kẹt logo hoặc `offline` kéo dài | Dừng AVD, mở menu ⋮ của máy trong Device Manager và chọn **Cold Boot**. Nếu còn lỗi đồ họa, thử **Edit → Additional Settings → Graphics → Software**. Tránh **Wipe Data** nếu cần giữ app và phiên đăng nhập. |
| `unauthorized` trên điện thoại | Mở khóa điện thoại, bật USB debugging, xác nhận khóa RSA và thử cáp truyền dữ liệu. Xem [chạy qua USB](../apps/patient-app/README.md#điện-thoại-android-qua-usb). |

Nếu ADB vẫn mất kết nối, đóng phiên debug trước. Hai lệnh đầu sẽ ngắt kết nối ADB của **mọi thiết bị trên máy**, sau đó khởi động lại máy chủ ADB.

```sh
adb kill-server
adb start-server
adb devices
flutter devices
```

Xem [hướng dẫn ADB](https://developer.android.com/tools/adb) và [xử lý lỗi Android Emulator](https://developer.android.com/studio/run/emulator-troubleshooting).

### Kiểm tra ảo hóa

Chạy `emulator -accel-check`. Nếu chương trình báo hypervisor chưa dùng được, kiểm tra theo [hướng dẫn tăng tốc của Android](https://developer.android.com/studio/run/emulator-acceleration).

- **Windows x64** · Mở **Task Manager → Performance → CPU**. Nếu **Virtualization** là **Disabled**, bật Intel VT-x hoặc AMD-V/SVM trong BIOS/UEFI theo hướng dẫn của nhà sản xuất. Trong Start tìm **Turn Windows features on or off**, bật **Windows Hypervisor Platform**, bấm OK và khởi động lại. Kiểm tra lại kết quả WHPX.
- **Linux** · Kiểm tra `ls -l /dev/kvm` và `id -nG`. Nếu thiếu KVM, cài KVM theo bản phân phối. Nếu thiết bị thuộc nhóm `kvm` và tài khoản chưa có quyền, thêm tài khoản vào nhóm này, đăng xuất rồi đăng nhập lại.
- **macOS** · Emulator dùng Hypervisor.framework. Kiểm tra ảnh hệ điều hành khớp với chip của máy và cập nhật Android Emulator trong SDK Tools.

Nếu máy không hỗ trợ ảo hóa, vẫn có thể dùng [điện thoại Android qua USB](../apps/patient-app/README.md#điện-thoại-android-qua-usb).

## Gradle báo thiếu JAVA_COMPILER

Nếu `flutter devices` nhận Android nhưng build dừng ở `compileDebugJavaWithJavac` với `does not provide the required capabilities: [JAVA_COMPILER]`, kiểm tra cả `javac -version` và mục **Java binary at** trong `flutter doctor -v`. Máy có thể chạy `java` nhưng vẫn thiếu trình biên dịch `javac`. Không cần tạo lại AVD.

Chọn **một** cách dưới đây trong chính terminal chạy Flutter. Thay đường dẫn ví dụ bằng thư mục JDK 17 đã cài ở bước 1. Các biến này chỉ có hiệu lực trong terminal hiện tại.

**Windows PowerShell** · Nếu chưa biết đường dẫn, xem tên thư mục bằng `Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory`. Thay `jdk-17` bằng tên thực tế.

```powershell
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-17'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
& "$env:JAVA_HOME\bin\javac.exe" -version
flutter doctor -v
```

**Linux** · Ví dụ trên máy trình diễn có Temurin 17 tại `~/.local/opt/temurin-17`.

```sh
export JAVA_HOME="$HOME/.local/opt/temurin-17"
export PATH="$JAVA_HOME/bin:$PATH"
javac -version
flutter doctor -v
```

**macOS**

```sh
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export PATH="$JAVA_HOME/bin:$PATH"
javac -version
flutter doctor -v
```

Nếu `javac` đã trả về phiên bản 17 nhưng Flutter vẫn dùng sai Java, có thể chỉ định JDK bằng `flutter config --jdk-dir "$env:JAVA_HOME"` trên PowerShell hoặc `flutter config --jdk-dir "$JAVA_HOME"` trên Bash/Zsh. Cấu hình này được lưu cho các dự án Flutter khác của tài khoản. Kiểm tra lại `flutter doctor -v` rồi [chạy lại app](../apps/patient-app/README.md#chạy-flutter-với-hot-reload).
