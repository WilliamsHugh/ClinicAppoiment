"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  Stethoscope,
  UserCheck,
} from "lucide-react";
import { useSession } from "../../lib/session/session-context";
import { createBrowserApiClient, type PaginatedData } from "../../lib/api/client";
import { Button, Skeleton, Alert } from "../../components/ui";
import { EmptyState, ErrorState } from "../../components/states";
import { StatusBadge } from "../../components/status-badge";
import {
  TodayScheduleSummary,
  formatVietnamDate,
  formatVietnamTime,
  formatPatientDisplay,
} from "./today-schedule-summary";
import { getVietnamDayRange } from "../../lib/formatting/date-time";
import styles from "./dashboard.module.css";

export interface AppointmentItem {
  id: string;
  patientId: string;
  doctorId: string;
  specialtyId?: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  status: "PENDING" | "CONFIRMED" | "CHECKED_IN" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  reason?: string;
  patientName?: string;
  doctorName?: string;
  specialtyName?: string;
  patientSummary?: { id: string; fullName?: string | null } | null;
  doctorSummary?: { id: string; displayName?: string | null } | null;
  specialtySummary?: { id: string; name?: string | null } | null;
}

export function DoctorDashboard() {
  const session = useSession();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState<Date>(() => new Date());

  const loadData = useCallback(async (isBackground = false) => {
    if (session.status !== "authenticated") return;
    if (isBackground) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const api = createBrowserApiClient(session);
      const { startUtc, endUtc } = getVietnamDayRange();
      const res = await api.get<PaginatedData<AppointmentItem>>("/api/v1/appointments", {
        query: {
          from: startUtc,
          to: endUtc,
          page: 1,
          limit: 100,
          include: "names",
        },
      });
      const items = res.data.items || [];
      setAppointments(items);
    } catch (caught: unknown) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Không thể tải danh sách ca khám của bác sĩ."
      );
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [session]);

  useEffect(() => {
    if (session.status === "authenticated") {
      void loadData();
    } else {
      setAppointments([]);
    }
  }, [session.status, session.identity?.id, loadData]);

  // Lọc lịch hẹn hôm nay theo giờ Việt Nam
  const todayStr = useMemo(() => {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }, [now]);

  const todayAppointments = useMemo(() => {
    return appointments.filter((item) => {
      try {
        const itemDate = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Ho_Chi_Minh",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(item.scheduledStartAt));
        return itemDate === todayStr;
      } catch {
        return false;
      }
    });
  }, [appointments, todayStr]);

  // Phân loại và sắp xếp ưu tiên cho Bác sĩ:
  // 1. CHECKED_IN (Bệnh nhân đã có mặt, sẵn sàng vào khám ngay)
  // 2. CONFIRMED (Bệnh nhân sắp tới trong ngày)
  // 3. PENDING (Đang chờ xử lý)
  // 4. COMPLETED (Đã khám xong)
  // 5. CANCELLED / NO_SHOW
  const sortedAppointments = useMemo(() => {
    const list = [...todayAppointments];
    const priorityOrder: Record<AppointmentItem["status"], number> = {
      CHECKED_IN: 1,
      CONFIRMED: 2,
      PENDING: 3,
      COMPLETED: 4,
      CANCELLED: 5,
      NO_SHOW: 6,
    };

    return list.sort((a, b) => {
      const diff = priorityOrder[a.status] - priorityOrder[b.status];
      if (diff !== 0) return diff;
      return new Date(a.scheduledStartAt).getTime() - new Date(b.scheduledStartAt).getTime();
    });
  }, [todayAppointments]);

  // Thống kê số lượng thực tế
  const statusCounts = useMemo(() => {
    const checkedIn = todayAppointments.filter((a) => a.status === "CHECKED_IN").length;
    const confirmed = todayAppointments.filter((a) => a.status === "CONFIRMED").length;
    const pending = todayAppointments.filter((a) => a.status === "PENDING").length;
    const completed = todayAppointments.filter((a) => a.status === "COMPLETED").length;
    const cancelledOrNoShow = todayAppointments.filter((a) =>
      ["CANCELLED", "NO_SHOW"].includes(a.status)
    ).length;

    return {
      total: todayAppointments.length,
      checkedIn,
      confirmed,
      pending,
      completed,
      cancelledOrNoShow,
    };
  }, [todayAppointments]);

  const checkedInList = useMemo(
    () => sortedAppointments.filter((a) => a.status === "CHECKED_IN"),
    [sortedAppointments]
  );
  const upcomingList = useMemo(
    () => sortedAppointments.filter((a) => a.status !== "CHECKED_IN"),
    [sortedAppointments]
  );

  return (
    <div className={styles.container}>
      <TodayScheduleSummary
        session={session}
        loading={isRefreshing || loading}
        onRefresh={() => void loadData(false)}
      />

      {error && appointments.length === 0 && (
        <ErrorState message={error} onRetry={() => void loadData(false)} />
      )}
      {error && appointments.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Alert variant="warning" title="Dữ liệu chưa thể cập nhật">
            {error}. Đang hiển thị danh sách ca khám đã lưu gần nhất.
          </Alert>
        </div>
      )}

      {/* Dải 4 Thẻ Chỉ số Ca trực (KPI Summary Strip) */}
      <div className={styles.kpiStrip} aria-label="Thống kê nhanh ca trực hôm nay">
        <div className={`${styles.kpiCard} ${styles.kpiCardBlue}`}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Tổng lịch hẹn hôm nay</span>
            <span className={`${styles.kpiIconBox} ${styles.kpiIconBlue}`} aria-hidden="true">
              <Calendar size={18} />
            </span>
          </div>
          <div className={styles.kpiValue}>
            {loading && appointments.length === 0 ? <Skeleton height={30} width={44} /> : statusCounts.total}
          </div>
          <span className={styles.kpiSubtext}>Ca khám được phân công trong ngày</span>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardCyan}`}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Đang chờ vào khám</span>
            <span className={`${styles.kpiIconBox} ${styles.kpiIconCyan}`} aria-hidden="true">
              <UserCheck size={18} />
            </span>
          </div>
          <div className={styles.kpiValue}>
            {loading && appointments.length === 0 ? <Skeleton height={30} width={44} /> : statusCounts.checkedIn}
          </div>
          <span className={styles.kpiSubtext}>Bệnh nhân đã check-in tại quầy</span>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardIndigo}`}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Lịch hẹn sắp tới</span>
            <span className={`${styles.kpiIconBox} ${styles.kpiIconIndigo}`} aria-hidden="true">
              <Clock size={18} />
            </span>
          </div>
          <div className={styles.kpiValue}>
            {loading && appointments.length === 0 ? <Skeleton height={30} width={44} /> : statusCounts.confirmed}
          </div>
          <span className={styles.kpiSubtext}>Ca khám đã xác nhận khung giờ</span>
        </div>

        <div className={`${styles.kpiCard} ${styles.kpiCardGreen}`}>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Đã hoàn tất khám</span>
            <span className={`${styles.kpiIconBox} ${styles.kpiIconGreen}`} aria-hidden="true">
              <CheckCircle2 size={18} />
            </span>
          </div>
          <div className={styles.kpiValue}>
            {loading && appointments.length === 0 ? <Skeleton height={30} width={44} /> : statusCounts.completed}
          </div>
          <span className={styles.kpiSubtext}>Đã lưu hồ sơ bệnh án hoàn chỉnh</span>
        </div>
      </div>

      {/* 2-column Layout: Primary Task (Lịch khám ưu tiên) vs Secondary Task (Thống kê tiến độ) */}
      <div className={styles.dashboardGrid}>
        {/* CỘT CHÍNH: Lịch khám hôm nay của bác sĩ */}
        <section className={styles.sectionCard} aria-labelledby="doctor-schedule-heading">
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="doctor-schedule-heading">Lịch khám hôm nay</h2>
              <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>
                {formatVietnamDate(now)} · {statusCounts.total} ca khám được phân công
              </span>
            </div>
            <Link href="/appointments" className={styles.sectionActionLink} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              Xem tất cả lịch hẹn <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          {loading ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <Skeleton height={60} width="100%" />
              <Skeleton height={60} width="100%" />
              <Skeleton height={60} width="100%" />
            </div>
          ) : todayAppointments.length === 0 ? (
            <EmptyState
              title="Không có ca khám nào hôm nay"
              message="Hôm nay bạn không có lịch hẹn khám nào được phân công hoặc bệnh nhân đặt chỗ."
              action={{
                label: "Xem tất cả lịch hẹn",
                href: "/appointments",
              }}
            />
          ) : (
            <div className={styles.queueList}>
              {/* Nhóm ưu tiên cao nhất: Bệnh nhân đã check-in đang chờ ngoài phòng khám */}
              {checkedInList.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: "0.8125rem",
                        fontWeight: 700,
                        color: "var(--info)",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                      }}
                    >
                      <Clock size={14} aria-hidden="true" /> Bệnh nhân đang chờ khám ({checkedInList.length})
                    </span>
                  </div>

                  {checkedInList.map((item) => {
                    const pDisplay = formatPatientDisplay(
                      item.patientName || item.patientSummary?.fullName,
                      item.patientId
                    );
                    const initials = pDisplay
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(-2)
                      .map((w) => w[0]?.toUpperCase() ?? "")
                      .join("") || "BN";
                    return (
                      <article
                        key={item.id}
                        className={`${styles.queueCard} ${styles.queueCardCheckedIn}`}
                      >
                        <div className={styles.queueCardLeft}>
                          <div className={`${styles.patientAvatarBadge} ${styles.patientAvatarCheckedIn}`} aria-hidden="true">
                            {initials}
                          </div>
                          <div className={styles.queueCardInfo}>
                            <div className={styles.queueCardHeader}>
                              <span className={styles.queueTime}>
                                {formatVietnamTime(item.scheduledStartAt)} – {formatVietnamTime(item.scheduledEndAt)}
                              </span>
                              <StatusBadge status={item.status} size="sm" />
                            </div>
                            <div className={styles.queuePatient}>{pDisplay}</div>
                            <div className={styles.queueMeta}>
                              <span>{item.specialtyName || item.specialtySummary?.name || "Khám lâm sàng"}</span>
                              {item.reason ? <span>· Lý do: {item.reason}</span> : null}
                            </div>
                          </div>
                        </div>

                        <div className={styles.queueActions}>
                          <Link href={`/medical-records?appointmentId=${encodeURIComponent(item.id)}`}>
                            <Button variant="primary" size="sm">
                              <Stethoscope size={14} aria-hidden="true" />
                              <span>Khám bệnh</span>
                            </Button>
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Nhóm tiếp theo: Các ca khám sắp tới trong ngày */}
              {upcomingList.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: checkedInList.length ? 12 : 0 }}>
                  {checkedInList.length > 0 && (
                    <span
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 700,
                        color: "var(--muted)",
                        textTransform: "uppercase",
                        letterSpacing: "0.05em",
                        padding: "4px 0",
                      }}
                    >
                      Lịch khám tiếp theo trong ngày
                    </span>
                  )}

                  {upcomingList.map((item) => {
                    const pDisplay = formatPatientDisplay(
                      item.patientName || item.patientSummary?.fullName,
                      item.patientId
                    );
                    const initials = pDisplay
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(-2)
                      .map((w) => w[0]?.toUpperCase() ?? "")
                      .join("") || "BN";
                    return (
                      <article
                        key={item.id}
                        className={`${styles.queueCard} ${
                          item.status === "CONFIRMED"
                            ? styles.queueCardConfirmed
                            : item.status === "PENDING"
                            ? styles.queueCardPending
                            : ""
                        }`}
                      >
                        <div className={styles.queueCardLeft}>
                          <div className={styles.patientAvatarBadge} aria-hidden="true">
                            {initials}
                          </div>
                          <div className={styles.queueCardInfo}>
                            <div className={styles.queueCardHeader}>
                              <span className={styles.queueTime}>
                                {formatVietnamTime(item.scheduledStartAt)} – {formatVietnamTime(item.scheduledEndAt)}
                              </span>
                              <StatusBadge status={item.status} size="sm" />
                            </div>
                            <div className={styles.queuePatient}>{pDisplay}</div>
                            <div className={styles.queueMeta}>
                              <span>{item.specialtyName || item.specialtySummary?.name || "Khám lâm sàng"}</span>
                              {item.reason ? <span>· Lý do: {item.reason}</span> : null}
                            </div>
                          </div>
                        </div>

                        <div className={styles.queueActions}>
                          {item.status === "COMPLETED" ? (
                            <Link href={`/medical-records?appointmentId=${encodeURIComponent(item.id)}`}>
                              <Button variant="secondary" size="sm">
                                <span>Xem bệnh án</span>
                                <ChevronRight size={14} aria-hidden="true" />
                              </Button>
                            </Link>
                          ) : (
                            <Link href={`/appointments?id=${encodeURIComponent(item.id)}`}>
                              <Button variant="secondary" size="sm">
                                <span>Chi tiết</span>
                                <ChevronRight size={14} aria-hidden="true" />
                              </Button>
                            </Link>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* CỘT PHỤ: Thống kê tiến độ ca khám hôm nay (Text breakdown) */}
        <aside className={styles.sectionCard} aria-labelledby="doctor-summary-heading">
          <div className={styles.sectionHeader}>
            <h2 id="doctor-summary-heading">Tiến độ hôm nay</h2>
            <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>
              Tổng: {loading && appointments.length === 0 ? "..." : statusCounts.total}
            </span>
          </div>

          <div className={styles.summaryList}>
            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "var(--info)" }} aria-hidden="true" />
                <span>Đang chờ khám (đã check-in)</span>
              </div>
              <span className={styles.summaryItemCount} style={{ color: "var(--info)" }}>
                {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : statusCounts.checkedIn}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "var(--primary)" }} aria-hidden="true" />
                <span>Sắp tới (đã xác nhận)</span>
              </div>
              <span className={styles.summaryItemCount}>
                {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : statusCounts.confirmed}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "var(--success)" }} aria-hidden="true" />
                <span>Đã khám xong (hoàn tất)</span>
              </div>
              <span className={styles.summaryItemCount} style={{ color: "var(--success)" }}>
                {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : statusCounts.completed}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "var(--warning)" }} aria-hidden="true" />
                <span>Chờ xác nhận</span>
              </div>
              <span className={styles.summaryItemCount} style={{ color: "var(--warning)" }}>
                {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : statusCounts.pending}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "var(--danger)" }} aria-hidden="true" />
                <span>Đã hủy / vắng mặt</span>
              </div>
              <span className={styles.summaryItemCount} style={{ color: "var(--muted)" }}>
                {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : statusCounts.cancelledOrNoShow}
              </span>
            </div>
          </div>

          <div style={{ marginTop: 8, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
            <p style={{ fontSize: "0.8125rem", color: "var(--muted)", margin: "0 0 12px 0" }}>
              Cần cập nhật hoặc xem ca trực cá nhân trong tuần?
            </p>
            <Link href="/doctors" style={{ width: "100%", display: "block" }}>
              <Button variant="secondary" style={{ width: "100%" }}>
                Xem ca trực của tôi
              </Button>
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
