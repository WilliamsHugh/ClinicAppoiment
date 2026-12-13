"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, ArrowRight } from "lucide-react";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { useSession } from "../../lib/session/session-context";
import { type PaginatedData } from "../../lib/api/client";
import { Badge, Button, Skeleton, Alert } from "../../components/ui";
import {
  formatClientCheckedAt,
  getSystemServiceStatus,
  isSystemAllHealthy,
  SYSTEM_SERVICES,
  type SystemHealth,
} from "../health/health";
import { ServiceStatusBadge } from "../health/service-status-badge";
import { TodayScheduleSummary } from "./today-schedule-summary";
import styles from "./dashboard.module.css";

interface AdminUserItem {
  id: string;
  fullName?: string;
  email?: string;
  role?: "PATIENT" | "DOCTOR" | "STAFF" | "ADMIN";
  status?: "ACTIVE" | "INACTIVE" | "LOCKED";
}

interface UserSummary {
  total: number;
  doctors: number;
  staff: number;
  admins: number;
  patients: number;
  workforce: AdminUserItem[];
}

const SERVICE_DESCRIPTIONS: Record<string, string> = {
  "api-gateway": "Định tuyến bảo mật, kiểm soát phiên đăng nhập & phân quyền truy cập",
  users: "Xác thực đa nhân tố (TOTP), quản lý tài khoản & hồ sơ bệnh nhân",
  doctors: "Quản lý danh mục chuyên khoa, hồ sơ bác sĩ & khung giờ khám",
  appointments: "Điều phối đặt lịch, hàng đợi tiếp đón & trạng thái ca khám",
  medicalRecords: "Lưu trữ bệnh án điện tử, đơn thuốc & cấp quyền lâm sàng",
  notifications: "Phân phối thông báo thời gian thực & sự kiện vận hành",
};

export const STATIC_SYSTEM_SERVICES = SYSTEM_SERVICES;

