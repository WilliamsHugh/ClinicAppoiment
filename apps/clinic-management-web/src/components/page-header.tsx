import React, { type ReactNode } from "react";
import styles from "./page-header.module.css";

export interface PageHeaderConfig {
  title: string;
  subtitle?: string;
}

export const PAGE_HEADER_CONFIGS: Record<string, PageHeaderConfig> = {
  "/dashboard": {
    title: "Tổng quan",
    subtitle: "Theo dõi lịch khám trong ngày và các công việc cần xử lý của phòng khám.",
  },
  "/appointments": {
    title: "Quản lý lịch hẹn",
    subtitle: "Theo dõi, tiếp đón, xác nhận và xử lý lịch khám của toàn phòng khám.",
  },
  "/doctors": {
    title: "Bác sĩ và lịch làm việc",
    subtitle: "Quản lý thông tin bác sĩ, chuyên khoa, lịch làm việc và khung giờ khám.",
  },
  "/health": {
    title: "Sức khỏe hệ thống",
    subtitle: "Trạng thái tổng hợp do API Gateway cung cấp cho quản trị viên.",
  },
  "/users": {
    title: "Quản lý tài khoản",
    subtitle: "Quản trị danh sách người dùng, phân quyền vai trò và kiểm soát trạng thái hoạt động tài khoản.",
  },
  "/medical-records": {
    title: "Hồ sơ khám bệnh",
    subtitle: "Ghi nhận triệu chứng, chẩn đoán, kế hoạch điều trị và kê đơn thuốc cho bệnh nhân.",
  },
  "/notifications": {
    title: "Thông báo",
    subtitle: "Theo dõi các sự kiện lịch hẹn, hồ sơ bệnh án và cập nhật điều hành phòng khám.",
  },
  "/profile": {
    title: "Hồ sơ cá nhân",
    subtitle: "Quản lý thông tin tài khoản, bảo mật và cài đặt làm việc trong phòng khám.",
  },
};

export function getPageHeaderConfig(pathname: string): PageHeaderConfig | undefined {
  if (!pathname) return undefined;
  for (const [routePath, config] of Object.entries(PAGE_HEADER_CONFIGS)) {
    if (pathname === routePath || pathname.startsWith(`${routePath}/`)) {
      return config;
    }
  }
  return undefined;
}

export interface PageHeaderProps extends Partial<PageHeaderConfig> {
  pathname?: string;
  role?: "DOCTOR" | "STAFF" | "ADMIN" | "PATIENT";
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

const ROLE_SCOPE_MESSAGES: Record<string, Partial<Record<"DOCTOR" | "STAFF" | "ADMIN", string>>> = {
  "/dashboard": {
    DOCTOR: "Phạm vi Bác sĩ · Chỉ hiển thị lịch khám và bệnh nhân chờ khám được phân công cho bạn",
    STAFF: "Phạm vi Lễ tân & Điều phối · Duyệt lịch hẹn mới và Check-in tiếp đón bệnh nhân toàn phòng khám",
    ADMIN: "Phạm vi Quản trị viên · Giám sát sức khỏe hệ thống, quản trị tài khoản và điều hành toàn phòng khám",
  },
  "/appointments": {
    DOCTOR: "Phạm vi Bác sĩ · Chỉ hiển thị lịch hẹn của bạn — Nhấn Khám bệnh với các ca Đã check-in",
    STAFF: "Phạm vi Lễ tân & Điều phối · Điều phối lịch hẹn toàn phòng khám: Xác nhận, Check-in, Không đến, Hủy",
    ADMIN: "Phạm vi Quản trị viên · Toàn quyền điều phối lịch hẹn của tất cả bác sĩ và chuyên khoa",
  },
  "/doctors": {
    DOCTOR: "Phạm vi Bác sĩ · Quản lý lịch làm việc, thời gian nghỉ cá nhân và tra cứu danh mục chuyên khoa",
    STAFF: "Phạm vi Lễ tân & Điều phối · Tra cứu khung giờ trống và điều phối lịch làm việc của toàn bộ bác sĩ",
    ADMIN: "Phạm vi Quản trị viên · Toàn quyền thêm/sửa hồ sơ bác sĩ, chuyên khoa và cấu hình lịch trực",
  },
  "/medical-records": {
    DOCTOR: "Phạm vi Bác sĩ lâm sàng · Lập bệnh án, kê đơn thuốc và xác thực TOTP để hoàn tất hồ sơ khám",
  },
};

function getRoleScopeMessage(pathname?: string, role?: "DOCTOR" | "STAFF" | "ADMIN" | "PATIENT"): string | undefined {
  if (!pathname || !role || role === "PATIENT") return undefined;
  for (const [routePath, roleMap] of Object.entries(ROLE_SCOPE_MESSAGES)) {
    if (pathname === routePath || pathname.startsWith(`${routePath}/`)) {
      return roleMap[role];
    }
  }
  return undefined;
}

export function PageHeader({
  pathname,
  role,
  title: propTitle,
  subtitle: propSubtitle,
  actions,
  className,
  children,
}: PageHeaderProps) {
  const config = pathname ? getPageHeaderConfig(pathname) : undefined;
  const title = propTitle ?? config?.title ?? "";
  const subtitle = propSubtitle ?? config?.subtitle;
  const roleScopeText = getRoleScopeMessage(pathname, role);

  return (
    <header className={`page-heading ${styles.header} ${className || ""}`.trim()}>
      <div className={styles.textContainer}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        {roleScopeText && role && (
          <div className={`${styles.roleScopeBadge} ${styles[`roleScope_${role}`] || ""}`}>
            <span className={styles.roleScopeDot} aria-hidden="true" />
            <span>{roleScopeText}</span>
          </div>
        )}
        {children}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
