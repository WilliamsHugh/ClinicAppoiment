# Health&Human — Quản lý Git và hợp nhất các worktree

**Kế hoạch ngày 13/12/2026.** Mục tiêu là có một phiên bản trên `main` mà cả nhóm có thể checkout, build và tiếp tục phát triển. Nghiệm thu live và phát hành production là hai quyết định tiếp theo.

**Thứ tự đề xuất** — Backend API v2 → Management Web → Flutter redesign → phần còn thiếu đã đối chiếu → một PR tích hợp vào `main`. Dùng nhánh tích hợp riêng để giải quyết xung đột trước khi cập nhật `main`.

## 1. Phạm vi và trách nhiệm

Theo [quy tắc repo](../../../.agents/rules.md), Member 1 điều phối tích hợp và review Gateway, Compose, lockfile, scripts, packages và contract chung. Member 2 review User, phiên và MFA. Member 3 review Doctor, Appointment và đặt lịch. Member 4 review hồ sơ, đơn thuốc và thông báo. Thay đổi nhiều miền cần review từ cả bên cung cấp và bên sử dụng.

Task cũ `M2-INTEGRATION-006` do Member 1 điều phối chỉ cho phép commit local theo `docs/m2-integration-006-live-e2e-task.md` trên nhánh backend. Tài liệu này đề xuất một đợt hợp nhất riêng. Trước khi push, ghi mã M2 được giao cho đợt mới, phạm vi cho phép xuất bản các commit cũ, base SHA và người review. Không tự dùng lại mã 006 để mở PR. Đối chiếu registry tại `~/Downloads/health-human-m2-backend-plan.md`.

## 2. Chốt nguồn trước khi push

Đây là snapshot local. SSH đến GitHub chưa xác thực được khi lập tài liệu. `main` và bản lưu `origin/main` cùng trỏ đến `10760f8`. Chạy lại các kiểm tra sau khi kết nối được GitHub.

| Thứ tự push | Nguồn | HEAD quan sát | Việc cần làm trước khi push |
|---|---|---|---|
| 1 | `backend-openapi` · `feat/m2-integration-006-backend-api-v2` | `4d77c28` | Review 19 file sửa. Chốt clinical session, MFA, grants, contract và dependencies. |
| 2 | `ui-baseline` · `feat/m3-ui-web` | `bf547e7` | Review 15 file sửa. Giữ logic session, TOTP, lịch và bệnh án. |
| 3 | `feat/patient-app-ui-redesign-v2` · chưa checkout | `5a0e371` | Xác minh SHA trên remote. Bỏ qua push nếu đã đồng bộ. |
| 4 | Nhánh bổ sung theo task nếu cần | Chưa chốt | Chỉ đưa vào phần còn thiếu từ checkout gốc, nhánh phụ và tài liệu này. |
| 5 | Nhánh tích hợp mới | Tạo từ `origin/main` vừa fetch | Push sau khi ghép và kiểm tra local. Mở PR duy nhất vào `main`. |

Hai nhánh đầu đều đi trước bản remote lưu trên máy 8 commit ở thời điểm khảo sát. Cập nhật lại bảng SHA trong PR sau khi commit phần dở dang. Nếu nhánh nguồn đang có PR khác hoặc vẫn thuộc phạm vi local-only, giữ nguyên nhánh đó và chỉ xuất bản phần đã được phép trên nhánh mới theo task.

### Kiểm kê và bảo toàn thay đổi

Chạy từ checkout chính. Các thư mục khác nằm trong `../ClinicAppoiment-worktrees/`.

```bash
git worktree list
git branch -avv
git status --short --branch
for tree in ../ClinicAppoiment-worktrees/*; do
  git -C "$tree" status --short --branch
done
git fetch origin
git log -1 --format='%h %as %s' origin/main
git branch -a --no-merged origin/main
```

Nếu fetch lỗi, dừng việc chọn base và push. Kiểm tra tài khoản SSH, quyền repo và các PR đang mở. Không dùng số ahead/behind cũ để kết luận remote đã đồng bộ.

