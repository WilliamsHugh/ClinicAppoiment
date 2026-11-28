"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  FileText,
  HeartPulse,
  HelpCircle,
  ShieldCheck,
  Stethoscope,
  UserCheck,
} from "lucide-react";
import { useSession } from "../../lib/session/session-context";
import { clinicRoleLabel, isClinicManagementRole, sessionDisplayName } from "../../lib/session/session";
import { Badge, Button, ConfirmModal } from "../../components/ui";
import styles from "./clinic-landing.module.css";

export function ClinicLandingPage() {
  const session = useSession();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const signedIn = session.status === "authenticated" && !!session.identity;
  const workforce = signedIn && isClinicManagementRole(session.identity!.role);

  return (
    <div className={styles.page}>
      <a href="#noi-dung" className={styles.skipLink}>
        Đến nội dung chính
      </a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandMark}>
              <Image src="/images/logo.png" alt="" width={28} height={28} />
            </span>
            <span className={styles.brandText}>Health&amp;Human</span>
          </Link>

          <nav aria-label="Điều hướng trang chủ" className={styles.navigation}>
            <a href="#benh-nhan">Hành trình khám bệnh</a>
            <a href="#phong-kham">Không gian nghiệp vụ</a>
            <a href="#ho-tro">Câu hỏi &amp; Hỗ trợ</a>
          </nav>

          <div className={styles.account}>
            {signedIn ? (
              <>
                <span className={styles.accountName}>
                  {sessionDisplayName(session.identity) || "Tài khoản"}
                </span>
                <Badge variant="info" size="sm">
                  {clinicRoleLabel(session.identity!.role)}
                </Badge>
                {workforce && (
                  <Link href="/dashboard" className={styles.primaryLink}>
                    <span>Bàn làm việc</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                )}
                <Button variant="ghost" size="sm" onClick={() => setConfirmSignOut(true)}>
                  Đăng xuất
                </Button>
              </>
            ) : session.status === "loading" ? (
              <span className={styles.sessionPending} role="status">
                Đang kiểm tra phiên đăng nhập…
              </span>
            ) : (
              <Link href="/auth" className={styles.primaryLink}>
                <span>Đăng nhập hệ thống</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </header>

      <main id="noi-dung" className={styles.main}>
        {/* Full-Width Clinical Hero Banner */}
        <section className={styles.heroBanner} aria-labelledby="home-title">
          <div className={styles.heroInner}>
            <div className={styles.heroContent}>
              <div className={styles.heroEyebrow}>
                <HeartPulse size={15} aria-hidden="true" />
                <span>Nền tảng Điều phối Lịch khám &amp; Hồ sơ Lâm sàng</span>
              </div>
              <h1 id="home-title">
                Đồng bộ lịch hẹn khám.
                <br />
                <span className={styles.heroHighlight}>Chăm sóc bệnh nhân trọn vẹn.</span>
              </h1>
              <p className={styles.heroLead}>
                Health&amp;Human kết nối liền mạch hành trình đặt lịch của bệnh nhân với quy trình
                tiếp đón, thăm khám lâm sàng và quản lý bệnh án điện tử tại phòng khám.
              </p>
              <div className={styles.heroActions}>
                <Link href={workforce ? "/dashboard" : "/auth"} className={styles.primaryLink}>
                  <span>{workforce ? "Mở bàn làm việc phòng khám" : "Đăng nhập cổng nhân sự"}</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <a href="#benh-nhan" className={styles.secondaryLink}>
                  Xem quy trình đặt lịch khám
                </a>
              </div>

              <div className={styles.heroTrustStrip}>
                <div className={styles.heroTrustItem}>
                  <span className={styles.captionDot} aria-hidden="true" />
                  <span>Không gian tác nghiệp cho Bác sĩ, Lễ tân &amp; Quản trị viên</span>
                </div>
                <div className={styles.heroTrustItem}>
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>Xác thực bảo mật 2 lớp (TOTP) chuẩn y tế</span>
                </div>
              </div>
            </div>

            <div className={styles.heroVisual}>
              <div className={styles.heroStage}>
                <div className={styles.heroAura} aria-hidden="true" />
                <Image
                  src="/images/doctor-figure.png"
                  alt="Đội ngũ y bác sĩ chuyên khoa phòng khám Health&Human"
                  width={560}
                  height={400}
                  priority
                  className={styles.heroDoctorImage}
                />
                <div className={styles.heroFloatingBadgeLeft}>
                  <CalendarCheck size={16} aria-hidden="true" />
                  <div>
                    <strong>Lịch hẹn &amp; Hàng đợi</strong>
                    <span>Đồng bộ thời gian thực</span>
                  </div>
                </div>
                <div className={styles.heroFloatingBadgeRight}>
                  <Stethoscope size={16} aria-hidden="true" />
                  <div>
                    <strong>Hồ sơ bệnh án điện tử</strong>
                    <span>Bảo mật lâm sàng 2 lớp</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className={styles.contentContainer}>

        {/* Patient Journey Steps */}
        <section id="benh-nhan" className={styles.section} aria-labelledby="patient-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionTag}>Trải nghiệm bệnh nhân</span>
            <h2 id="patient-title">Hành trình khám bệnh chuẩn hóa trên ứng dụng</h2>
            <p>
              Bệnh nhân chủ động đặt lịch và theo dõi hồ sơ sức khỏe trên ứng dụng di động
              Health&amp;Human; mọi dữ liệu đồng bộ tức thời về bàn tiếp đón và phòng khám.
            </p>
          </div>

          <ol className={styles.stepsGrid}>
            <li className={styles.stepCard}>
              <div className={styles.stepCardTop}>
                <span className={styles.stepBadge}>Bước 01</span>
                <span className={styles.stepIcon} aria-hidden="true">
                  <CalendarCheck size={20} />
                </span>
              </div>
              <h3>Chọn bác sĩ &amp; khung giờ khám</h3>
              <p>
                Tra cứu chuyên khoa, lựa chọn bác sĩ phụ trách và đặt khung giờ khám còn trống
                phù hợp theo lịch trực thực tế.
              </p>
            </li>

            <li className={styles.stepCard}>
              <div className={styles.stepCardTop}>
                <span className={styles.stepBadge}>Bước 02</span>
                <span className={styles.stepIcon} aria-hidden="true">
                  <Clock size={20} />
                </span>
              </div>
              <h3>Xác nhận &amp; tiếp đón tại quầy</h3>
              <p>
                Nhận thông báo xác nhận lịch hẹn, chủ động đổi hoặc hủy lịch khi cần và thực hiện
                check-in nhanh chóng khi đến phòng khám.
              </p>
            </li>

            <li className={styles.stepCard}>
              <div className={styles.stepCardTop}>
                <span className={styles.stepBadge}>Bước 03</span>
                <span className={styles.stepIcon} aria-hidden="true">
                  <FileText size={20} />
                </span>
              </div>
              <h3>Lưu trữ bệnh án &amp; đơn thuốc</h3>
              <p>
                Xem lại chẩn đoán, hướng dẫn điều trị và đơn thuốc chi tiết ngay sau khi bác sĩ
                hoàn tất và chốt hồ sơ khám bệnh.
              </p>
            </li>
          </ol>
        </section>

        {/* Clinic Workforce Workspace */}
        <section id="phong-kham" className={styles.workSection} aria-labelledby="clinic-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionTag}>Hệ thống điều hành nội bộ</span>
            <h2 id="clinic-title">Không gian nghiệp vụ theo từng vai trò chuyên môn</h2>
            <p>
              Giao diện quản lý web được thiết kế chuyên biệt cho từng vị trí tại phòng khám,
              đảm bảo phân quyền chặt chẽ và bảo mật dữ liệu y tế.
            </p>
          </div>

          <dl className={styles.workGrid}>
            <div className={styles.workCard}>
              <div className={styles.workIconWrapper} aria-hidden="true">
                <UserCheck size={22} />
              </div>
              <dt>Tiếp đón &amp; Điều phối lịch hẹn</dt>
              <dd>
                Theo dõi hàng đợi khám trong ngày, xác nhận lịch đặt mới, tiếp nhận bệnh nhân
                check-in và tra cứu thông tin hành chính nhanh chóng.
              </dd>
            </div>

            <div className={styles.workCard}>
              <div className={styles.workIconWrapper} aria-hidden="true">
                <Stethoscope size={22} />
              </div>
              <dt>Thăm khám lâm sàng &amp; Kê đơn</dt>
              <dd>
                Tiếp nhận danh sách bệnh nhân đã check-in, mở quyền truy cập tiền sử bệnh án qua
                xác thực hai lớp (TOTP) và lập đơn thuốc chuẩn xác.
              </dd>
            </div>

            <div className={styles.workCard}>
              <div className={styles.workIconWrapper} aria-hidden="true">
                <ShieldCheck size={22} />
              </div>
              <dt>Quản trị hệ thống &amp; Lịch trực</dt>
              <dd>
                Quản lý danh mục chuyên khoa, hồ sơ bác sĩ, ca làm việc, phân quyền tài khoản nhân
                sự và giám sát trạng thái các dịch vụ hệ thống.
              </dd>
            </div>
          </dl>

          <div className={styles.workFooter}>
            <Link href={workforce ? "/dashboard" : "/auth"} className={styles.primaryLink}>
              <span>
                {workforce ? "Vào bàn làm việc của bạn" : "Đăng nhập vào không gian làm việc"}
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* FAQ & Support */}
        <section id="ho-tro" className={styles.section} aria-labelledby="help-title">
          <div className={styles.sectionHeading}>
            <span className={styles.sectionTag}>Trợ giúp &amp; Hướng dẫn</span>
            <h2 id="help-title">Câu hỏi thường gặp khi vận hành</h2>
            <p>Giải đáp nhanh các quy định về phân luồng nền tảng và bảo mật phiên làm việc.</p>
          </div>

          <div className={styles.faqList}>
            <details className={styles.faqItem}>
              <summary>
                <span className={styles.faqQuestion}>
                  <HelpCircle size={18} aria-hidden="true" />
                  <span>Bệnh nhân đặt lịch khám ở đâu?</span>
                </span>
              </summary>
              <p>
                Bệnh nhân sử dụng ứng dụng di động Health&amp;Human (Patient App) để đặt lịch và
                xem kết quả khám. Cổng giao diện Web này dành riêng cho đội ngũ Bác sĩ, Nhân viên
                tiếp đón và Quản trị viên phòng khám.
              </p>
            </details>

            <details className={styles.faqItem}>
              <summary>
                <span className={styles.faqQuestion}>
                  <HelpCircle size={18} aria-hidden="true" />
                  <span>Tôi đã đăng nhập, làm sao chuyển nhanh về bàn làm việc?</span>
                </span>
              </summary>
              <p>
                Nhấn vào nút <strong>“Bàn làm việc”</strong> trên thanh điều hướng góc phải phía
                trên để vào thẳng màn hình điều phối theo vai trò của bạn. Khi đang làm việc, bạn
                vẫn có thể nhấn vào logo Health&amp;Human để xem lại trang thông tin này.
              </p>
            </details>

            <details className={styles.faqItem}>
              <summary>
                <span className={styles.faqQuestion}>
                  <HelpCircle size={18} aria-hidden="true" />
                  <span>Vì sao hệ thống yêu cầu mã xác thực 6 số (TOTP)?</span>
                </span>
              </summary>
              <p>
                Để bảo vệ dữ liệu lâm sàng và an toàn hệ thống, tài khoản Nhân viên và Quản trị
                viên xác thực TOTP khi bắt đầu ca làm việc; tài khoản Bác sĩ xác thực TOTP khi mở
                tiền sử bệnh án và khi chốt hồ sơ khám bệnh (FINAL).
              </p>
            </details>
          </div>
        </section>
        </div>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span className={styles.footerBrand}>Health&amp;Human Clinic Platform</span>
          <span>Hệ thống Quản lý Lịch hẹn &amp; Hồ sơ Lâm sàng</span>
        </div>
      </footer>

      <ConfirmModal
        isOpen={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        onConfirm={() => {
          setConfirmSignOut(false);
          void session.signOut();
        }}
        title="Đăng xuất tài khoản"
        description="Đăng xuất sẽ kết thúc các phiên đăng nhập của tài khoản trên mọi thiết bị."
        confirmLabel="Đăng xuất"
        variant="danger"
      />
    </div>
  );
}
