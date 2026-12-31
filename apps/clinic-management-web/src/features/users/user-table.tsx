import React from "react";
import { CircleCheck, CircleMinus, LockKeyhole } from "lucide-react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { EmptyState, Skeleton } from "../../components/states";
import { Pagination } from "../../components/pagination";
import { formatVietnamDateShort } from "../../lib/formatting/date-time";
import type { ClinicRole } from "../../lib/session/session";
import type { UserStatus } from "./user-status-modal";
import styles from "./users-panel.module.css";

export interface Assignment {
  specialtyId: string;
  doctorIds: string[];
}

export interface UserItem {
  assignment?: Assignment | null;
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  role: ClinicRole;
  status: UserStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserTableProps {
  users: UserItem[];
  currentUserId?: string;
  loading: boolean;
  refreshing?: boolean;
  error?: string | null;
  page: number;
  limit: number;
  total: number;
  onPageChange: (newPage: number) => void;
  onEditRole: (user: UserItem) => void;
  onEditStatus: (user: UserItem, targetStatus?: UserStatus) => void;
}

function RoleBadge({ role }: { role: ClinicRole }) {
  switch (role) {
    case "ADMIN":
      return <Badge variant="primary">Quản trị viên</Badge>;
    case "DOCTOR":
      return <Badge variant="info">Bác sĩ</Badge>;
    case "STAFF":
      return <Badge variant="warning">Nhân viên tiếp đón</Badge>;
    case "PATIENT":
    default:
      return <Badge variant="neutral">Bệnh nhân</Badge>;
  }
}

function StatusBadge({ status }: { status: UserStatus }) {
  switch (status) {
    case "ACTIVE":
      return <Badge variant="success"><CircleCheck size={14} aria-hidden />Hoạt động</Badge>;
    case "LOCKED":
      return <Badge variant="danger"><LockKeyhole size={14} aria-hidden />Bị khóa</Badge>;
    case "INACTIVE":
    default:
      return <Badge variant="neutral"><CircleMinus size={14} aria-hidden />Chưa kích hoạt</Badge>;
  }
}

export function UserTable({
  users,
  currentUserId,
  loading,
  refreshing,
  error,
  page,
  limit,
  total,
  onPageChange,
  onEditRole,
  onEditStatus,
}: UserTableProps) {
  return (
    <div className={styles.tableCard}>
      <div className={styles.tableContainer} role="region" aria-label="Danh sách tài khoản người dùng" aria-busy={loading || refreshing || undefined} tabIndex={0}>
        <table className={styles.table} aria-label="Danh sách tài khoản người dùng">
          <thead>
            <tr>
              <th className={styles.th}>Họ và tên</th>
              <th className={styles.th}>Email / Số điện thoại</th>
              <th className={styles.th}>Vai trò</th>
              <th className={styles.th}>Trạng thái</th>
              <th className={styles.th}>Thao tác</th>
            </tr>
          </thead>
          <tbody aria-hidden={loading || undefined}>
            {loading ? Array.from({ length: 5 }, (_, index) => (
              <tr className={styles.tr} key={index}>
                <td className={styles.td}>
                  <div className={styles.userIdentityCell}>
                    <Skeleton width={36} height={36} borderRadius="50%" />
                    <div className={styles.userName}><Skeleton width={96} height={16} /></div>
                  </div>
                </td>
                <td className={styles.td}><Skeleton width={136} height={16} /></td>
                <td className={styles.td}><Skeleton width={80} height={24} /></td>
                <td className={styles.td}><Skeleton width={84} height={24} /></td>
                <td className={styles.td}>
                  <div className={styles.cellActions}><Skeleton width={84} height={32} /><Skeleton width={48} height={32} /></div>
                </td>
              </tr>
            )) : users.length === 0 ? (
              !error && (
                <tr>
                  <td className={styles.td} colSpan={5}>
                    <EmptyState
                      title="Không tìm thấy người dùng"
                      message="Không có tài khoản nào phù hợp với điều kiện tìm kiếm hoặc bộ lọc hiện tại."
                    />
                  </td>
                </tr>
              )
            ) : users.map((user) => {
              const isSelf = Boolean(currentUserId && user.id === currentUserId);
              const initials =
                (user.fullName || user.email || "ND")
                  .trim()
                  .split(/\s+/)
                  .slice(-2)
                  .map((w) => w[0]?.toUpperCase() ?? "")
                  .join("") || "ND";

              return (
                <tr key={user.id} className={styles.tr}>
                  <td className={styles.td}>
                    <div className={styles.userIdentityCell}>
                      <span
                        className={styles.userAvatar}
                        aria-hidden="true"
                      >
                        {initials}
                      </span>
                      <div>
                        <div className={styles.userName}>
                          {user.fullName}
                          {isSelf && (
                            <span className={styles.selfTag} title="Tài khoản hiện tại của bạn">
                              (Bạn)
                            </span>
                          )}
                        </div>
                        {user.createdAt && (
                          <div className={styles.userJoinedDate}>
                            Tạo ngày: {formatVietnamDateShort(user.createdAt)}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className={styles.td}>
                    <div className={styles.userEmail}>{user.email}</div>
                    {user.phone && <div className={styles.userPhone}>{user.phone}</div>}
                  </td>
                  <td className={styles.td}>
                    <RoleBadge role={user.role} />
                    {user.role === "STAFF" && (
                      <div className={styles.userJoinedDate}>
                        {user.assignment ? `${user.assignment.doctorIds.length} bác sĩ phụ trách riêng` : "Chưa phân khoa"}
                      </div>
                    )}
                  </td>
                  <td className={styles.td}>
                    <StatusBadge status={user.status} />
                  </td>
                  <td className={styles.td}>
                    <div className={styles.cellActions}>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onEditRole(user)}
                      >
                        {user.role === "STAFF" ? "Phân công" : "Đổi vai trò"}
                      </Button>

                      {isSelf ? (
                        <Button
                          type="button"
                          variant="danger"
                          className={styles.lock}
                          size="sm"
                          disabled
                          title="Không thể tự khóa tài khoản của chính mình"
                        >
                          Khóa
                        </Button>
                      ) : user.status === "LOCKED" ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => onEditStatus(user, "ACTIVE")}
                        >
                          Mở khóa
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="danger"
                          className={styles.lock}
                          size="sm"
                          onClick={() => onEditStatus(user, "LOCKED")}
                        >
                          Khóa
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!loading && total > limit && (
        <div className={styles.paginationFooter}>
          <Pagination page={page} limit={limit} total={total} disabled={refreshing} onPageChange={onPageChange} />
        </div>
      )}
    </div>
  );
}
