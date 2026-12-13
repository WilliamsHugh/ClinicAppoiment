import React from "react";
import type { ClinicRole } from "../../lib/session/session";
import type { Appointment } from "./appointment-api";
import { allowedActions } from "./queue-api";
import styles from "./appointments-panel.module.css";

export interface AppointmentActionMenuProps {
  appointment: Appointment;
  role?: ClinicRole;
  inFlight: boolean;
  onConfirm: (appointment: Appointment) => void;
  onRequestCancel: (appointment: Appointment) => void;
  onCheckIn: (appointment: Appointment) => void;
  onRequestNoShow: (appointment: Appointment) => void;
  onViewRecord: (appointment: Appointment) => void;
}

export function AppointmentActionMenu({
  appointment,
  role,
  inFlight,
  onConfirm,
  onRequestCancel,
  onCheckIn,
  onRequestNoShow,
  onViewRecord,
}: AppointmentActionMenuProps) {
  const isDoctor = role === "DOCTOR";
  const isStaffOrAdmin = role === "STAFF" || role === "ADMIN";
  const actions = role ? allowedActions(role, appointment.status) : [];
  const { status } = appointment;

  return (
    <div className={styles.actionGroup} role="group" aria-label="Thao tác lịch hẹn">
      {/* STAFF & ADMIN: Xác nhận khi status = PENDING */}
      {actions.includes("confirm") && (
        <button
          type="button"
          disabled={inFlight}
          onClick={() => onConfirm(appointment)}
          className={`${styles.actionBtn} ${styles.actionBtnConfirm}`}
          title="Xác nhận lịch hẹn này"
        >
          {inFlight ? "Đang xử lý..." : "Xác nhận"}
        </button>
      )}

      {/* STAFF & ADMIN: Check-in khi status = CONFIRMED */}
      {actions.includes("check-in") && (
        <button
          type="button"
          disabled={inFlight}
          onClick={() => onCheckIn(appointment)}
          className={`${styles.actionBtn} ${styles.actionBtnCheckIn}`}
          title="Check-in tiếp đón bệnh nhân"
        >
          {inFlight ? "Đang xử lý..." : "Check-in"}
        </button>
      )}

      {/* STAFF & ADMIN: Không đến khi status = CONFIRMED */}
      {actions.includes("no-show") && (
        <button
          type="button"
          disabled={inFlight}
          onClick={() => onRequestNoShow(appointment)}
          className={`${styles.actionBtn} ${styles.actionBtnNoShow}`}
          title="Đánh dấu bệnh nhân không đến khám"
        >
          {inFlight ? "Đang xử lý..." : "Không đến"}
        </button>
      )}

      {/* STAFF & ADMIN: Hủy khi status = PENDING hoặc CONFIRMED */}
      {actions.includes("cancel") && (
        <button
          type="button"
          disabled={inFlight}
          onClick={() => onRequestCancel(appointment)}
          className={`${styles.actionBtn} ${styles.actionBtnCancel}`}
          title="Hủy lịch hẹn này"
        >
          {inFlight ? "Đang xử lý..." : "Hủy"}
        </button>
      )}

      {/* STAFF & ADMIN: Hiển thị hướng dẫn trạng thái khi ca khám đã qua bước lễ tân */}
      {isStaffOrAdmin && status === "CHECKED_IN" && (
        <span className={styles.actionStatusHintInfo}>Đang chờ bác sĩ khám</span>
      )}
      {isStaffOrAdmin && status === "COMPLETED" && (
        <span className={styles.actionStatusHintSuccess}>Ca khám đã hoàn tất</span>
      )}
      {isStaffOrAdmin && status === "CANCELLED" && (
        <span className={styles.actionStatusHintMuted}>Đã hủy lịch hẹn</span>
      )}
      {isStaffOrAdmin && status === "NO_SHOW" && (
        <span className={styles.actionStatusHintMuted}>Đã ghi nhận vắng mặt</span>
      )}

      {/* DOCTOR: Xem hồ sơ hoặc khám bệnh khi status = CHECKED_IN hoặc COMPLETED */}
      {isDoctor && (status === "CHECKED_IN" || status === "COMPLETED") && (
        <button
          type="button"
          disabled={inFlight}
          onClick={() => onViewRecord(appointment)}
          className={`${styles.actionBtn} ${styles.actionBtnRecord}`}
          title={status === "CHECKED_IN" ? "Tiến hành khám bệnh" : "Xem hồ sơ bệnh án"}
        >
          {status === "CHECKED_IN" ? "Khám bệnh" : "Xem hồ sơ"}
        </button>
      )}

      {/* DOCTOR: Hiển thị trạng thái chờ lễ tân thay vì để trống cột Thao tác */}
      {isDoctor && status === "CONFIRMED" && (
        <span className={styles.actionStatusHint} title="Lễ tân cần Check-in khi bệnh nhân tới phòng khám">
          Chờ lễ tân Check-in
        </span>
      )}
      {isDoctor && status === "PENDING" && (
        <span className={styles.actionStatusHint} title="Lịch hẹn mới đặt, đang chờ lễ tân xác nhận">
          Chờ lễ tân duyệt lịch
        </span>
      )}
      {isDoctor && status === "CANCELLED" && (
        <span className={styles.actionStatusHintMuted}>Ca hẹn đã hủy</span>
      )}
      {isDoctor && status === "NO_SHOW" && (
        <span className={styles.actionStatusHintMuted}>Bệnh nhân vắng mặt</span>
      )}
    </div>
  );
}
