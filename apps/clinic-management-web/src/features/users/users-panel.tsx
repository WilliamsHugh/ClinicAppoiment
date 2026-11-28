"use client";

import React, { useCallback, useEffect, useState, useTransition } from "react";
import { SkeletonPage, PermissionDeniedState } from "../../components/states";
import { Alert } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { createBrowserApiClient, type PaginatedData } from "../../lib/api/client";
import { useSession } from "../../lib/session/session-context";
import type { ClinicRole } from "../../lib/session/session";
import { UserTable, type UserItem } from "./user-table";
import { UserRoleModal } from "./user-role-modal";
import { UserStatusModal, type UserStatus } from "./user-status-modal";
import { PageHeader } from "../../components/page-header";
import styles from "./users-panel.module.css";

export function UsersPanel() {
  const session = useSession();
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
  const [, startTransition] = useTransition();

  // Debounce search query by 300ms per M3-UI-USER-004
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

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

  const fetchUsers = useCallback(
    async (targetPage = page, queryOverride?: string) => {
      if (!isAdmin) return;
      setLoading(true);
      setError(null);
      try {
        const api = createBrowserApiClient(session);
        const activeQuery = queryOverride !== undefined ? queryOverride : debouncedQuery;
        const query: Record<string, string | number> = {
          page: targetPage,
          limit: 10,
        };
        if (roleFilter) query.role = roleFilter;
        if (statusFilter) query.status = statusFilter;
        if (activeQuery.trim()) query.q = activeQuery.trim();

        const res = await api.get<PaginatedData<UserItem>>("/api/v1/users", { query });
        setUsers(res.data.items || []);
        setPage(res.pagination?.page ?? targetPage);
        setTotal(res.pagination?.total ?? (res.data.items?.length || 0));
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Không thể tải danh sách tài khoản người dùng.");
      } finally {
        setLoading(false);
      }
    },
    [isAdmin, page, roleFilter, statusFilter, debouncedQuery, session]
  );

  useEffect(() => {
    if (isAdmin) {
      void fetchUsers(1);
    } else if (session.status !== "loading") {
      setLoading(false);
    }
  }, [isAdmin, session.status, roleFilter, statusFilter, debouncedQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setDebouncedQuery(searchQuery);
    startTransition(() => {
      void fetchUsers(1, searchQuery);
    });
  };

  const handleConfirmRoleChange = async (userId: string, newRole: ClinicRole, totpCode?: string) => {
    setMutating(true);
    setActionSuccess(null);
    setActionError(null);
    try {
      const api = createBrowserApiClient(session);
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
          ...(verificationProofId ? { verificationProofId } : {}),
        },
      });
      setActionSuccess("Đã cập nhật vai trò người dùng thành công.");
      setRoleModalUser(null);
      await fetchUsers(page);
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
      const api = createBrowserApiClient(session);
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
      await fetchUsers(page);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Không thể cập nhật trạng thái người dùng.");
    } finally {
      setMutating(false);
    }
  };

  // Auth / Role Verification
  if (session.status === "loading") {
    return (
      <div className={styles.container} aria-busy="true">
        <PageHeader pathname="/users" />

        <div className={styles.filterBar}>
          <div className={styles.searchForm}>
            <input
              type="text"
              className={styles.searchInput}
              placeholder="Tìm theo tên, email, số điện thoại..."
              disabled
              aria-label="Tìm kiếm người dùng"
            />
            <Button type="button" variant="primary" size="md" disabled>
              Tìm
            </Button>
          </div>
          <select className={styles.select} disabled aria-label="Lọc theo vai trò">
            <option>Tất cả vai trò</option>
          </select>
          <select className={styles.select} disabled aria-label="Lọc theo trạng thái">
            <option>Tất cả trạng thái</option>
          </select>
        </div>

        <UserTable
          users={[]}
          loading={true}
          page={1}
          limit={10}
          total={0}
          onPageChange={() => {}}
          onEditRole={() => {}}
          onEditStatus={() => {}}
        />
      </div>
    );
  }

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
      <PageHeader pathname="/users" />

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
            <span>{error}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void fetchUsers(page)}>
              Thử lại
            </Button>
          </div>
        </Alert>
      )}

      {/* Filter and Search Bar */}
      <div className={styles.filterBar}>
        <form onSubmit={handleSearchSubmit} className={styles.searchForm}>
          <input
            type="text"
            className={styles.searchInput}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên, email, số điện thoại..."
            aria-label="Tìm kiếm người dùng"
          />
          <Button type="submit" variant="primary" size="md">
            Tìm
          </Button>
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

        <span className={styles.totalPill}>
          Tổng: <strong>{total}</strong> tài khoản
        </span>
      </div>

      {/* Data Table */}
      <UserTable
        users={users}
        currentUserId={currentUserId}
        loading={loading}
        page={page}
        limit={10}
        total={total}
        onPageChange={(newPage) => {
          setPage(newPage);
          void fetchUsers(newPage);
        }}
        onEditRole={(user) => setRoleModalUser(user)}
        onEditStatus={(user, target) => {
          setStatusModalUser(user);
          setStatusModalTarget(target);
        }}
      />

      {/* Role Change Modal with Confirmation */}
      <UserRoleModal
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
