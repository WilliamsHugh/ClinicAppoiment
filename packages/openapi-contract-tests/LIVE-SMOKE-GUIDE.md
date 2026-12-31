# Kiểm thử hợp đồng và luồng tích hợp

Từ thư mục gốc, chạy `npm ci`. Lệnh `npm test -w @clinic/openapi-contract-tests` kiểm tra tài liệu đã lưu trong mã và các bài tích hợp dùng fixture.

## Qua Docker

```sh
npm run demo:up
npm run demo:openapi
npm run demo:test
npm run demo:resilience
npm run demo:web
```

`demo:openapi` chạy 18 ca đọc `/openapi.json`, `/docs/` và `/api-docs/` của sáu backend từ container Gateway. Schema được kiểm tra bằng Swagger Parser trên máy chạy test. `demo:web` chạy test quyền và phiên trên Web cùng bài đối chiếu trạng thái lịch bằng SQL ở package tích hợp. `demo:patient` chạy thêm các test Flutter nếu đã có SDK.

## Khi chạy từng service trực tiếp

`npm run test:live -w @clinic/openapi-contract-tests` yêu cầu Gateway ở 8080 và các cổng backend 3001–3005 có thể truy cập từ host. Các URL có thể cấu hình bằng biến `OPENAPI_*_URL` trong [test](test/live-openapi.mjs). Chế độ Docker mặc định giữ các cổng nghiệp vụ trong mạng riêng.

`test:live-e2e` cũ khởi tạo các provider mô phỏng trong [runner phase 5](test/run-phase5-live.mjs) và dùng các cổng cố định. Kết quả này chỉ phản ánh mô phỏng. Xem [báo cáo tích hợp](../../docs/integration-test-report.md) cho bằng chứng chạy trên PostgreSQL và GoTrue cục bộ.

[Hướng dẫn Docker](../../docs/docker-setup.md) giải thích vòng đời dữ liệu. [Tài liệu đợt M2-INTEGRATION-006](../../docs/archive/2026-12-14-consolidation/LIVE-SMOKE-GUIDE.md) được lưu để truy nguyên.
