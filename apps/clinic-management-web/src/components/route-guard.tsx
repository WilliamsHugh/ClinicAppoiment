"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, type ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { canAccessRoute, routeForPath } from "../lib/navigation/routes";
import { useSession } from "../lib/session/session-context";
import { sessionScopeKey } from "../lib/data/session-reads";
import { LoadingState } from "./states";
import { Badge, Button } from "./ui";
import { PageHeader } from "./page-header";
import { SYSTEM_SERVICES } from "../features/health/health";

export function RouteGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const session = useSession();
  const router = useRouter();
  const route = routeForPath(pathname);

  useEffect(() => {
    if (session.status === "unauthenticated" && route?.roles) {
      if (typeof window !== "undefined") {
        try {
          router.replace("/auth");
        } catch {
          window.location.href = "/auth";
        }
      }
    }
  }, [session.status, route?.roles, router]);

  if (!route?.roles) return <>{children}</>;

  if (session.status === "loading") {
    return <p role="status" className="session-loading">Đang kiểm tra phiên đăng nhập…</p>;
  }
  if (session.status === "unauthenticated") {
    return <LoadingState message="Đang chuyển hướng đến trang đăng nhập..." />;
  }
  if (session.status === "locked") {
    return (
      <div className="page-stack" aria-live="assertive">
        <PageHeader pathname={pathname} />
        <section
          role="alert"
          style={{
            maxWidth: 520,
            margin: "40px auto",
            padding: "32px",
            background: "var(--surface)",
            borderRadius: "var(--radius-lg)",
            border: "1px solid var(--line)",
            boxShadow: "var(--shadow-md)",
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 16,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: "50%",
              background: "var(--warning-light, #FEF3C7)",
              color: "var(--warning, #D97706)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ShieldAlert size={28} />
          </div>
          <Badge variant="warning" size="md">
            PHIÊN LÀM VIỆC ĐANG KHÓA
          </Badge>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 700, margin: 0, color: "var(--ink)" }}>
            Phiên đăng nhập đã bị khóa do không hoạt động
          </h2>
          <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.5, fontSize: "0.9rem" }}>
            Hệ thống tự động khóa phiên sau 15 phút không thao tác để bảo vệ thông tin bệnh nhân. Vui lòng mở khóa bằng mã TOTP để tiếp tục thao tác.
          </p>
        </section>
      </div>
    );
  }
  if (canAccessRoute(route, session)) return <Fragment key={sessionScopeKey(session)}>{children}</Fragment>;

  return (
    <div className="page-stack">
      <PageHeader pathname={pathname} />
      <section
        role="alert"
        style={{
          maxWidth: 560,
          margin: "24px auto 48px auto",
          padding: "36px 32px",
          background: "var(--surface)",
          borderRadius: "var(--radius-lg)",
          border: "1px solid var(--line)",
          boxShadow: "var(--shadow-md)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
        }}
      >
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "var(--danger-light)",
            color: "var(--danger)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          aria-hidden="true"
        >
          <ShieldAlert size={28} />
        </div>

        <Badge variant="danger" size="md">
          403 · KHÔNG CÓ QUYỀN TRUY CẬP
        </Badge>

        <h2 style={{ fontSize: "1.35rem", fontWeight: 800, margin: 0, color: "var(--ink)" }}>
          Truy cập khu vực bị giới hạn
        </h2>

      <p style={{ margin: 0, color: "var(--muted)", lineHeight: 1.6, fontSize: "0.925rem" }}>
        Tài khoản của bạn không có quyền truy cập trang này. Vui lòng trở về trang chủ hoặc liên hệ người quản trị nếu cần hỗ trợ.
      </p>

      <div style={{ display: "flex", gap: 12, marginTop: 12, flexWrap: "wrap", justifyContent: "center" }}>
        <Link href="/">
          <Button variant="primary">Về trang chủ</Button>
        </Link>
        {session.status === "authenticated" ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => session.signOut()}
          >
            Đăng xuất / Đổi tài khoản
          </Button>
        ) : (
          <Link href="/auth">
            <Button variant="secondary">Đăng nhập tài khoản khác</Button>
          </Link>
        )}
      </div>
    </section>
  </div>
);
}
