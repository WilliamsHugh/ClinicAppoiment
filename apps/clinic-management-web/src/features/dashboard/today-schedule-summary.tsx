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
import { Button, Skeleton } from "../../components/ui";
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

export function DashboardQueueSkeleton({ doctor = false }: { doctor?: boolean }) {
  return (
    <div className={styles.queueList} role="region" aria-label="Đang tải danh sách ca khám" aria-busy="true">
      {[0, 1, 2].map((row) => (
        <div key={row} className={styles.queueCard} aria-hidden="true">
          <div className={styles.queueCardLeft}>
            {doctor && <Skeleton width={40} height={40} />}
            <div className={styles.queueCardInfo}>
              <div className={styles.queueCardHeader}>
                <Skeleton width={92} height={16} />
                <Skeleton width={72} height={20} />
              </div>
              <Skeleton width={120} height={16} />
            </div>
          </div>
          <div className={styles.queueActions}><Skeleton width={92} height={32} /></div>
        </div>
      ))}
    </div>
  );
}

export function TodayScheduleSummary({
  session,
  loading,
  onRefresh,
  children,
}: TodayScheduleSummaryProps) {
  const role = session.identity?.role || "STAFF";

  const quickActionControls = (
    <nav aria-label="Thao tác nhanh" className={styles.quickActions}>
      <Link href="/appointments">
        <Button variant="primary" size="sm">
          <CalendarCheck size={15} aria-hidden="true" />
          <span>Hàng đợi khám</span>
        </Button>
      </Link>
      {role === "DOCTOR" && (
        <Link href="/medical-records">
          <Button variant="secondary" size="sm">
            <FileText size={15} aria-hidden="true" />
            <span>Hồ sơ bệnh án</span>
          </Button>
        </Link>
      )}
      {role === "STAFF" && (
        <Link href="/doctors">
          <Button variant="secondary" size="sm">
            <Stethoscope size={15} aria-hidden="true" />
            <span>Lịch bác sĩ</span>
          </Button>
        </Link>
      )}
      <Button variant="secondary" size="sm" onClick={onRefresh} disabled={loading} aria-busy={loading || undefined}>
        <RefreshCw size={14} aria-hidden="true" className={loading ? styles.spinIcon : undefined} />
        <span>Làm mới dữ liệu</span>
      </Button>
    </nav>
  );

  return (
    <div className={styles.summaryTopBlock}>
      <PageHeader pathname="/dashboard" role={role} actions={quickActionControls} />
      {children}
    </div>
  );
}
