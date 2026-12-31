"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { PermissionDeniedState } from "../../components/states";
import { Alert } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { type PaginatedData } from "../../lib/api/client";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { formatUpdatedTime } from "../../lib/data/refresh";
import { useSession } from "../../lib/session/session-context";
import type { ClinicRole } from "../../lib/session/session";
import { UserTable, type UserItem, type Assignment } from "./user-table";
import { SampleLoginControl } from "./sample-login-control";
import { UserRoleModal } from "./user-role-modal";
import { UserStatusModal, type UserStatus } from "./user-status-modal";
import { PageHeader } from "../../components/page-header";
import styles from "./users-panel.module.css";

export function UsersPanel() {
  const session = useSession();
  const api = useSessionApiClient(session);
  const requestVersion = useRef(0);
  const [snapshot, setSnapshot] = useState<{ query: string; time: number } | null>(null);
  const [settledQuery, setSettledQuery] = useState("");
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  // Filters & Search
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedQuery, setDebouncedQuery] = useState<string>("");

  // Debounce search query by 300ms per M3-UI-USER-004
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery !== debouncedQuery) { setPage(1); setDebouncedQuery(searchQuery); }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedQuery]);

  // Alert Messages
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Modals state
  const [roleModalUser, setRoleModalUser] = useState<UserItem | null>(null);
  const [statusModalUser, setStatusModalUser] = useState<UserItem | null>(null);
  const [statusModalTarget, setStatusModalTarget] = useState<UserStatus | undefined>(undefined);
  const [mutating, setMutating] = useState(false);

  const currentUserId = session.identity?.id;
  const isAdmin = session.status === "authenticated" && session.identity?.role === "ADMIN";

  const queryKey = JSON.stringify([page, roleFilter, statusFilter, debouncedQuery.trim()]);
  const hasSnapshot = snapshot?.query === queryKey;
  const loadingRows = !hasSnapshot && (loading || settledQuery !== queryKey);

  const fetchUsers = useCallback(async () => {
    if (!isAdmin) return;
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<PaginatedData<UserItem>>("/api/v1/users", {
        query: { page, limit: 10, role: roleFilter || undefined, status: statusFilter || undefined, q: debouncedQuery.trim() || undefined },
      });
      if (version !== requestVersion.current) return;
      setUsers(res.data.items || []);
      setTotal(res.pagination?.total ?? res.data.items?.length ?? 0);
      setSnapshot({ query: queryKey, time: Date.now() });
    } catch (caught) {
      if (version === requestVersion.current) {
        setError(caught instanceof Error ? caught.message : "Không thể tải danh sách tài khoản người dùng.");
      }
    } finally {
      if (version === requestVersion.current) {
        setSettledQuery(queryKey);
        setLoading(false);
      }
    }
  }, [api, isAdmin, page, roleFilter, statusFilter, debouncedQuery, queryKey]);

  useEffect(() => {
    void fetchUsers();
    return () => { requestVersion.current += 1; };
  }, [fetchUsers]);

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (page === 1 && searchQuery === debouncedQuery) {
      void fetchUsers();
      return;
    }
    setPage(1);
    setDebouncedQuery(searchQuery);
  };

  const handleConfirmRoleChange = async (userId: string, newRole: ClinicRole, totpCode?: string, assignment?: Assignment) => {
    setMutating(true);
    setActionSuccess(null);
    setActionError(null);
    try {
      let verificationProofId: string | undefined;

      if (totpCode) {
        const chRes = await api.post<{ challengeId: string }>("/api/v1/auth/mfa/challenges", {
          body: {
            purpose: "AUTHORIZE_SENSITIVE_OPERATION",
            context: {
              operation: "UPDATE_USER_ROLE",
              targetUserId: userId,
              resource: userId,
              role: newRole,
              assignment,
            },
          },
        });
        const chId = chRes.data?.challengeId;
        const verifyRes = await api.post<{
          authorization?: { proofId?: string };
          proofId?: string;
        }>("/api/v1/auth/mfa/verify", {
          body: {
            challengeId: chId,
            code: totpCode,
            sessionId: session.sessionId,
          },
        });
        verificationProofId = verifyRes.data?.authorization?.proofId ?? verifyRes.data?.proofId;
      }

      await api.patch(`/api/v1/users/${userId}/role`, {
        body: {
          role: newRole,
          assignment,
          ...(verificationProofId ? { verificationProofId } : {}),
        },
      });
      setActionSuccess("Đã cập nhật vai trò người dùng thành công.");
      setRoleModalUser(null);
      await fetchUsers();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Không thể cập nhật vai trò người dùng.");
    } finally {
      setMutating(false);
    }
  };

  const handleConfirmStatusChange = async (userId: string, newStatus: UserStatus, totpCode?: string) => {
    if (currentUserId && userId === currentUserId && newStatus === "LOCKED") {
      setActionError("Bạn không thể tự khóa tài khoản của chính mình.");
      setStatusModalUser(null);
      setStatusModalTarget(undefined);
      return;
    }

    setMutating(true);
    setActionSuccess(null);
    setActionError(null);
    try {
      let verificationProofId: string | undefined;

      if (totpCode) {
        const chRes = await api.post<{ challengeId: string }>("/api/v1/auth/mfa/challenges", {
          body: {
            purpose: "AUTHORIZE_SENSITIVE_OPERATION",
            context: {
              operation: "UPDATE_USER_STATUS",
              targetUserId: userId,
              resource: userId,
              status: newStatus,
            },
          },
        });
        const chId = chRes.data?.challengeId;
        const verifyRes = await api.post<{
          authorization?: { proofId?: string };
          proofId?: string;
        }>("/api/v1/auth/mfa/verify", {
          body: {
            challengeId: chId,
            code: totpCode,
            sessionId: session.sessionId,
          },
        });
        verificationProofId = verifyRes.data?.authorization?.proofId ?? verifyRes.data?.proofId;
      }

      await api.patch(`/api/v1/users/${userId}/status`, {
        body: {
          status: newStatus,
          ...(verificationProofId ? { verificationProofId } : {}),
        },
      });
      setActionSuccess(
        newStatus === "LOCKED"
          ? "Đã khóa tài khoản người dùng thành công."
          : newStatus === "ACTIVE"
          ? "Đã mở khóa / kích hoạt tài khoản thành công."
          : "Đã cập nhật trạng thái người dùng thành công."
      );
      setStatusModalUser(null);
      setStatusModalTarget(undefined);
      await fetchUsers();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Không thể cập nhật trạng thái người dùng.");
    } finally {
      setMutating(false);
    }
  };

  // Auth / Role Verification
  if (!isAdmin) {
    return (
      <PermissionDeniedState
        title="Không có quyền quản lý tài khoản"
        message="Chỉ Quản trị viên (ADMIN) mới có quyền truy cập trang quản lý tài khoản người dùng và phân quyền hệ thống."
        action={{ label: "Về trang chủ", href: "/" }}
      />
    );
  }

  return (
    <div className={styles.container}>
      <PageHeader pathname="/users"
        subtitle={hasSnapshot ? `${total} tài khoản` : loadingRows ? "Đang tải tài khoản…" : ""}
        actions={<><SampleLoginControl /><Button onClick={() => void fetchUsers()} loading={loading}>
          {!loading && <RefreshCw size={18} aria-hidden />} Làm mới
        </Button></>}
      />
      {/* Top Alerts */}
      {actionSuccess && (
        <Alert variant="success" title="Thành công" onClose={() => setActionSuccess(null)}>
          {actionSuccess}
        </Alert>
      )}

      {actionError && (
        <Alert variant="danger" title="Lỗi thao tác" onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      {error && (
        <Alert variant="danger" title="Lỗi tải dữ liệu">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <span>{error}{hasSnapshot && ` Hiển thị kết quả lúc ${formatUpdatedTime(snapshot.time)}.`}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void fetchUsers()}>
              Thử lại
            </Button>
          </div>
        </Alert>
      )}

      {/* Filter and Search Bar */}
      <div className="worklist">
      <div className={styles.filterBar}>
        <form onSubmit={handleSearchSubmit} className={styles.searchForm}>
          <button type="submit" aria-label="Tìm tài khoản"><Search size={18} aria-hidden /></button>
          <input
            type="text"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên, email, số điện thoại..."
            aria-label="Tìm kiếm người dùng"
          />
        </form>

        <select
          className={styles.select}
          value={roleFilter}
          aria-label="Lọc theo vai trò"
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả vai trò</option>
          <option value="PATIENT">Bệnh nhân</option>
          <option value="DOCTOR">Bác sĩ chuyên khoa</option>
          <option value="STAFF">Nhân viên tiếp đón</option>
          <option value="ADMIN">Quản trị viên</option>
        </select>

        <select
          className={styles.select}
          value={statusFilter}
          aria-label="Lọc theo trạng thái"
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="INACTIVE">Chưa kích hoạt</option>
          <option value="LOCKED">Đang bị khóa</option>
        </select>

        {(roleFilter || statusFilter || searchQuery.trim()) && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setRoleFilter("");
              setStatusFilter("");
              setSearchQuery("");
              setDebouncedQuery("");
              setPage(1);
            }}
          >
            Đặt lại bộ lọc
          </Button>
        )}

      </div>
      {/* Data Table */}
      <UserTable
        users={hasSnapshot ? users : []}
        currentUserId={currentUserId}
        loading={loadingRows}
        refreshing={loading && hasSnapshot}
        error={error}
        page={page}
        limit={10}
        total={total}
        onPageChange={setPage}
        onEditRole={(user) => { setActionError(null); setRoleModalUser(user); }}
        onEditStatus={(user, target) => {
          setStatusModalUser(user);
          setStatusModalTarget(target);
        }}
      />

      </div>

      {/* Role Change Modal with Confirmation */}
      <UserRoleModal
        api={api}
        error={actionError}
        isOpen={roleModalUser !== null}
        user={roleModalUser}
        currentUserId={currentUserId}
        isLoading={mutating}
        onClose={() => setRoleModalUser(null)}
        onConfirm={handleConfirmRoleChange}
      />

      {/* Status Change Modal with Confirmation */}
      <UserStatusModal
        isOpen={statusModalUser !== null}
        user={statusModalUser}
        targetStatus={statusModalTarget}
        currentUserId={currentUserId}
        isLoading={mutating}
        onClose={() => {
          setStatusModalUser(null);
          setStatusModalTarget(undefined);
        }}
        onConfirm={handleConfirmStatusChange}
      />
    </div>
  );
}
