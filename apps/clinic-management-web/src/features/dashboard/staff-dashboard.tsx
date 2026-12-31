"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Calendar, CheckCircle2, ChevronLeft, ChevronRight, UserCheck, XCircle } from "lucide-react";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { freshness } from "../../lib/data/freshness";
import { formatUpdatedTime, useVisibleRefresh } from "../../lib/data/refresh";
import { useSession } from "../../lib/session/session-context";
import { type PaginatedData } from "../../lib/api/client";
import { Button, ConfirmModal, Skeleton, Alert } from "../../components/ui";
import { EmptyState, ErrorState } from "../../components/states";
import { StatusBadge } from "../../components/status-badge";
import {
  DashboardQueueSkeleton,
  TodayScheduleSummary,
  formatVietnamDate,
  formatVietnamTime,
  formatPatientDisplay,
} from "./today-schedule-summary";
import { getVietnamTodayISO } from "../../lib/formatting/date-time";
import styles from "./dashboard.module.css";
import { DateInput } from "../../components/ui/date-input";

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

interface DayVolume {
  dateLabel: string;
  count: number;
  isToday: boolean;
}

function shiftIsoDate(dateIso: string, deltaDays: number): string {
  const base = new Date(`${dateIso}T00:00:00+07:00`);
  const next = new Date(base.getTime() + deltaDays * 86400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(next);
}

export function StaffDashboard() {
  const session = useSession();
  const api = useSessionApiClient(session);
  const request = useRef(0);
  const [lastLoaded, setLastLoaded] = useState<{ date: string; time: number } | null>(null);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState<Date>(() => new Date());
  const todayStr = useMemo(() => getVietnamTodayISO(now), [now]);
  const [selectedDate, setSelectedDate] = useState<string>(() => getVietnamTodayISO());
  const [queueTab, setQueueTab] = useState<"ALL" | "CONFIRMED" | "PENDING">("ALL");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const actionBusyRef = useRef(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    appointment: AppointmentItem;
    type: "confirm" | "check-in";
  } | null>(null);

  const selectedDateObj = useMemo(() => new Date(`${selectedDate}T00:00:00+07:00`), [selectedDate]);
  const isTodaySelected = selectedDate === todayStr;

  const loadData = useCallback(async (isBackground = false) => {
    if (session.status !== "authenticated") return;
    const version = ++request.current;
    setIsRefreshing(isBackground);
    setLoading(!isBackground);
    setError(null);
    try {
      const startUtc = new Date(`${selectedDate}T00:00:00+07:00`).toISOString();
      const endUtc = new Date(Date.parse(startUtc) + 86400_000).toISOString();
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
    } catch (caught: unknown) {
      if (request.current !== version) return;
      setError(
        caught instanceof Error
          ? caught.message
          : "Không thể tải dữ liệu hàng đợi tiếp đón."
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
    enabled: session.status === "authenticated" && !loading && !isRefreshing && !actionBusyId && !confirmAction,
    query: selectedDate,
    maxAge: selectedDate === todayStr ? freshness.queue : freshness.appointments,
    interval: selectedDate === todayStr ? freshness.queue : undefined,
    lastSuccess: () => lastUpdated,
    refresh: () => loadData(Boolean(lastUpdated)),
  });

  const handleQuickStaffAction = async () => {
    if (!confirmAction || actionBusyRef.current) return;
    actionBusyRef.current = true;
    const { appointment, type } = confirmAction;
    setActionBusyId(appointment.id);
    setActionNotice(null);
    try {
      const endpoint =
        type === "confirm"
          ? `/api/v1/appointments/${encodeURIComponent(appointment.id)}/confirm`
          : `/api/v1/appointments/${encodeURIComponent(appointment.id)}/check-in`;
      const idempotencyKey = `staff-dash-${type}-${appointment.id}-${Date.now()}`;
      const res = await api.patch<AppointmentItem>(endpoint, {
        body: {},
        headers: { "Idempotency-Key": idempotencyKey },
      });
      setAppointments((prev) =>
        prev.map((item) => (item.id === appointment.id ? { ...item, ...res.data } : item))
      );
      const pName = formatPatientDisplay(
        appointment.patientName || appointment.patientSummary?.fullName,
        appointment.patientId
      );
      setActionNotice(
        type === "confirm"
          ? `Đã xác nhận lịch hẹn của ${pName} thành công.`
          : `Đã Check-in tiếp đón ${pName} vào hàng đợi chờ bác sĩ khám.`
      );
      setConfirmAction(null);
      void loadData(true);
    } catch (caught: unknown) {
      setError(
        caught instanceof Error ? caught.message : "Không thể cập nhật trạng thái lịch hẹn."
      );
      setConfirmAction(null);
    } finally {
      actionBusyRef.current = false;
      setActionBusyId(null);
    }
  };

  const todayAppointments = useMemo(() => {
    return appointments.filter((item) => {
      try {
        const itemDate = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Ho_Chi_Minh",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(item.scheduledStartAt));
        return itemDate === selectedDate;
      } catch {
        return false;
      }
    });
  }, [appointments, selectedDate]);

  // Hàng đợi cần xử lý của nhân viên: PENDING (cần xác nhận) + CONFIRMED (cần đón tiếp/check-in)
  const pendingAppointments = useMemo(() => {
    return appointments.filter((item) => item.status === "PENDING");
  }, [appointments]);

  const confirmedTodayAppointments = useMemo(() => {
    return todayAppointments.filter((item) => item.status === "CONFIRMED");
  }, [todayAppointments]);

  const actionQueue = useMemo(() => {
    if (queueTab === "CONFIRMED") return confirmedTodayAppointments;
    if (queueTab === "PENDING") return pendingAppointments;
    return [...confirmedTodayAppointments, ...pendingAppointments];
  }, [queueTab, confirmedTodayAppointments, pendingAppointments]);

  // Thống kê ngày hôm nay
  const stats = useMemo(() => {
    const waiting = todayAppointments.filter((a) =>
      ["PENDING", "CONFIRMED", "CHECKED_IN"].includes(a.status)
    ).length;
    const completed = todayAppointments.filter((a) => a.status === "COMPLETED").length;
    const cancelled = todayAppointments.filter((a) =>
      ["CANCELLED", "NO_SHOW"].includes(a.status)
    ).length;

    return {
      total: todayAppointments.length,
      waiting,
      completed,
      cancelled,
    };
  }, [todayAppointments]);

  // Biểu đồ lượt khám 7 ngày thực tế
  const dayVolumes = useMemo<DayVolume[]>(() => {
    const result: DayVolume[] = [];
    const today = new Date(now);

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateKey = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(d);

      const dayName = new Intl.DateTimeFormat("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        weekday: "short",
      }).format(d);

      const count = appointments.filter((item) => {
        try {
          const itemDate = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Ho_Chi_Minh",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(new Date(item.scheduledStartAt));
          return itemDate === dateKey;
        } catch {
          return false;
        }
      }).length;

      result.push({
        dateLabel: dayName,
        count,
        isToday: i === 0,
      });
    }
    return result;
  }, [appointments, now]);

  const maxVolume = Math.max(1, ...dayVolumes.map((d) => d.count));

  return (
    <div className={styles.container}>
      <TodayScheduleSummary
        session={session}
        loading={isRefreshing || loading}
        onRefresh={() => void loadData(Boolean(lastUpdated))}
      >
        <div className={styles.shiftNavigator} aria-label="Điều hướng ngày tiếp đón">
          <div className={styles.shiftDateGroup}>
            <Calendar size={15} aria-hidden="true" className={styles.shiftCalendarIcon} />
            <span className={styles.shiftDateLabel}>
              {isTodaySelected ? "Ca trực hôm nay:" : "Ca trực ngày:"}{" "}
              <strong>{formatVietnamDate(selectedDateObj)}</strong>
            </span>
          </div>
          <div className={styles.shiftNavControls}>
            <button
              type="button"
              className={styles.shiftNavBtn}
              onClick={() => setSelectedDate((d) => shiftIsoDate(d, -1))}
              title="Xem ca trực ngày hôm trước"
            >
              <ChevronLeft size={15} aria-hidden="true" />
              <span>Hôm trước</span>
            </button>
            <button
              type="button"
              className={`${styles.shiftNavBtn} ${isTodaySelected ? styles.shiftNavBtnActive : ""}`}
              onClick={() => setSelectedDate(todayStr)}
              disabled={isTodaySelected}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className={styles.shiftNavBtn}
              onClick={() => setSelectedDate((d) => shiftIsoDate(d, 1))}
              title="Xem ca trực ngày tiếp theo"
            >
              <span>Hôm sau</span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
            <DateInput
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className={styles.shiftDateInput}
              aria-label="Chọn ngày điều phối"
            />
          </div>
        </div>
      </TodayScheduleSummary>

      {actionNotice && (
        <div style={{ marginBottom: 16 }}>
          <Alert variant="success" title="Cập nhật hàng đợi thành công" onClose={() => setActionNotice(null)}>
            {actionNotice}
          </Alert>
        </div>
      )}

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

      {/* 2-column Layout: Cột chính là Hàng đợi cần xử lý (Queue PENDING + CONFIRMED) */}
      <div className={styles.dashboardGrid}>
        {/* CỘT CHÍNH: Hàng đợi cần xử lý (Queue) */}
        <section className={styles.sectionCard} aria-labelledby="staff-queue-heading" aria-busy={loading || isRefreshing}>
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="staff-queue-heading">Hàng đợi cần xử lý</h2>
              <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>
                {confirmedTodayAppointments.length} bệnh nhân cần tiếp đón · {pendingAppointments.length} lịch chờ duyệt
              </span>
            </div>
            <Link href="/appointments" className={styles.sectionActionLink} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              Quản lý lịch hẹn <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          {/* Filter Tab cho Queue */}
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Button
              variant={queueTab === "ALL" ? "primary" : "secondary"}
              size="sm"
              onClick={() => setQueueTab("ALL")}
            >
              Tất cả ({confirmedTodayAppointments.length + pendingAppointments.length})
            </Button>
            <Button
              variant={queueTab === "CONFIRMED" ? "primary" : "secondary"}
              size="sm"
              onClick={() => setQueueTab("CONFIRMED")}
            >
              Cần tiếp đón hôm nay ({confirmedTodayAppointments.length})
            </Button>
            <Button
              variant={queueTab === "PENDING" ? "primary" : "secondary"}
              size="sm"
              onClick={() => setQueueTab("PENDING")}
            >
              Chờ xác nhận ({pendingAppointments.length})
            </Button>
          </div>

          {loading ? (
            <DashboardQueueSkeleton />
          ) : actionQueue.length === 0 ? (
            <EmptyState
              title="Hàng đợi đã được xử lý hết"
              message="Hiện không có lịch hẹn nào cần tiếp đón hoặc đang chờ xác nhận."
              action={{
                label: "Quản lý lịch hẹn",
                href: "/appointments",
              }}
            />
          ) : (
            <div className={styles.queueList}>
              {actionQueue.slice(0, 10).map((item) => (
                <article
                  key={item.id}
                  className={`${styles.queueCard} ${
                    item.status === "CONFIRMED"
                      ? styles.queueCardConfirmed
                      : styles.queueCardPending
                  }`}
                >
                  <div className={styles.queueCardInfo}>
                    <div className={styles.queueCardHeader}>
                      <span className={styles.queueTime}>
                        {formatVietnamTime(item.scheduledStartAt)} – {formatVietnamTime(item.scheduledEndAt)}
                      </span>
                      <StatusBadge status={item.status} size="sm" />
                    </div>
                    <div className={styles.queuePatient}>
                      {formatPatientDisplay(item.patientName || item.patientSummary?.fullName, item.patientId)}
                    </div>
                    <div className={styles.queueMeta}>
                      <span>
                        {item.doctorName || item.doctorSummary?.displayName || "Bác sĩ phụ trách"}
                        {(item.specialtyName || item.specialtySummary?.name)
                          ? ` · ${item.specialtyName || item.specialtySummary?.name}`
                          : ""}
                      </span>
                      {item.reason ? <span>· Lý do: {item.reason}</span> : null}
                    </div>
                  </div>

                  <div className={styles.queueActions} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {item.status === "CONFIRMED" ? (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={actionBusyId === item.id}
                        onClick={() => setConfirmAction({ appointment: item, type: "check-in" })}
                      >
                        <UserCheck size={14} aria-hidden="true" />
                        <span>{actionBusyId === item.id ? "Đang lưu…" : "Check-in tiếp đón"}</span>
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={actionBusyId === item.id}
                        onClick={() => setConfirmAction({ appointment: item, type: "confirm" })}
                      >
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>{actionBusyId === item.id ? "Đang lưu…" : "Xác nhận lịch"}</span>
                      </Button>
                    )}
                    <Link href={`/appointments?id=${encodeURIComponent(item.id)}`}>
                      <Button variant="secondary" size="sm">
                        Chi tiết
                      </Button>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* CỘT PHỤ: Tiến độ tiếp đón, Xu hướng 7 ngày & Lối tắt ca trực bác sĩ */}
        <aside style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* Thống kê tổng quan ngày dạng danh sách chuẩn */}
          <section className={styles.sectionCard} aria-labelledby="staff-summary-heading">
            <div className={styles.sectionHeader}>
              <h2 id="staff-summary-heading">Tiến độ tiếp đón</h2>
              <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>
                Hôm nay
              </span>
            </div>

            <div className={styles.summaryList}>
              <div className={styles.summaryItem}>
                <div className={styles.summaryItemLabel}>
                  <span className={styles.summaryDot} style={{ background: "var(--ink)" }} aria-hidden="true" />
                  <span>Lịch khám hôm nay</span>
                </div>
                <span className={styles.summaryItemCount}>
                  {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : stats.total}
                </span>
              </div>

              <div className={styles.summaryItem}>
                <div className={styles.summaryItemLabel}>
                  <span className={styles.summaryDot} style={{ background: "var(--primary)" }} aria-hidden="true" />
                  <span>Đang chờ tiếp đón</span>
                </div>
                <span className={styles.summaryItemCount} style={{ color: "var(--primary)" }}>
                  {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : stats.waiting}
                </span>
              </div>

              <div className={styles.summaryItem}>
                <div className={styles.summaryItemLabel}>
                  <span className={styles.summaryDot} style={{ background: "var(--success)" }} aria-hidden="true" />
                  <span>Đã hoàn thành</span>
                </div>
                <span className={styles.summaryItemCount} style={{ color: "var(--success)" }}>
                  {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : stats.completed}
                </span>
              </div>

              <div className={styles.summaryItem}>
                <div className={styles.summaryItemLabel}>
                  <span className={styles.summaryDot} style={{ background: "var(--danger)" }} aria-hidden="true" />
                  <span>Đã hủy / Vắng mặt</span>
                </div>
                <span className={styles.summaryItemCount} style={{ color: "var(--danger)" }}>
                  {loading && appointments.length === 0 ? <Skeleton height={20} width={24} /> : stats.cancelled}
                </span>
              </div>
            </div>
          </section>

          {/* 7-day Volume Overview */}
          <section className={styles.sectionCard} aria-labelledby="volume-heading">
            <div className={styles.sectionHeader}>
              <h2 id="volume-heading">Xu hướng 7 ngày</h2>
              <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>Lượt khám/ngày</span>
            </div>

            <div
              className={styles.chartContainer}
              role="img"
              aria-label="Biểu đồ lượt khám 7 ngày gần đây"
            >
              {dayVolumes.map((item, idx) => {
                const heightPercent = Math.max(8, (item.count / maxVolume) * 100);
                return (
                  <div key={idx} className={styles.chartBarWrapper}>
                    <span className={styles.chartCount}>{item.count}</span>
                    <div
                      className={`${styles.chartBar} ${
                        item.isToday ? styles.chartBarActive : ""
                      }`}
                      style={{ height: `${heightPercent}%` }}
                    />
                    <span className={styles.chartLabel}>{item.dateLabel}</span>
                  </div>
                );
              })}
            </div>
            <p style={{ fontSize: "0.75rem", color: "var(--muted)", margin: 0, textAlign: "center" }}>
              Số liệu cập nhật theo ca trực trong ngày
            </p>
          </section>

          {/* Quick Info & Lối tắt Bác sĩ trực */}
          <section className={styles.sectionCard} aria-labelledby="doctor-schedules-heading">
            <div className={styles.sectionHeader}>
              <h2 id="doctor-schedules-heading">Bác sĩ &amp; Ca trực</h2>
              <Link href="/doctors" className={styles.sectionActionLink} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                Xem lịch <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
            <p style={{ fontSize: "0.875rem", color: "var(--muted)", margin: 0 }}>
              Kiểm tra ca làm việc của bác sĩ hoặc tra cứu khung giờ khám còn trống hôm nay.
            </p>
            <Link href="/doctors" style={{ width: "100%", display: "block" }}>
              <Button variant="secondary" style={{ width: "100%" }}>
                Tra cứu lịch bác sĩ
              </Button>
            </Link>
          </section>
        </aside>
      </div>

      <ConfirmModal
        isOpen={Boolean(confirmAction)}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => void handleQuickStaffAction()}
        title={
          confirmAction?.type === "check-in"
            ? "Xác nhận tiếp đón (Check-in)"
            : "Xác nhận duyệt lịch hẹn"
        }
        description={
          confirmAction
            ? confirmAction.type === "check-in"
              ? `Ghi nhận bệnh nhân ${formatPatientDisplay(
                  confirmAction.appointment.patientName ||
                    confirmAction.appointment.patientSummary?.fullName,
                  confirmAction.appointment.patientId
                )} (${formatVietnamTime(
                  confirmAction.appointment.scheduledStartAt
                )} – ${formatVietnamTime(
                  confirmAction.appointment.scheduledEndAt
                )}) đã có mặt tại phòng khám và chuyển vào hàng đợi chờ bác sĩ khám?`
              : `Xác nhận duyệt lịch hẹn khám cho bệnh nhân ${formatPatientDisplay(
                  confirmAction.appointment.patientName ||
                    confirmAction.appointment.patientSummary?.fullName,
                  confirmAction.appointment.patientId
                )} (${formatVietnamTime(
                  confirmAction.appointment.scheduledStartAt
                )} – ${formatVietnamTime(confirmAction.appointment.scheduledEndAt)})?`
            : ""
        }
        confirmLabel={
          confirmAction?.type === "check-in" ? "Xác nhận Check-in" : "Xác nhận lịch hẹn"
        }
        cancelLabel="Quay lại"
        variant="primary"
        isLoading={Boolean(actionBusyId)}
      />
    </div>
  );
}