- [ ] Trong từng worktree, xem `git diff --stat`, `git diff --cached --stat` và `git ls-files --others --exclude-standard`. Sao lưu riêng phần chưa commit và file mới cần giữ ở nơi riêng tư ngoài repo. Git bundle chỉ chứa dữ liệu đã commit.
- [ ] Checkout gốc `feat/m3-ui-acceptance-integrated` tại `bbd251a` có thay đổi ở session Web, README, contract v2 và các thư mục mới. Đối chiếu từng phần với Web và backend. Không đưa nguyên thư mục Supabase, cấu hình công cụ, secrets, dữ liệu thật hoặc artefact vào Git.
- [ ] Chọn từng file hoặc dùng `git add -p`. Xem `git diff --cached` và chạy `git diff --cached --check`. Commit riêng theo mục đích. Không stage hàng loạt, reset, stash hay dọn worktree trong lúc kiểm kê.
- [ ] Lưu mốc các commit local sau khi review. Ví dụ chạy một lần từ repo chính và giữ bundle ở nơi riêng tư.

```bash
umask 077
bundle="$HOME/clinic-before-integration-$(date +%Y%m%d-%H%M%S).bundle"
git bundle create "$bundle" --branches --tags
git bundle verify "$bundle"
```

### Kiểm tra và push từng nguồn theo bảng

Chạy trong đúng worktree. Với nhánh chưa checkout, có thể so sánh và push bằng tên nhánh từ checkout hiện tại. Thay giá trị `source_branch` cho từng lượt.

```bash
source_branch=feat/m2-integration-006-backend-api-v2
git rev-parse --verify "refs/heads/$source_branch"
git ls-remote --heads origin "refs/heads/$source_branch"
git log --oneline "origin/main..$source_branch"
```

Nếu remote có nhánh này, chạy `git rev-list --left-right --count "origin/$source_branch...$source_branch"`. Số trái là commit chỉ có trên remote, số phải là commit chỉ có ở local. Nếu số trái khác 0, đối chiếu với owner trước khi tiếp tục. Nếu cả hai bằng 0, bỏ qua push. Chỉ chạy khi đã kiểm tra lịch sử và được phép xuất bản.

```bash
git push --dry-run origin "refs/heads/$source_branch:refs/heads/$source_branch"
git push -u origin "refs/heads/$source_branch:refs/heads/$source_branch"
```

Không dùng force push. Push nhánh nguồn không thay đổi `main`. Không bấm merge từng PR nguồn vào `main` trong đợt này.

## 3. Lọc nhánh trùng và phần còn thiếu

| Nhánh hoặc commit | Cách xử lý |
|---|---|
| `feat/m3-ui-acceptance-integrated` tại `bbd251a` | Web và Flutter đã chứa commit này. Review riêng phần chưa commit. |
| `feat/m3-ui-baseline` tại `566176b` và `test/m2-integration-006-client-live` tại `62378c4` | Flutter đã chứa cả hai. Giữ test live opt-in. |
| `fix/acceptance-auth-users-profile` tại `49d99e5` | Web đã chứa commit này. |
| `test/m2-integration-006-booking-live` và `test/m2-integration-006-clinical-live` | Web và Flutter đã chứa `baf8fc5` và `4002120`. Đối chiếu test ở `663ddfb` và `d284776` với client-live trước khi lấy thêm. |
| Các nhánh M2 Gateway, Booking, User, Record | Backend đã có nhiều bản vá tương đương dưới SHA khác. Kiểm tra thêm `b6e5797` và `d60327a`. Không nhập lại nguyên nhánh chỉ vì Git báo chưa merge. |

Ví dụ kiểm tra quan hệ cha con và bản vá tương đương.

```bash
git merge-base --is-ancestor 62378c4 feat/patient-app-ui-redesign-v2
git cherry -v feat/m2-integration-006-backend-api-v2 feat/m2-user-004-session-mfa-api-v2
git show --stat 663ddfb d284776
```

Lệnh đầu trả 0 nếu commit đã nằm trong lịch sử, 1 nếu chưa. Với `git cherry`, dấu trừ là bản vá tương đương, dấu cộng cần review. Kiểm tra hành vi hiện tại vì commit sau có thể đã sửa hoặc hoàn tác phần cũ.

