// @vitest-environment happy-dom

import React, { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider, useSession } from "../src/lib/session/session-context";
import { AppShell } from "../src/components/app-shell";
import { NotificationProvider } from "../src/features/notifications/notification-context";
import { BrowserDataProvider } from "../src/lib/data/browser-data";
import { AuthForm } from "../src/features/users/auth-form";
import { ApiClientError } from "../src/lib/api/client";

Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });

const mockPush = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => "/auth",
  useRouter: () => ({ push: mockPush }),
}));

function AuthScreen() {
  return (
    <SessionProvider>
      <BrowserDataProvider>
        <NotificationProvider>
          <AppShell><AuthForm /></AppShell>
        </NotificationProvider>
      </BrowserDataProvider>
    </SessionProvider>
  );
}

function fillAuthInput(host: HTMLElement, id: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(id)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function submitAuthForm(host: HTMLElement) {
  host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function TestConsumer({ onSession }: { onSession?: (session: ReturnType<typeof useSession>) => void }) {
  const session = useSession();
  useEffect(() => {
    onSession?.(session);
  }, [session, onSession]);

  return (
    <div data-testid="session-info">
      <span data-testid="status">{session.status}</span>
      <span data-testid="user-id">{session.identity?.id ?? "none"}</span>
      <span data-testid="role">{session.identity?.role ?? "none"}</span>
      <span data-testid="recovery">{session.recovery?.message ?? "none"}</span>
      <span data-testid="pending">{session.recovery?.pending ? "pending" : "idle"}</span>
    </div>
  );
}

const mockStoredSession = {
  accessToken: "initial-access-token",
  refreshToken: "initial-refresh-token",
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  identity: {
    id: "user-test-1",
    role: "DOCTOR" as const,
    displayName: "BS. Nguyễn Văn A",
    email: "doctor@clinic.local",
  },
};

const expiredStoredSession = {
  ...mockStoredSession,
  expiresAt: new Date(Date.now() - 60_000).toISOString(),
};

describe("SessionProvider Recovery, Concurrency & Terminal Errors", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    process.env.NEXT_PUBLIC_API_BASE_URL = "http://gateway.test";
    localStorage.clear();
    mockPush.mockClear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it("loads authenticated session from valid localStorage on mount", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(mockStoredSession));

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer />
        </SessionProvider>
      );
    });

    expect(host.querySelector("[data-testid='status']")?.textContent).toBe("authenticated");
    expect(host.querySelector("[data-testid='user-id']")?.textContent).toBe("user-test-1");
    expect(host.querySelector("[data-testid='role']")?.textContent).toBe("DOCTOR");
  });

  it.each([
    { idleMs: 900_000, absoluteMs: 28_800_000 },
    { idleMs: 900_000, absoluteMs: 60_000 }
  ])("signs out a doctor at the earlier session deadline ($idleMs, $absoluteMs)", async ({ idleMs, absoluteMs }) => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const fetcher = vi.spyOn(globalThis, "fetch");
      localStorage.setItem("clinic_web_session", JSON.stringify({
        ...mockStoredSession,
        expiresAt: new Date(now + 3600_000).toISOString(),
        idleExpiresAt: new Date(now + idleMs).toISOString(),
        absoluteExpiresAt: new Date(now + absoluteMs).toISOString()
      }));
      await act(async () => root.render(<SessionProvider><TestConsumer /></SessionProvider>));
      const deadline = Math.min(idleMs, absoluteMs);
      act(() => vi.advanceTimersByTime(deadline - 1));
      expect(host.querySelector("[data-testid='status']")?.textContent).toBe("authenticated");

      act(() => vi.advanceTimersByTime(1));
      expect(host.querySelector("[data-testid='status']")?.textContent).toBe("unauthenticated");
      expect(localStorage.getItem("clinic_web_session")).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the password error without remounting the login form while the request is pending", async () => {
    let resolveLogin!: (response: Response) => void;
    const login = new Promise<Response>((resolve) => { resolveLogin = resolve; });
    vi.spyOn(globalThis, "fetch").mockReturnValueOnce(login);
    await act(async () => root.render(<AuthScreen />));
    await act(async () => {
      fillAuthInput(host, "#auth-email", "staff@clinic.test");
      fillAuthInput(host, "#auth-password", "wrong-password");
    });
    await act(async () => { submitAuthForm(host); });
    expect(host.querySelector<HTMLInputElement>("#auth-email")?.value).toBe("staff@clinic.test");

    await act(async () => {
      resolveLogin(Response.json({
        success: false,
        error: { code: "AUTH_INVALID_CREDENTIALS", message: "Email hoặc mật khẩu không đúng" },
      }, { status: 401 }));
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Email hoặc mật khẩu không đúng");
    expect(host.querySelector("button[type='submit']")?.hasAttribute("disabled")).toBe(false);
  });

  it.each(["STAFF", "ADMIN", "DOCTOR"])("renders the QR and completes first-time %s login", async (role) => {
    let finishLogin!: () => void;
    const login = new Promise<void>((resolve) => { finishLogin = resolve; });
    const sessionId = "00000000-0000-4000-8000-000000000001";
    const factorId = "00000000-0000-4000-8000-000000000002";
    const enrollChallengeId = "00000000-0000-4000-8000-000000000003";
    const loginChallengeId = "00000000-0000-4000-8000-000000000004";
    const secret = "JBSWY3DPEHPK3PXP";
    let enrolled = false;
    const verifies: unknown[] = [];
    const fixture = (data: unknown, status = 200) => Response.json({ success: true, data }, { status });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe("http://gateway.test");
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      switch (url.pathname) {
        case "/api/v1/auth/login":
          await login;
          return fixture({
            accessToken: "test-access-token",
            refreshToken: "test-refresh-token",
            expiresIn: 3600,
            user: { id: "user-1", role },
            session: { sessionId, state: "PENDING_MFA" },
          });
        case "/api/v1/auth/mfa/totp/enroll":
          return fixture({ factorId, secret, qrCode: `otpauth://totp/Clinic:fixture?secret=${secret}` }, 201);
        case "/api/v1/auth/mfa/challenges":
          if (body.purpose === "ENROLL_TOTP") {
            expect(body).toEqual({ purpose: "ENROLL_TOTP", factorId });
            return fixture({ challengeId: enrollChallengeId }, 201);
          }
          expect(body).toEqual({ purpose: "STAFF_ADMIN_LOGIN" });
          return enrolled ? fixture({ challengeId: loginChallengeId }, 201)
            : Response.json({ success: false, error: { code: "MFA_FACTOR_NOT_FOUND" } }, { status: 404 });
        case "/api/v1/auth/mfa/verify":
          verifies.push(body);
          if (body.challengeId === enrollChallengeId) {
            enrolled = true;
            return fixture({ purpose: "ENROLL_TOTP", ...(role === "DOCTOR" ? { session: {
              sessionId, state: "ACTIVE", idleExpiresAt: new Date(Date.now() + 900_000).toISOString(),
              absoluteExpiresAt: new Date(Date.now() + 28_800_000).toISOString(),
            } } : {}) });
          }
          return fixture({ purpose: "STAFF_ADMIN_LOGIN", session: { sessionId, state: "ACTIVE" } });
        case "/api/v1/users/me":
          return fixture({ fullName: "Nhân viên thử nghiệm" });
        case "/api/v1/notifications/unread-count":
          return fixture({ unreadCount: 0 });
        default:
          throw new Error(`Unexpected request: ${url.pathname}`);
      }
    });

    await act(async () => root.render(<AuthScreen />));
    await act(async () => {
      fillAuthInput(host, "#auth-email", "staff@clinic.test");
      fillAuthInput(host, "#auth-password", "sample-password");
    });
    await act(async () => { submitAuthForm(host); });
    await act(async () => { finishLogin(); });
    const qr = host.querySelector('svg[aria-label="Mã QR thiết lập Authenticator"]');
    expect(qr?.querySelectorAll("path")).toHaveLength(2);
    expect(host.querySelector('img[src*="qrserver.com"]')).toBeNull();

    await act(async () => { fillAuthInput(host, "#auth-totp", "012345"); });
    await act(async () => { submitAuthForm(host); });
    expect(verifies).toEqual([{ challengeId: enrollChallengeId, code: "012345", sessionId }]);
    if (role === "DOCTOR") {
      expect(mockPush).toHaveBeenCalledWith("/dashboard");
      expect(JSON.parse(localStorage.getItem("clinic_web_session")!)).toMatchObject({ sessionId, idleExpiresAt: expect.any(String) });
      return;
    }
    expect(host.textContent).toContain("Chờ mã 6 số mới");
    expect(host.querySelector('svg[aria-label="Mã QR thiết lập Authenticator"]')).toBeNull();
    expect(localStorage.getItem("clinic_web_session")).toBeNull();
    expect(mockPush).not.toHaveBeenCalled();

    await act(async () => { fillAuthInput(host, "#auth-totp", "654321"); });
    await act(async () => { submitAuthForm(host); });
    expect(verifies).toEqual([
      { challengeId: enrollChallengeId, code: "012345", sessionId },
      { challengeId: loginChallengeId, code: "654321", sessionId },
    ]);
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
  });

  it("handles 5xx / network error during refresh by setting recovery and blocking access token", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(expiredStoredSession));

    let fetchCallCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        fetchCallCount++;
        return new Response(JSON.stringify({ success: false, error: { code: "INTERNAL_ERROR" } }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(null, { status: 404 });
    });

    let currentSession: ReturnType<typeof useSession> | undefined;

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer onSession={(s) => { currentSession = s; }} />
        </SessionProvider>
      );
    });

    // Wait for the mount restore call
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(fetchCallCount).toBeGreaterThanOrEqual(1);
    expect(host.querySelector("[data-testid='recovery']")?.textContent).toContain("Chưa thể làm mới phiên đăng nhập");

    // Credential is preserved in localStorage
    expect(localStorage.getItem("clinic_web_session")).not.toBeNull();

    // Access token usage throws SESSION_UNAVAILABLE ApiClientError rather than sending expired token
    await expect(currentSession!.getAccessToken()).rejects.toMatchObject({
      code: "SESSION_UNAVAILABLE",
    });
  });

  it("coalesces concurrent refresh calls into a single network request", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(expiredStoredSession));

    let refreshCallCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        refreshCallCount++;
        await new Promise((r) => setTimeout(r, 60));
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: "new-access-token",
              refreshToken: "new-refresh-token",
              expiresIn: 3600,
              user: { id: "user-test-1", role: "DOCTOR" },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(null, { status: 404 });
    });

    let capturedSession: ReturnType<typeof useSession> | undefined;

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer onSession={(s) => { capturedSession = s; }} />
        </SessionProvider>
      );
    });

    // Trigger multiple concurrent getAccessToken calls
    let tokens: [string | null, string | null, string | null] = [null, null, null];
    await act(async () => {
      tokens = await Promise.all([
        capturedSession!.getAccessToken(),
        capturedSession!.getAccessToken(),
        capturedSession!.getAccessToken(),
      ]);
    });

    expect(tokens[0]).toBe("new-access-token");
    expect(tokens[1]).toBe("new-access-token");
    expect(tokens[2]).toBe("new-access-token");
    expect(refreshCallCount).toBe(1);
  });

  it("clears local session immediately on 401 Unauthorized during refresh", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(expiredStoredSession));

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        return new Response(
          JSON.stringify({ success: false, error: { code: "REFRESH_TOKEN_EXPIRED" } }),
          { status: 401, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(null, { status: 404 });
    });

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer />
        </SessionProvider>
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(host.querySelector("[data-testid='status']")?.textContent).toBe("unauthenticated");
    expect(localStorage.getItem("clinic_web_session")).toBeNull();
  });

  it("clears local session on terminal 403 error (ACCOUNT_LOCKED)", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(expiredStoredSession));

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        return new Response(
          JSON.stringify({ success: false, error: { code: "ACCOUNT_LOCKED", message: "Tài khoản bị khóa" } }),
          { status: 403, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(null, { status: 404 });
    });

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer />
        </SessionProvider>
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(host.querySelector("[data-testid='status']")?.textContent).toBe("unauthenticated");
    expect(localStorage.getItem("clinic_web_session")).toBeNull();
  });

  it("clears local session if refresh returns a different user identity to prevent cross-account leak", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(expiredStoredSession));

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/auth/refresh")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: "token-other-user",
              refreshToken: "refresh-other-user",
              expiresIn: 3600,
              user: { id: "different-user-999", role: "STAFF" },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(null, { status: 404 });
    });

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer />
        </SessionProvider>
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(host.querySelector("[data-testid='status']")?.textContent).toBe("unauthenticated");
    expect(localStorage.getItem("clinic_web_session")).toBeNull();
  });

  it("syncs logout across browser tabs via storage event", async () => {
    localStorage.setItem("clinic_web_session", JSON.stringify(mockStoredSession));

    await act(async () => {
      root.render(
        <SessionProvider>
          <TestConsumer />
        </SessionProvider>
      );
    });

    expect(host.querySelector("[data-testid='status']")?.textContent).toBe("authenticated");

    // Simulate another tab clearing the session
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "clinic_web_session",
          newValue: null,
        })
      );
    });

    expect(host.querySelector("[data-testid='status']")?.textContent).toBe("unauthenticated");
    expect(host.querySelector("[data-testid='user-id']")?.textContent).toBe("none");
  });
});
