"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Stethoscope,
  UserCheck,
} from "lucide-react";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { freshness } from "../../lib/data/freshness";
import { formatUpdatedTime, useVisibleRefresh } from "../../lib/data/refresh";
import { useSession } from "../../lib/session/session-context";
import { type PaginatedData } from "../../lib/api/client";
import { Button, Skeleton, Alert } from "../../components/ui";
import { EmptyState, ErrorState } from "../../components/states";
import { StatusBadge } from "../../components/status-badge";
import {
  DashboardQueueSkeleton,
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

function toVietnamDateKey(dateOrIso: Date | string): string {
  const d = typeof dateOrIso === "string" ? new Date(dateOrIso) : dateOrIso;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const d = new Date(`${dateKey}T12:00:00+07:00`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return toVietnamDateKey(d);
}

function formatDateKeyShortVi(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  return y && m && d ? `${d}/${m}/${y}` : dateKey;
}

export function DoctorDashboard() {
  const session = useSession();
  const api = useSessionApiClient(session);
  const request = useRef(0);
  const [lastLoaded, setLastLoaded] = useState<{ date: string; time: number } | null>(null);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState<Date>(() => new Date());
  const todayStr = useMemo(() => toVietnamDateKey(now), [now]);
  const [selectedDate, setSelectedDate] = useState<string>(() => toVietnamDateKey(new Date()));
  const [recentActiveDate, setRecentActiveDate] = useState<{ dateKey: string; count: number } | null>(null);

  const selectedDateObj = useMemo(
    () => new Date(`${selectedDate}T12:00:00+07:00`),
    [selectedDate]
  );

  const loadData = useCallback(async (isBackground = false) => {
    if (session.status !== "authenticated") return;
    const version = ++request.current;
    setIsRefreshing(isBackground);
    setLoading(!isBackground);
    setError(null);
    try {
      const { startUtc, endUtc } = getVietnamDayRange(new Date(`${selectedDate}T12:00:00+07:00`));
      const res = await api.get<PaginatedData<AppointmentItem>>("/api/v1/appointments", {
        query: {
          from: startUtc,
          to: endUtc,
          page: 1,
          limit: 100,
          include: "names",
        },
      });
      if (request.current !== version) return;
      const items = res.data.items || [];
      setAppointments(items);
      setLastLoaded({ date: selectedDate, time: Date.now() });

      if (items.length === 0 && !isBackground) {
        try {
          const recentRes = await api.get<PaginatedData<AppointmentItem>>("/api/v1/appointments", {
            query: {
              page: 1,
              limit: 50,
              include: "names",
            },
          });
          if (request.current !== version) return;
          const allItems = (recentRes.data.items || []).filter((item) => item.status !== "PENDING");
          if (allItems.length > 0) {
            const countsByDate = new Map<string, number>();
            for (const appt of allItems) {
              try {
                const key = toVietnamDateKey(appt.scheduledStartAt);
                countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
              } catch {
                // ignore invalid date
              }
            }
            const latestEntry = Array.from(countsByDate.entries()).sort((a, b) =>
              b[0].localeCompare(a[0])
            )[0];
            if (latestEntry) {
              setRecentActiveDate({ dateKey: latestEntry[0], count: latestEntry[1] });
            }
          }
        } catch {
          // Optional discovery query failure is non-fatal
        }
      }
    } catch (caught: unknown) {
      if (request.current !== version) return;
      setError(
        caught instanceof Error
          ? caught.message
          : "Không thể tải danh sách ca khám của bác sĩ."
      );
    } finally {
      if (request.current === version) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [api, session.status, selectedDate]);

  useEffect(() => {
    if (session.status === "authenticated") {
      void loadData();
    } else {
      setAppointments([]);
    }
    return () => { request.current += 1; };
  }, [session.status, loadData]);

  const lastUpdated = lastLoaded?.date === selectedDate ? lastLoaded.time : 0;
  useVisibleRefresh({
    enabled: session.status === "authenticated" && !loading && !isRefreshing,
    query: selectedDate,
    maxAge: selectedDate === todayStr ? freshness.queue : freshness.appointments,
    interval: selectedDate === todayStr ? freshness.queue : undefined,
    lastSuccess: () => lastUpdated,
    refresh: () => loadData(Boolean(lastUpdated)),
  });

  const todayAppointments = useMemo(() => {
    return appointments.filter((item) => {
      if (item.status === "PENDING") return false;
      try {
        return toVietnamDateKey(item.scheduledStartAt) === selectedDate;
      } catch {
        return false;
      }
    });
  }, [appointments, selectedDate]);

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
        onRefresh={() => void loadData(Boolean(lastUpdated))}
      />

      {error && !lastUpdated && (
        <ErrorState message={error} onRetry={() => void loadData(false)} />
      )}
      {error && lastUpdated > 0 && (
        <div style={{ marginBottom: 16 }}>
          <Alert variant="warning" title="Dữ liệu chưa thể cập nhật">
            {error}. Đang hiển thị kết quả lúc {formatUpdatedTime(lastUpdated)}.
          </Alert>
        </div>
      )}

      {/* 2-column Layout: Primary Task (Lịch khám ưu tiên) vs Secondary Task (Thống kê tiến độ) */}
      <div className={styles.dashboardGrid}>
        {/* CỘT CHÍNH: Lịch khám hôm nay của bác sĩ */}
        <section className={styles.sectionCard} aria-labelledby="doctor-schedule-heading" aria-busy={loading || isRefreshing}>
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="doctor-schedule-heading">Lịch khám hôm nay</h2>
              <span className={styles.sectionSubtitle}>
                {formatVietnamDate(selectedDateObj)} · {loading ? "Đang tải số ca…" : `${statusCounts.total} ca khám được phân công`}
              </span>
            </div>
            <Link href="/appointments" className={styles.sectionActionLink}>
              Xem tất cả lịch hẹn <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          {/* Thanh điều hướng ngày ca trực thực tế (100% Real API Data) */}
          <div className={styles.dateNavToolbar} role="group" aria-label="Chọn ngày xem ca trực">
            <div className={styles.dateNavControls}>
              <button
                type="button"
                className={styles.dateStepBtn}
                onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
                aria-label="Ngày trước"
                title="Lùi 1 ngày"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <input
                type="date"
                className={styles.datePickerInput}
                value={selectedDate}
                aria-label="Ngày ca trực"
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
              />
              <button
                type="button"
                className={styles.dateStepBtn}
                onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
                aria-label="Ngày kế tiếp"
                title="Tiến 1 ngày"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
              {selectedDate !== todayStr && (
                <button
                  type="button"
                  className={styles.dateQuickPill}
                  onClick={() => setSelectedDate(todayStr)}
                >
                  Hôm nay
                </button>
              )}
            </div>

            {recentActiveDate && recentActiveDate.dateKey !== selectedDate && (
              <button
                type="button"
                className={styles.recentActiveDateBtn}
                onClick={() => setSelectedDate(recentActiveDate.dateKey)}
              >
                <Calendar size={13} aria-hidden="true" />
                <span>
                  Ca trực có lịch: {formatDateKeyShortVi(recentActiveDate.dateKey)} ({recentActiveDate.count} ca)
                </span>
              </button>
            )}
          </div>

          {loading ? (
            <DashboardQueueSkeleton doctor />
          ) : todayAppointments.length === 0 ? (
            <div className={styles.emptyScheduleBlock}>
              <EmptyState
                title="Không có ca khám nào hôm nay"
                message={
                  selectedDate === todayStr
                    ? "Hôm nay bạn không có lịch hẹn khám nào được phân công hoặc bệnh nhân đặt chỗ."
                    : `Không có lịch hẹn nào được phân công vào ngày ${formatDateKeyShortVi(selectedDate)}.`
                }
                action={
                  recentActiveDate && recentActiveDate.dateKey !== selectedDate
                    ? {
                        label: `Xem ${recentActiveDate.count} ca khám ngày ${formatDateKeyShortVi(recentActiveDate.dateKey)}`,
                        onClick: () => setSelectedDate(recentActiveDate.dateKey),
                      }
                    : {
                        label: "Xem tất cả lịch hẹn",
                        href: "/appointments",
                      }
                }
              />
            </div>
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

        {/* CỘT PHỤ: Thống kê tiến độ ca khám hôm nay (Text breakdown + Progress bar) */}
        <aside className={styles.sectionCard} aria-labelledby="doctor-summary-heading">
          <div className={styles.sectionHeader}>
            <h2 id="doctor-summary-heading">Tiến độ hôm nay</h2>
            <span className={styles.totalCountBadge}>
              Tổng: {loading && appointments.length === 0 ? "..." : statusCounts.total}
            </span>
          </div>

          {/* Multi-segment visual progress bar */}
          <div className={styles.progressTrack} aria-hidden="true">
            {statusCounts.total > 0 ? (
              <>
                {statusCounts.completed > 0 && (
                  <div
                    className={styles.progressSegCompleted}
                    style={{ width: `${(statusCounts.completed / statusCounts.total) * 100}%` }}
                  />
                )}
                {statusCounts.checkedIn > 0 && (
                  <div
                    className={styles.progressSegCheckedIn}
                    style={{ width: `${(statusCounts.checkedIn / statusCounts.total) * 100}%` }}
                  />
                )}
                {statusCounts.confirmed > 0 && (
                  <div
                    className={styles.progressSegConfirmed}
                    style={{ width: `${(statusCounts.confirmed / statusCounts.total) * 100}%` }}
                  />
                )}
              </>
            ) : (
              <div className={styles.progressSegEmpty} />
            )}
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