## 4. Merge trong worktree riêng

Dùng mã task được giao theo mẫu `M2-INTEGRATION-NNN`. Chạy từ checkout chính, thay số trong biến môi trường bằng ba chữ số đã đăng ký. Kiểm tra nhánh và thư mục đích chưa được sử dụng.

```bash
: "${M2_NUMBER:?Cần đặt M2_NUMBER theo mã task đã giao}"
integration="feat/m2-integration-${M2_NUMBER}-consolidate"
target="../ClinicAppoiment-worktrees/consolidate-${M2_NUMBER}"
git fetch origin &&
git worktree add --no-track -b "$integration" "$target" origin/main &&
cd "$target" &&
git rev-parse HEAD
```

Ghi SHA trên vào PR. Chỉ tiếp tục nếu đang ở đúng worktree mới, không có thay đổi và các SHA nguồn sau fetch trùng với SHA đã review. Chạy từng lượt riêng. Dừng để giải quyết xung đột, kiểm tra và commit xong mới qua lượt kế tiếp.

**Lượt 1 — Backend.** Giữ migration, cấu hình Docker, scripts, Gateway, OpenAPI và các thay đổi mới trên main.

```bash
git merge --no-ff --no-commit origin/feat/m2-integration-006-backend-api-v2
```

**Lượt 2 — Web.** Đối chiếu doctor panel, test tương tác bác sĩ và tài liệu. Giữ session/MFA mới và API v2. Kiểm tra cả 10 file Flutter mà Web đã sửa so với `bbd251a`.

```bash
git merge --no-ff --no-commit origin/feat/m3-ui-web
```

**Lượt 3 — Flutter.** Giữ redesign, booking, QR và live tests. Nhánh này cũng sửa Web. So sánh session, queue, appointment, clinical grants và test trước khi chốt.

```bash
git merge --no-ff --no-commit origin/feat/patient-app-ui-redesign-v2
```

**Lượt 4 — Bổ sung.** Đưa các bản vá còn thiếu đã review vào nhánh tích hợp. Dùng `git cherry-pick -x <SHA>` cho commit độc lập. Nếu chỉ cần một phần, chỉnh thủ công và ghi SHA nguồn trong commit. Đưa tài liệu Git cùng mục lục vào lượt này, tránh lấy lẫn thay đổi session của checkout gốc.

### Quy trình kết thúc mỗi lượt merge

1. Chạy `git status` và `git diff --name-only --diff-filter=U`. Nếu Git báo đã cập nhật đầy đủ thì bỏ qua lượt đó.
2. So sánh hai phía và bản gốc chung. Giải quyết theo contract và hành vi đã test. Tránh chọn toàn bộ `ours` hoặc `theirs`. Với lockfile, hợp nhất manifest trước, cập nhật lockfile bằng npm cùng phiên bản và xem lại diff.
3. Dùng `git add -- <đường-dẫn>` cho từng file đã xử lý. Kiểm tra lại cả phần Git tự merge. Danh sách file U phải rỗng, `git diff --cached --check` phải sạch.
4. Chạy test liên quan. Khi có `MERGE_HEAD`, dùng `git commit` để giữ lịch sử merge. Ghi SHA, kết quả và quyết định giải quyết xung đột. Nếu cần hủy lượt đang dở, dùng `git merge --abort` trong worktree tích hợp đã sạch trước lượt đó.

Mô phỏng theo từng cặp commit cũ cho thấy 5 đường dẫn xung đột giữa backend và Web, 8 giữa Web và Flutter. Kết quả merge theo thứ tự thực tế có thể khác.

## 5. Kiểm tra trước khi cập nhật main

Chạy từ worktree tích hợp với Node 22, Flutter SDK trên PATH hoặc đặt `FLUTTER_BIN` trỏ đến SDK dùng chung. Dùng môi trường test cô lập, không nạp cấu hình production.

