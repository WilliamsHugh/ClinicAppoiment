import React, { useState, useEffect } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { ConfirmModal } from "../../components/ui/confirm-modal";
import type { ClinicRole } from "../../lib/session/session";
import { Button } from "../../components/ui/button";
import type { ApiClient } from "../../lib/api/client";
import type { Doctor, Specialty, Page } from "../doctors/doctor-api";
import type { Assignment, UserItem } from "./user-table";
import styles from "./users-panel.module.css";

async function catalog<T>(api: ApiClient, path: string, signal: AbortSignal) {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const query = path === "/api/v1/users" ? { role: "STAFF" } : { isActive: true };
    const result = await api.get<Page<T>>(path, { query: { ...query, page, limit: 100 }, signal, forceRefresh: true });
    const data = result.data;
    if (!Array.isArray(data?.items)) throw new Error("Invalid catalog");
    items.push(...data.items);
    if (items.length >= (result.pagination?.total ?? data.total ?? items.length)) return items;
    if (!data.items.length) throw new Error("Incomplete catalog");
  }
}

export interface UserRoleModalProps {
  api?: ApiClient;
  error?: string | null;
  isOpen: boolean;
  user: {
    id: string;
    fullName: string;
    email: string;
    role: ClinicRole;
    assignment?: Assignment | null;
  } | null;
  currentUserId?: string;
  onClose: () => void;
  onConfirm: (userId: string, newRole: ClinicRole, totpCode?: string, assignment?: Assignment) => Promise<void>;
  isLoading?: boolean;
}

