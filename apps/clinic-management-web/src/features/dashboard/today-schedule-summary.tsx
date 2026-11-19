"use client";

import React from "react";
import Link from "next/link";
import {
  Activity,
  CalendarCheck,
  FileText,
  RefreshCw,
  Stethoscope,
  Users,
} from "lucide-react";
import { Button } from "../../components/ui";
import { PageHeader } from "../../components/page-header";
import type { Session } from "../../lib/session/session";
import { formatVietnamDate } from "../../lib/formatting/date-time";
import styles from "./dashboard.module.css";

export { formatVietnamDate } from "../../lib/formatting/date-time";

export interface TodayScheduleSummaryProps {
  session: Session;
  loading: boolean;
  onRefresh: () => void;
  children?: React.ReactNode;
}

export function formatVietnamTime(iso: string): string {
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return iso;
  }
}

export function formatPatientDisplay(patientName?: string | null, _patientId?: string): string {
  if (patientName && patientName.trim()) {
    return patientName.trim();
  }
  return "Bệnh nhân phòng khám";
}

export function TodayScheduleSummary({
  session,
  loading,
  onRefresh,
  children,
}: TodayScheduleSummaryProps) {
  const role = session.identity?.role || "STAFF";

  return (
    <div className={styles.summaryTopBlock}>
      <PageHeader pathname="/dashboard" />

      {/* Quick Actions Toolbar */}
      <nav aria-label="Thao tác nhanh" className={styles.quickActions}>
        <div className={styles.quickActionsPrimary}>
          <Link href="/appointments">
            <Button variant="primary">
              <CalendarCheck size={16} aria-hidden="true" />
              <span>Hàng đợi khám</span>
            </Button>
          </Link>
          {role === "DOCTOR" && (
            <Link href="/medical-records">
              <Button variant="secondary">
                <FileText size={16} aria-hidden="true" />
                <span>Hồ sơ bệnh án</span>
              </Button>
            </Link>
          )}
          {(role === "STAFF" || role === "ADMIN") && (
            <Link href="/doctors">
              <Button variant="secondary">
                <Stethoscope size={16} aria-hidden="true" />
                <span>Lịch bác sĩ</span>
              </Button>
            </Link>
          )}
          {role === "ADMIN" && (
            <>
              <Link href="/users">
                <Button variant="secondary">
                  <Users size={16} aria-hidden="true" />
                  <span>Quản trị người dùng</span>
                </Button>
              </Link>
              <Link href="/health">
                <Button variant="secondary">
                  <Activity size={16} aria-hidden="true" />
                  <span>Sức khỏe hệ thống</span>
                </Button>
              </Link>
            </>
          )}
        </div>
        <Button variant="secondary" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" className={loading ? styles.spinIcon : undefined} />
          <span>{loading ? "Đang tải…" : "Làm mới dữ liệu"}</span>
        </Button>
      </nav>

      {children}
    </div>
  );
}