```bash
npm ci
npm run build --workspaces --if-present
npm run typecheck -w @clinic/clinic-management-web
npm test --workspaces --if-present
node --test scripts/m2-e2e-config.test.mjs
scripts/flutter-patient.sh analyze
scripts/flutter-patient.sh test
git diff --check origin/main...HEAD
git status --short
```

- [ ] Chạy từng lệnh và ghi exit code. Xử lý lỗi danh sách operation User Service cho `GET /internal/v1/auth/clinical-session` với Member 1 và 2. Kiểm tra route, caller, Swagger và contract test.
- [ ] Ghi số pass, fail, skip theo SHA cuối. Không dùng kết quả test rời của ba worktree để kết luận bản ghép đã đạt.
- [ ] Với thay đổi transaction, migration, session và phân quyền, đính kèm kết quả kiểm tra PostgreSQL cô lập và test quyền liên quan. Ghi rõ phần chưa kiểm chứng và người phụ trách.
- [ ] Review các diff nhạy cảm, kiểm tra secrets, xác nhận phần code chưa commit ban đầu đã được giữ hoặc loại có lý do.
- [ ] Trước khi merge PR, fetch lại. Nếu `origin/main` đã tiến lên, merge vào nhánh tích hợp, xử lý xung đột và chạy lại các kiểm tra trên SHA mới.

```bash
git fetch origin
git merge-base --is-ancestor origin/main HEAD
git log --oneline origin/main..HEAD
git diff --stat origin/main...HEAD
```

Chỉ push khi kiểm tra tổ tiên trả 0, nhánh hiện tại đúng với biến `integration` và các kiểm tra đã đạt.

```bash
git push --dry-run origin "$integration"
git push -u origin "$integration"
```

Mở PR từ nhánh tích hợp vào `main`. Chọn **Create a merge commit** nếu chính sách repo cho phép để giữ quan hệ tổ tiên. Nếu repo bắt buộc squash, lưu bảng SHA và so sánh nội dung trước khi dọn nhánh. Không push trực tiếp vào `main`.

### Mẫu nội dung PR

```markdown
## Phạm vi
- Member số … · M2-… · base SHA … · HEAD đã test …
- Đường dẫn phụ trách … · dependency/PR … · trích checklist task …
- SHA backend … · Web … · Flutter … · bản vá bổ sung …
- Xung đột đã xử lý và lý do …
- Review Member 1 … · Member 2 … · Member 3 … · Member 4 …

## Kiểm chứng
- Build … · test đạt … · lỗi … · bỏ qua và lý do …
- PostgreSQL/migration … · E2E trên trình duyệt và thiết bị …
- Phần chưa nghiệm thu … · người theo dõi … · cách hoàn tác …
```

## 6. Sau merge và quy trình hằng ngày

- Fetch lại, ghi SHA thực tế trên `origin/main`, kiểm tra bản checkout sạch và chạy smoke test. Giữ worktree nguồn tới khi xác nhận phần việc đã được bảo toàn. Kiểm tra `git worktree prune --dry-run` trước khi dọn đăng ký cũ.
- Nếu cần hoàn tác PR đã merge, tạo nhánh sửa từ main mới. Với merge commit có parent thứ nhất là main cũ, dùng `git revert -m 1 <merge-SHA>` rồi review qua PR. Với squash dùng `git revert <SHA>`. Lập phương án riêng cho migration và dữ liệu.
- Mỗi task tiếp theo dùng một nhánh ngắn hạn theo mẫu `<type>/m2-<domain>-<NNN>-<slug>`. Tách từ main mới nhất hoặc ghi rõ nhánh phụ thuộc và thứ tự PR. Một người hoặc agent phụ trách mỗi worktree. Review thay đổi chung trước khi merge.
- Chỉ xóa nhánh sau khi kiểm tra lịch sử, nội dung và trạng thái sạch. Không xóa hàng loạt dựa trên ngày hoặc nhãn `prunable`.
- Trước triển khai, nghiệm thu riêng Docker, migration, backup/restore và hành trình Patient → Staff → Doctor → Patient qua Gateway trên dữ liệu giả. Ghi bằng chứng trình duyệt và thiết bị thật theo kế hoạch M2. Merge vào main chưa xác nhận đủ điều kiện production.
