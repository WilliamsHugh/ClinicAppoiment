# Quy tắc tổ chức backend Express

Áp dụng cho Gateway và năm service nghiệp vụ. Refactor cấu trúc không tự thay đổi API contract, migration, role policy, session, giao thức nội bộ hay response envelope.

## Ranh giới trách nhiệm

- `src/index.ts`: tạo dependency runtime, mở cổng, khởi động worker. Không khai báo route nghiệp vụ mới ở đây.
- `src/app.ts`: tạo Express app và đăng ký middleware, Swagger, các module, cuối cùng là not-found/error handler. Thứ tự đăng ký là một phần của hành vi ứng dụng.
- `src/middleware/`: các guard HTTP, xử lý lỗi và tiện ích request dùng trong service. Quyền trên một tài nguyên cụ thể vẫn do module nghiệp vụ kiểm tra.
- `src/swagger/`: tài liệu OpenAPI và đăng ký `/openapi.json`, `/docs`, `/api-docs`. `src/openapi.ts` có thể giữ export tương thích cho công cụ hiện có.
- `src/modules/<feature>/`: route và phần xử lý của một tính năng. Module nhận dependency qua constructor/factory hoặc hàm đăng ký có kiểu cụ thể.
- Repository sở hữu SQL/transaction. Client nội bộ sở hữu HTTP timeout/credential của dependency. Không chuyển chúng sang Gateway hoặc repository của service khác.
- Worker có lifecycle riêng; import route/module không được tự khởi động timer hoặc mở cổng.

Không bắt buộc tạo đủ controller/service/repository cho mọi endpoint nhỏ. Chỉ tách một lớp khi nó có trách nhiệm cụ thể; không tạo lớp chuyển tiếp không làm gì ngoài gọi lớp khác.

## Thêm một module

1. Xác định service sở hữu và prefix public đã có trong API contract.
2. Tạo thư mục module và khai báo dependency đúng tính năng; tránh truyền nguyên toàn bộ app context hoặc singleton toàn cục.
3. Đăng ký guard và route trong module. Không mở quyền mặc định khi thiếu dependency hoặc credential.
4. Đăng ký module ở `app.ts`, trước not-found/error handlers. Route tĩnh phải đứng trước route động có thể nuốt cùng segment.
5. Cập nhật Swagger của service: method, path, schema, security, success và error responses. Nếu module có OpenAPI fragment thì hợp nhất rõ ràng tại Swagger document, kiểm tra không trùng operation.
6. Cập nhật test nghiệp vụ và contract hiện có. Xác minh method/path/query/body/header/status không đổi khi chỉ refactor.
7. Chạy lint/build/test của service và contract tests khi đổi đăng ký route hoặc Swagger. Test cần DB thật chỉ được coi đạt khi đã chạy với DB tương ứng; skip không phải pass.

## Bỏ một module

Gỡ đăng ký module và phần Swagger tương ứng, kiểm tra consumer và worker còn phụ thuộc, rồi mới bỏ implementation. Việc bỏ API là thay đổi contract cần được phối hợp với Web/Flutter. Khi module không được đăng ký, request phải trả lỗi route không tồn tại; không để lại endpoint giả thành công.

Không triển khai cơ chế tự quét thư mục để mount module: việc đăng ký tường minh giúp review thứ tự middleware, quyền truy cập và dependency. Module bảo mật nền tảng như auth không được tắt như một feature flag.

## Những gì refactor không chứng minh

Test HTTP với dependency giả xác nhận tính tương thích của hành vi được test, không chứng minh kết nối Supabase hoặc toàn trình UI. Các điểm yếu bảo mật/nghiệp vụ đã có phải được ghi nhận và xử lý riêng; việc chuyển một guard vào thư mục middleware không tự tăng mức bảo vệ.

## Ví dụ đăng ký tường minh

Gateway tạo `authenticate` đúng một lần để các module dùng chung cache và invalidation trong cùng tiến trình:

```ts
const authenticate = createAuthenticate(config, verifier);
registerPlatformMiddleware(app, config, logger);
registerSwagger(app);
registerHealthModule(app, config, authenticate, checkHealth);
registerRoutingModule(app, config, authenticate);
app.use(notFoundHandler);
app.use(createErrorHandler(logger));
```

Với module nghiệp vụ, dùng Express Router và dependency cụ thể:

```ts
const router = createDoctorRouter(repository, users, occupied);
app.use(router);
```

Không tạo thêm một Express app/listener bên trong từng module. Không gọi lại `createAuthenticate` cho mỗi route vì sẽ chia nhỏ identity cache và làm invalidation mất đồng bộ.

## Phạm vi đợt refactor hiện tại

- Nhánh làm việc: `feat/m2-integration-006-backend-api-v2`, base `2603b5d`.
- TV1 / `M2-INTEGRATION-006`: Gateway, tài liệu cấu trúc, kiểm tra tích hợp contract.
- TV2 / `M2-USER-005`: auth, sessions, MFA, users, patients và internal APIs của User Service.
- TV3 / `M2-BOOKING-007`: modules của Doctor và Appointment Service.
- TV4 / `M2-RECORD-005`: modules của Medical Record và Notification Service.
- Các module vẫn dùng repository/service nghiệp vụ hiện có. Đợt này không thay schema database hoặc thiết kế lại API.

## Kết quả xác minh refactor

Chạy trên Linux, trên cây refactor từ base `2603b5d`. Các lệnh `npm run lint -w <workspace>`, `npm run build -w <workspace>`, `npm test -w <workspace>` đã thực hiện cho Gateway và năm service:

| Workspace | Test đạt | Test skip | Lint/build |
| --- | ---: | ---: | --- |
| `@clinic/api-gateway` | 56 | 0 | Đạt |
| `@clinic/user-service` | 90 | 0 | Đạt |
| `@clinic/doctor-service` | 63 | 2 | Đạt |
| `@clinic/appointment-service` | 81 | 13 | Đạt |
| `@clinic/medical-record-service` | 48 | 7 | Đạt |
| `@clinic/notification-service` | 30 | 5 | Đạt |
| `@clinic/openapi-contract-tests` | 103 | 0 | Không có script build/lint |

Tổng cộng 471 test đạt, 27 skip. User có thêm 8 test kiểm tra app composition; Appointment có thêm 3 ca kiểm tra startup/polling để bảo vệ hành vi khi tách bootstrap. Swagger document và các export tương thích vẫn được giữ.

Các test skip cần PostgreSQL disposable, HTTP provider hoặc cấu hình User provider tương ứng. Chưa chạy live smoke trên Supabase, chưa nghiệm thu E2E Web/Flutter, và chưa xác minh runtime trên Windows. Đây là kết quả kiểm tra refactor, không phải chứng nhận tất cả yêu cầu nghiệp vụ hoặc bảo mật đã hoàn thiện.