export function UserRoleModal({
  api, error,
  isOpen,
  user,
  currentUserId,
  onClose,
  onConfirm,
  isLoading = false,
}: UserRoleModalProps) {
  const [selectedRole, setSelectedRole] = useState<ClinicRole>(() => user?.role ?? "PATIENT");
  const [assignment, setAssignment] = useState<Assignment>({ specialtyId: "", doctorIds: [] });
  const [catalogs, setCatalogs] = useState<{ specialties: Specialty[]; doctors: Doctor[]; staff: UserItem[] }>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const staff = selectedRole === "STAFF";
  useEffect(() => {
    if (!isOpen || !staff || !api) return;
    const controller = new AbortController();
    setCatalogs(undefined);
    setFailed(false);
    Promise.all([
      catalog<Specialty>(api, "/api/v1/specialties", controller.signal),
      catalog<Doctor>(api, "/api/v1/doctors", controller.signal),
      catalog<UserItem>(api, "/api/v1/users", controller.signal),
    ]).then(([specialties, doctors, staff]) => {
      if (!controller.signal.aborted) setCatalogs({ specialties, doctors, staff });
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [api, staff, isOpen, retry]);

  const [totpCode, setTotpCode] = useState("");

  useEffect(() => {
    if (user) {
      setSelectedRole(user.role);
      setAssignment(user.assignment ?? { specialtyId: "", doctorIds: [] });
      setTotpCode("");
    }
  }, [user]);

  if (!user) return null;

  const doctors = catalogs?.doctors.filter(d => d.specialtyId === assignment.specialtyId) ?? [];
  const validSpecialty = catalogs?.specialties.some(s => s.id === assignment.specialtyId);
  const stale = assignment.doctorIds.some(id => !doctors.some(d => d.id === id));
  const isUnchanged = selectedRole === user.role && (!staff || (user.assignment?.specialtyId === assignment.specialtyId &&
    user.assignment.doctorIds.length === assignment.doctorIds.length &&
    user.assignment.doctorIds.every(id => assignment.doctorIds.includes(id))));
  const isSelfDemoting = Boolean(currentUserId && user.id === currentUserId && selectedRole !== "ADMIN");

  const handleConfirm = async () => {
    if (isUnchanged) {
      onClose();
      return;
    }
    await onConfirm(user.id, selectedRole, totpCode.trim(), staff ? assignment : undefined);
  };

  return (
    <ConfirmModal
      isOpen={isOpen}
      title="Thay đổi vai trò người dùng"
      confirmLabel={isUnchanged ? "Đóng" : "Xác nhận thay đổi"}
      cancelLabel="Hủy"
      variant="primary"
      isLoading={isLoading}
      confirmDisabled={!isUnchanged && (totpCode.length !== 6 || (staff && (!validSpecialty || stale)))}
      onConfirm={handleConfirm}
      onCancel={onClose}
    >
      <div className={styles.modalForm}>
        <p className={styles.modalDescription}>
          Thay đổi vai trò hệ thống cho người dùng <strong>{user.fullName}</strong> ({user.email}).
        </p>

        <div className={styles.modalField}>
          <label htmlFor="user-role-select" className={styles.modalLabel}>
            Chọn vai trò mới
          </label>
          <select
            id="user-role-select"
            className={styles.select}
            value={selectedRole}
            disabled={isLoading}
            onChange={(e) => setSelectedRole(e.target.value as ClinicRole)}
          >
            <option value="PATIENT">Bệnh nhân (PATIENT)</option>
            <option value="DOCTOR">Bác sĩ (DOCTOR)</option>
            <option value="STAFF">Nhân viên tiếp đón (STAFF)</option>
            <option value="ADMIN">Quản trị viên (ADMIN)</option>
          </select>
        </div>

        {staff && !catalogs && (failed ? (
          <div role="alert" className={styles.dangerBox}>
            Không tải được danh sách phân công. Kiểm tra kết nối và thử lại.
            <Button type="button" variant="outline" onClick={() => setRetry(v => v + 1)}>Thử lại</Button>
          </div>
        ) : <p role="status">Đang tải khoa và bác sĩ…</p>)}
        {staff && catalogs && (
          <div className={styles.modalField}>
            <label className={styles.modalLabel} htmlFor="staff-specialty">Khoa phụ trách (bắt buộc)</label>
            <select id="staff-specialty" className={styles.select} required value={validSpecialty ? assignment.specialtyId : ""}
              disabled={isLoading} onChange={e => setAssignment({ specialtyId: e.target.value, doctorIds: [] })}>
              <option value="">Chọn khoa</option>
              {catalogs.specialties.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {!catalogs.specialties.length && <p role="status">Tạo khoa trong mục Bác sĩ và lịch làm việc trước khi phân công.</p>}
            {validSpecialty && <>
              <div role="group" aria-label="Bác sĩ phụ trách riêng" className={styles.doctors}>
                {doctors.map(doctor => {
                  const owner = catalogs.staff.find(s => s.id !== user.id && s.assignment?.doctorIds.includes(doctor.id));
                  const checked = assignment.doctorIds.includes(doctor.id);
                  return <label key={doctor.id}>
                    <input type="checkbox" disabled={isLoading || !!owner} checked={checked} onChange={() =>
                      setAssignment({ ...assignment, doctorIds: checked ? assignment.doctorIds.filter(id => id !== doctor.id)
                        : [...assignment.doctorIds, doctor.id] })} />
                    {doctor.displayName}{owner && ` (đã giao cho ${owner.fullName})`}
                  </label>;
                })}
              </div>
              {stale && <Button type="button" variant="outline" onClick={() =>
                setAssignment({ ...assignment, doctorIds: assignment.doctorIds.filter(id => doctors.some(d => d.id === id)) })}>
                Gỡ bác sĩ đã nghỉ hoặc chuyển khoa
              </Button>}
              <p className={styles.fieldHint}>{!doctors.length && "Khoa chưa có bác sĩ. "}
                Chọn bác sĩ để phụ trách riêng. Lịch chưa có người phụ trách hoặc có người phụ trách bị khóa sẽ vào hàng chờ chung của khoa.
              </p>
            </>}
          </div>
        )}
        {error && <div className={styles.dangerBox} role="alert">{error}</div>}

        {isSelfDemoting && (
          <div className={styles.dangerBox} role="alert">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={16} aria-hidden="true" />
              <strong>Cảnh báo phân quyền:</strong>
            </span>{" "}
            Bạn đang chuyển vai trò của chính mình sang {selectedRole}. Bạn sẽ mất quyền truy cập trang quản trị này ngay sau khi lưu.
          </div>
        )}

        {selectedRole === "ADMIN" && (
          <div className={styles.warningBox} role="alert">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={16} aria-hidden="true" />
              <strong>Cảnh báo quyền hạn:</strong>
            </span>{" "}
            Vai trò Quản trị viên (ADMIN) có toàn quyền cấu hình hệ thống, quản lý tài khoản người dùng và xem thông tin kiểm toán.
          </div>
        )}

        {selectedRole === "DOCTOR" && (
          <div className={styles.warningBox}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Info size={16} aria-hidden="true" />
              <strong>Lưu ý:</strong>
            </span>{" "}
            Bác sĩ cần được phân công chuyên khoa và lịch trực tại Doctor Service để có thể nhận lịch khám.
          </div>
        )}

        {!isUnchanged && (
          <div className={styles.modalField}>
            <label htmlFor="user-role-totp" className={styles.modalLabel}>
              Mã xác thực TOTP (6 chữ số)
            </label>
            <input
              id="user-role-totp"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              className={styles.searchInput}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
              placeholder="Nhập mã 6 chữ số từ ứng dụng xác thực"
              disabled={isLoading}
              autoComplete="one-time-code"
            />
            <p className={styles.fieldHint}>
              Thao tác phân quyền yêu cầu xác thực hai lớp (Step-up MFA).
            </p>
          </div>
        )}
      </div>
    </ConfirmModal>
  );
}
