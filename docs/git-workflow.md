# Quản lý Git sau khi hợp nhất

Đợt hợp nhất backend, Web, Flutter và kiểm thử kết thúc tại PR #22, `84654ee`. [Kế hoạch push và merge cũ](archive/2026-12-14-consolidation/git-workflow.md) chỉ dùng để tra lịch sử. Nhánh tích hợp hiện tại dùng `main` làm gốc.

## Bắt đầu một thay đổi

```sh
git status --short --branch
git worktree list
git fetch origin --prune
git switch main
git pull --ff-only origin main
git rev-parse --short HEAD
```

Nếu có thay đổi chưa lưu, xác định chủ sở hữu trước khi đổi nhánh. Tạo nhánh riêng theo mẫu `<type>/m2-<domain>-<NNN>-<slug>` trong [quy tắc repo](../.agents/rules.md). Ví dụ Member 1, `M2-INTEGRATION-008` dùng `feat/m2-integration-008-local-demo`. Nếu nhánh đã tồn tại, chuyển đến đúng worktree thay vì tạo lại.

Ghi rõ thành viên, mã M2, SHA gốc, file phụ trách, hợp đồng bị ảnh hưởng và PR phụ thuộc. Mỗi nhánh phục vụ một thay đổi có thể review độc lập. Phối hợp trước khi cùng chạm Gateway, script gốc, Compose, lockfile hoặc hợp đồng.

## Kiểm tra và mở PR

1. Dùng `git diff --check` và chạy các kiểm thử [tương ứng](integration-test-report.md). Chỉ stage các đường dẫn thuộc công việc. Kiểm tra `git diff --cached --stat` và `git diff --cached --check`.
2. Commit trên nhánh làm việc, sau đó `git push -u origin HEAD`. Mở PR vào `main` nếu độc lập. PR phụ thuộc trỏ về nhánh tiền đề cho tới khi nhánh đó được hợp nhất.
3. Khi thay đổi liên miền, ưu tiên hợp đồng và provider tương thích trước, tiếp theo consumer và frontend, cuối cùng kiểm thử toàn luồng. Sau mỗi PR tiền đề, cập nhật nhánh phụ thuộc, đổi base sang `main` và chạy lại kiểm thử trên kết quả hợp nhất.
4. Mô tả điều đã chạy thật, phần dùng giả lập và phần còn thiếu. Để chủ sở hữu từng miền review trước khi merge.

## Dọn sau merge

Cập nhật `main` bằng fast-forward và kiểm tra `git branch --merged main`. Kiểm tra trạng thái từng worktree trước khi gỡ bằng `git worktree remove <đường-dẫn>` rồi `git branch -d <nhánh>`. Với squash merge, đối chiếu PR và diff vì commit gốc có thể chưa nằm trong lịch sử `main`. Giữ lại nhánh còn công việc hoặc dữ liệu cục bộ chưa sao lưu.
