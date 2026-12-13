import type { ClinicRole, Session } from "../session/session";

export interface AppRoute {
  href: string;
  label: string;
  roles?: readonly ClinicRole[];
}

export const appRoutes: readonly AppRoute[] = [
  { href: "/dashboard", label: "Tổng quan", roles: ["DOCTOR", "STAFF", "ADMIN"] },
  { href: "/appointments", label: "Lịch hẹn", roles: ["DOCTOR", "STAFF", "ADMIN"] },
  { href: "/doctors", label: "Bác sĩ & lịch làm việc", roles: ["DOCTOR", "STAFF", "ADMIN"] },
  { href: "/medical-records", label: "Hồ sơ khám", roles: ["DOCTOR"] },
  { href: "/notifications", label: "Thông báo", roles: ["DOCTOR", "STAFF", "ADMIN"] },
  { href: "/profile", label: "Hồ sơ cá nhân", roles: ["DOCTOR", "STAFF", "ADMIN"] },
  { href: "/users", label: "Tài khoản", roles: ["ADMIN"] },
  { href: "/health", label: "Sức khỏe hệ thống", roles: ["ADMIN"] }
];

export function canAccessRoute(route: AppRoute, session: Session): boolean {
  if (!route.roles) return true;
  return session.status === "authenticated" && session.identity !== null && route.roles.includes(session.identity.role);
}

export function visibleRoutes(session: Session): readonly AppRoute[] {
  const isDoctor = session.identity?.role === "DOCTOR";
  return appRoutes
    .filter((route) => canAccessRoute(route, session))
    .map((route) =>
      route.href === "/doctors" && isDoctor
        ? { ...route, label: "Lịch làm việc" }
        : route
    );
}

export function routeForPath(pathname: string): AppRoute | undefined {
  return [...appRoutes]
    .sort((left, right) => right.href.length - left.href.length)
    .find((route) => pathname === route.href || pathname.startsWith(`${route.href}/`));
}
