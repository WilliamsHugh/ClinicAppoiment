import React from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { AppointmentStatus } from "@clinic/shared-types";
import type { ClinicRole } from "../../lib/session/session";
import { formatVietnamDateShort, getVietnamTodayISO } from "../../lib/formatting/date-time";
import { appointmentPeriod, type AppointmentPeriod } from "./appointment-period";
import styles from "./appointments-panel.module.css";
import { DateInput } from "../../components/ui/date-input";
import { Button } from "../../components/ui";

export interface AppointmentFilterBarProps {
  role?: ClinicRole;
  period: AppointmentPeriod;
  range: ReturnType<typeof appointmentPeriod>;
  onPeriodChange: (period: AppointmentPeriod) => void;
  date: string;
  onDateChange: (date: string) => void;
  status: AppointmentStatus | "ALL";
  onStatusChange: (status: AppointmentStatus | "ALL") => void;
  search: string;
  onSearchChange: (search: string) => void;
  onReset: () => void;
}

const PERIOD_LABELS = { day: "Ngày", week: "Tuần", month: "Tháng", year: "Năm" } as const;

const STATUS_OPTIONS: Array<{ key: AppointmentStatus | "ALL"; label: string }> = [
  { key: "ALL", label: "Tất cả" },
  { key: "PENDING", label: "Chờ xác nhận" },
  { key: "CONFIRMED", label: "Đã xác nhận" },
  { key: "CHECKED_IN", label: "Đã check-in" },
  { key: "COMPLETED", label: "Hoàn thành" },
  { key: "CANCELLED", label: "Đã hủy" },
  { key: "NO_SHOW", label: "Không đến" },
];

export function AppointmentFilterBar({
  role,
  period,
  range,
  onPeriodChange,
  date,
  onDateChange,
  status,
  onStatusChange,
  search,
  onSearchChange,
  onReset,
}: AppointmentFilterBarProps) {
  const today = getVietnamTodayISO();
  const isCurrentPeriod = range.from === appointmentPeriod(today, period).from;
  const isFiltered = period !== "day" || status !== "ALL" || search.trim().length > 0 || !isCurrentPeriod;
  const periodLabel = PERIOD_LABELS[period];
  const dateLabel = period === "day" ? "Chọn ngày khám" : `Chọn một ngày trong ${periodLabel.toLowerCase()}`;
  const visibleStatusOptions =
    role === "DOCTOR" ? STATUS_OPTIONS.filter((opt) => opt.key !== "PENDING") : STATUS_OPTIONS;

  return (
    <section className={styles.filterBar} aria-label="Bộ lọc lịch hẹn">
      <div className={styles.filterControls}>
        <div className={styles.dateFilterGroup}>
          <label htmlFor="appointment-period-filter" className={styles.dateLabel}>
            Xem theo
          </label>
          <select
            id="appointment-period-filter"
            className={styles.dateInput}
            value={period}
            onChange={(event) => onPeriodChange(event.target.value as AppointmentPeriod)}
          >
            {Object.entries(PERIOD_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <div className={styles.periodNavigation}>
            <button
              type="button"
              className={styles.periodStep}
              aria-label={`${periodLabel} trước`}
              onClick={() => onDateChange(range.previousDate)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <DateInput
              id="appointment-date-filter"
              value={date}
              onChange={(event) => {
                if (
                  event.currentTarget.validity.valid &&
                  /^\d{4}-\d{2}-\d{2}$/.test(event.currentTarget.value)
                ) {
                  onDateChange(event.currentTarget.value);
                }
              }}
              className={styles.dateInput}
              aria-label={dateLabel}
            />
            <button
              type="button"
              className={styles.periodStep}
              aria-label={`${periodLabel} sau`}
              onClick={() => onDateChange(range.nextDate)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          {!isCurrentPeriod && (
            <button type="button" onClick={() => onDateChange(today)} className={styles.quickBtn}>
              {period === "day" ? "Hôm nay" : `${periodLabel} này`}
            </button>
          )}
        </div>

        {/* Search input */}
        <div className={styles.searchGroup}>
          <label htmlFor="appointment-search" className={styles.srOnly}>
            Tìm theo tên bệnh nhân, bác sĩ hoặc lý do
          </label>
          <Search size={16} className={styles.searchIcon} aria-hidden="true" />
          <input
            id="appointment-search"
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Tìm theo tên bệnh nhân, bác sĩ hoặc lý do..."
            className={styles.searchInput}
            aria-label="Tìm kiếm lịch hẹn theo tên bệnh nhân, bác sĩ hoặc lý do"
          />
        </div>

        {isFiltered && (
          <Button type="button" variant="secondary" onClick={onReset} aria-label="Xóa bộ lọc">
            Đặt lại
          </Button>
        )}
      </div>
      {period !== "day" && (
        <p className={styles.periodRange} aria-live="polite">
          {formatVietnamDateShort(range.from)} đến{" "}
          {formatVietnamDateShort(new Date(Date.parse(range.to) - 1))} (giờ Việt Nam)
        </p>
      )}

      {/* Status Filter Tabs */}
      <select
        className={styles.mobileStatus}
        aria-label="Lọc theo trạng thái"
        value={status}
        onChange={(event) => onStatusChange(event.target.value as AppointmentFilterBarProps["status"])}
      >
        {visibleStatusOptions.map(({ key, label }) => (
          <option key={key} value={key}>
            {key === "ALL" ? "Tất cả trạng thái" : label}
          </option>
        ))}
      </select>
      <div className={styles.statusTabs} role="tablist" aria-label="Lọc theo trạng thái">
        {visibleStatusOptions.map((opt) => {
          const isActive = status === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onStatusChange(opt.key)}
              className={`${styles.statusTab} ${isActive ? styles.statusTabActive : ""}`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
