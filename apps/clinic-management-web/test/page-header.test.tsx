import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PageHeader, getPageHeaderConfig } from "../src/components/page-header";
import { RouteGuard } from "../src/components/route-guard";
import { AppointmentsTable } from "../src/features/appointments/appointments-table";
import { appRoutes } from "../src/lib/navigation/routes";

Object.assign(globalThis, { React });

vi.mock("next/navigation", () => ({
  usePathname: () => "/doctors",
  useRouter: () => ({ replace: vi.fn() }),
}));
vi.mock("../src/lib/session/session-context", () => ({
  useSession: () => ({ status: "loading", identity: null }),
}));

describe("Management page loading", () => {
  it.each(appRoutes)("has a shared title and task summary for $href", ({ href }) => {
    expect(getPageHeaderConfig(href)?.title).toBeTruthy();
    expect(getPageHeaderConfig(href)?.subtitle).toBeTruthy();
  });

  it("waits for the role before showing the doctor's page frame", () => {
    const pending = renderToStaticMarkup(
      <RouteGuard><PageHeader pathname="/doctors" role="DOCTOR" /></RouteGuard>,
    );
    const ready = renderToStaticMarkup(<PageHeader pathname="/doctors" role="DOCTOR" />);

    expect(pending).toContain("Đang kiểm tra phiên đăng nhập");
    expect(pending).not.toContain("<h1");
    expect(pending).not.toContain("Danh sách bác sĩ");
    expect(ready).toContain(">Lịch làm việc</h1>");
  });

  it.each(["DOCTOR", "STAFF"] as const)("keeps the %s appointment table header while rows load", (role) => {
    const props = {
      role, appointments: [], patientsMap: {}, doctorsMap: {}, specialtiesMap: {}, rowConflicts: {},
      actionLoadingId: null, onConfirm: vi.fn(), onRequestCancel: vi.fn(), onCheckIn: vi.fn(),
      onRequestNoShow: vi.fn(), onViewRecord: vi.fn(),
    };
    const pending = renderToStaticMarkup(<AppointmentsTable {...props} loading />);
    const ready = renderToStaticMarkup(<AppointmentsTable {...props} />);
    const header = /<thead>[\s\S]*?<\/thead>/;

    expect(pending.match(header)?.[0]).toBe(ready.match(header)?.[0]);
    expect(pending).toContain('aria-busy="true"');
    if (role === "DOCTOR") expect(pending).not.toContain("Chuyên khoa");
    else expect(pending).toContain("Chuyên khoa");
  });
});