export function AdminDashboard() {
  const session = useSession();
  const api = useSessionApiClient(session);
  const cachedHealth = api.cached<SystemHealth>("/api/v1/system/health");
  const [health, setHealth] = useState<SystemHealth | null>(() => cachedHealth?.result.data ?? null);
  const [userSummary, setUserSummary] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [userError, setUserError] = useState<string | null>(null);
  const [lastHealthChecked, setLastHealthChecked] = useState<Date | null>(() => cachedHealth ? new Date(cachedHealth.updatedAt) : null);

  const loadData = useCallback(async (isBackground = false) => {
    if (session.status !== "authenticated" || session.identity?.role !== "ADMIN") return;
    if (isBackground) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }

    // Isolated health check request
    const healthPromise = api
      .get<SystemHealth>("/api/v1/system/health", { forceRefresh: isBackground })
      .then((res) => {
        if (res.data) {
          setHealth(res.data);
          const checkedAt = new Date(api.cached<SystemHealth>("/api/v1/system/health")?.updatedAt ?? Date.now());
          setLastHealthChecked(checkedAt);
          setHealthError(null);
        }
      })
      .catch((caught: unknown) => {
        const msg = caught instanceof Error ? caught.message : "Không thể kiểm tra sức khỏe hệ thống.";
        setHealthError(msg);
      });

    // Isolated user directory summary request
    const usersPromise = api
      .get<PaginatedData<AdminUserItem>>("/api/v1/users", { query: { limit: 50 } })
      .then((res) => {
        if (res.data) {
          const items = Array.isArray(res.data.items) ? res.data.items : [];
          const total =
            res.pagination?.total ??
            res.data.total ??
            items.length;
          const doctors = items.filter((u) => u.role === "DOCTOR").length;
          const staff = items.filter((u) => u.role === "STAFF").length;
          const admins = items.filter((u) => u.role === "ADMIN").length;
          const patients = items.filter((u) => u.role === "PATIENT").length;
          const workforce = items
            .filter((u) => u.role === "DOCTOR" || u.role === "STAFF" || u.role === "ADMIN")
            .slice(0, 4);
          setUserSummary({ total, doctors, staff, admins, patients, workforce });
          setUserError(null);
        }
      })
      .catch((caught: unknown) => {
        const msg = caught instanceof Error ? caught.message : "Không thể tải số liệu người dùng.";
        setUserError(msg);
      });

    await Promise.allSettled([healthPromise, usersPromise]);
    setLoading(false);
    setIsRefreshing(false);
  }, [api, session.status, session.identity?.role]);

  useEffect(() => {
    if (session.status === "authenticated" && session.identity?.role === "ADMIN") {
      void loadData();
    } else {
      setHealth(null);
      setUserSummary(null);
      setLastHealthChecked(null);
    }
  }, [session.status, session.identity?.id, session.identity?.role, loadData]);

  const allHealthy = isSystemAllHealthy(health);
  const formattedHealthTime = formatClientCheckedAt(lastHealthChecked);

  return (
    <div className={styles.container}>
      <TodayScheduleSummary
        session={session}
        loading={isRefreshing || loading}
        onRefresh={() => void loadData(true)}
      />

      {/* 2-column Layout: system health and account management */}
      <div className={styles.dashboardGrid}>
        {/* CỘT CHÍNH: Trạng thái hệ thống thực */}
        <section
          className={styles.sectionCard}
          aria-labelledby="system-health-heading"
          aria-busy={loading || isRefreshing}
        >
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="system-health-heading">Sức khỏe hệ thống</h2>
              <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>
                {isRefreshing
                  ? "Đang kiểm tra lại dịch vụ..."
                  : lastHealthChecked
                  ? `Thời điểm nhận kết quả tại trình duyệt: ${formattedHealthTime}`
                  : "Đang kiểm tra kết nối"}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {isRefreshing && health ? (
                <Badge variant="info" size="md">
                  Đang làm mới...
                </Badge>
              ) : health ? (
                <Badge variant={allHealthy ? "success" : "warning"} size="md">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    {allHealthy ? (
                      <CheckCircle2 size={13} aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={13} aria-hidden="true" />
                    )}
                    <span>{allHealthy ? "Tất cả hoạt động tốt" : "Cảnh báo dịch vụ"}</span>
                  </span>
                </Badge>
              ) : (
                <Skeleton height={24} width={150} borderRadius="var(--radius-full)" aria-busy="true" />
              )}
              <Link
                href="/health"
                className={styles.sectionActionLink}
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                Xem chi tiết <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          </div>

          {healthError && !health && (
            <div style={{ marginBottom: 16 }}>
              <Alert variant="danger" title="Lỗi kết nối hạ tầng hệ thống">
                {healthError}
                <div style={{ marginTop: 8 }}>
                  <Button variant="outline" size="sm" onClick={() => void loadData(true)}>
                    Thử lại
                  </Button>
                </div>
              </Alert>
            </div>
          )}

          {healthError && health && (
            <div style={{ marginBottom: 16 }}>
              <Alert variant="warning" title="Dữ liệu chưa thể cập nhật">
                {healthError}. Đang hiển thị kết quả kiểm tra trước đó nhận lúc {formattedHealthTime}.
              </Alert>
            </div>
          )}

          <div className={styles.adminServiceList} role="list" aria-label="Danh sách dịch vụ hệ thống">
            {SYSTEM_SERVICES.map((svc) => {
              const rawStatus = getSystemServiceStatus(health, svc.key);

              return (
                <div key={svc.key} className={styles.adminServiceRow} role="listitem">
                  <div className={styles.adminServiceInfo}>
                    <span className={styles.adminServiceName}>{svc.name}</span>
                    <span className={styles.adminServiceDesc}>
                      {SERVICE_DESCRIPTIONS[svc.key] || "Dịch vụ vận hành phòng khám"}
                    </span>
                  </div>
                  <div>
                    {loading && !health ? (
                      <Skeleton height={22} width={130} borderRadius="var(--radius-full)" aria-busy="true" />
                    ) : (
                      <ServiceStatusBadge rawStatus={rawStatus} size="sm" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* CỘT PHỤ: Phân bổ nhân sự & tài khoản */}
        <aside
          className={styles.sectionCard}
          aria-labelledby="user-stats-heading"
          aria-busy={loading && !userSummary}
        >
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="user-stats-heading">Quản trị người dùng</h2>
              <span style={{ fontSize: "0.8125rem", color: "var(--muted)" }}>
                Phân quyền &amp; trạng thái tài khoản
              </span>
            </div>
            <Link
              href="/users"
              className={styles.sectionActionLink}
              style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
            >
              Danh sách <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          {userError && (
            <div style={{ marginBottom: 12 }}>
              <Alert variant="warning" title="Số liệu người dùng">
                {userError}
              </Alert>
            </div>
          )}

          <div className={styles.adminUserHero}>
            <span className={styles.adminUserHeroLabel}>Tổng tài khoản hệ thống</span>
            <span className={styles.adminUserHeroValue}>
              {userSummary ? (
                userSummary.total
              ) : (
                <Skeleton height={24} width={36} aria-busy="true" />
              )}
            </span>
          </div>

          <div className={styles.summaryList}>
            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "#0284c7" }} aria-hidden="true" />
                <span>Bác sĩ chuyên khoa</span>
              </div>
              <span className={styles.summaryItemCount}>
                {userSummary ? userSummary.doctors : <Skeleton height={18} width={22} />}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "#d97706" }} aria-hidden="true" />
                <span>Lễ tân &amp; Điều phối</span>
              </div>
              <span className={styles.summaryItemCount}>
                {userSummary ? userSummary.staff : <Skeleton height={18} width={22} />}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "#2563eb" }} aria-hidden="true" />
                <span>Quản trị viên</span>
              </div>
              <span className={styles.summaryItemCount}>
                {userSummary ? userSummary.admins : <Skeleton height={18} width={22} />}
              </span>
            </div>

            <div className={styles.summaryItem}>
              <div className={styles.summaryItemLabel}>
                <span className={styles.summaryDot} style={{ background: "#64748b" }} aria-hidden="true" />
                <span>Hồ sơ bệnh nhân</span>
              </div>
              <span className={styles.summaryItemCount}>
                {userSummary ? userSummary.patients : <Skeleton height={18} width={22} />}
              </span>
            </div>
          </div>

          {userSummary && userSummary.workforce.length > 0 && (
            <div className={styles.adminRosterBlock}>
              <span className={styles.adminRosterTitle}>Nhân sự vận hành</span>
              {userSummary.workforce.map((member) => {
                const name = member.fullName || member.email || "Nhân sự";
                const initials =
                  name
                    .trim()
                    .split(/\s+/)
                    .slice(-2)
                    .map((w) => w[0]?.toUpperCase() ?? "")
                    .join("") || "NS";
                return (
                  <div key={member.id} className={styles.adminRosterRow}>
                    <div className={styles.adminRosterLeft}>
                      <span className={styles.adminRosterAvatar} aria-hidden="true">
                        {initials}
                      </span>
                      <div className={styles.adminRosterMeta}>
                        <span className={styles.adminRosterName}>{name}</span>
                        {member.email && (
                          <span className={styles.adminRosterEmail}>{member.email}</span>
                        )}
                      </div>
                    </div>
                    <Badge
                      variant={
                        member.role === "ADMIN"
                          ? "primary"
                          : member.role === "DOCTOR"
                          ? "info"
                          : "warning"
                      }
                      size="sm"
                    >
                      {member.role === "ADMIN"
                        ? "Admin"
                        : member.role === "DOCTOR"
                        ? "Bác sĩ"
                        : "Lễ tân"}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
