// @vitest-environment happy-dom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm as AuthPage } from "../src/features/users/auth-form";
import { ProfileForm } from "../src/features/users/profile-form";
import type { ClinicRole, Session } from "../src/lib/session/session";

Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });

let currentSession: Session;
const mockPush = vi.fn();
const mockSignIn = vi.fn();
const mockSignOut = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn() }),
  usePathname: () => "/auth",
}));

vi.mock("../src/lib/session/session-context", () => ({
  useSession: () => currentSession,
}));

function makeSession(role?: ClinicRole): Session {
  return {
    status: role ? "authenticated" : "unauthenticated",
    identity: role
      ? { id: "u-12345678", role, displayName: "Nguyễn Văn Bác Sĩ", email: "doctor@clinic.local" }
      : null,
    getAccessToken: async () => (role ? "test-token" : null),
    signIn: mockSignIn,
    signOut: mockSignOut,
  };
}

function envelope(data: unknown, status = 200) {
  return new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function changeInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function blurInput(input: HTMLInputElement) {
  input.dispatchEvent(new Event("blur", { bubbles: false }));
  input.dispatchEvent(new Event("focusout", { bubbles: true }));
}

describe("Auth & Profile Pages (M3-WEB-030)", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    process.env.NEXT_PUBLIC_API_BASE_URL = "http://gateway.test";
    mockPush.mockReset();
    mockSignIn.mockReset();
    mockSignOut.mockReset();
    localStorage.clear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  describe("AuthPage (/auth)", () => {
    async function click(label: string) {
      const button = Array.from(host.querySelectorAll("button")).find(item => item.textContent === label);
      expect(button).toBeTruthy();
      await act(async () => button!.click());
    }

    async function fill(name: string, text: string) {
      await act(async () => changeInput(host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!, text));
    }

    it("waits for TOTP before sending email, then confirms both passwords without requesting TOTP again", async () => {
      currentSession = makeSession();
      const context = "a".repeat(43);
      const fetcher = vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(envelope({ accepted: true, mode: "email_otp", recoveryRequestId: context }))
        .mockResolvedValueOnce(envelope(null));
      await act(async () => root.render(<AuthPage />));
      await click("Quên mật khẩu?");
      await click("Tiếp tục");
      expect(host.textContent).toContain("Nhập email hợp lệ");
      expect(fetcher).not.toHaveBeenCalled();
      await fill("email", "test@example.org");
      await click("Tiếp tục");
      expect(host.querySelector("#auth-totp")).toBeTruthy();
      await fill("otp", "123");
      await click("Xác thực và gửi email");
      expect(host.textContent).toContain("Nhập đủ 6 chữ số");
      expect(fetcher).not.toHaveBeenCalled();
      await fill("otp", "012345");
      await click("Xác thực và gửi email");
      expect(host.querySelectorAll('input[type="password"]')).toHaveLength(3);
      expect(host.querySelector("#auth-totp")).toBeNull();
      await fill("temporary", "000789");
      await fill("password", "example password");
      await fill("confirmation", "wrong");
      await click("Đặt lại mật khẩu");
      expect(host.textContent).toContain("Nhập lại đúng mật khẩu mới.");
      expect(fetcher).toHaveBeenCalledTimes(1);
      await fill("confirmation", "example password");
      await click("Đặt lại mật khẩu");
      expect(fetcher.mock.calls.map(([url, init]) => [
        String(url).split("/password/")[1], JSON.parse(String(init?.body)),
      ])).toEqual([
        ["forgot", { email: "test@example.org", otp: "012345" }],
        ["reset", { email: "test@example.org", temporaryPassword: "000789", newPassword: "example password",
          confirmPassword: "example password", recoveryRequestId: context }],
      ]);
      expect(host.textContent).toContain("Đã đặt lại mật khẩu");
      expect(host.querySelector("input")).toBeNull();
      await click("Quay lại đăng nhập");
      expect(host.querySelector<HTMLInputElement>("#auth-email")?.value).toBe("test@example.org");
      expect(mockSignIn).not.toHaveBeenCalled();
    });

    it("stays on invalid TOTP and preserves passwords when reauthorizing a link-mode resend", async () => {
      currentSession = makeSession();
      const failure = (code: string, status: number) => new Response(JSON.stringify({ success: false, error: { code } }), { status });
      const fetcher = vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(failure("MFA_CODE_INVALID", 403))
        .mockResolvedValueOnce(envelope({ accepted: true, mode: "link", recoveryRequestId: "a".repeat(43) }))
        .mockResolvedValueOnce(failure("AUTH_RECOVERY_INVALID", 400))
        .mockResolvedValueOnce(envelope({ accepted: true, mode: "link", recoveryRequestId: "b".repeat(43) }));
      await act(async () => root.render(<AuthPage />));
      await click("Quên mật khẩu?");
      await fill("email", "test@example.org");
      await click("Tiếp tục");
      await fill("otp", "012345");
      await click("Xác thực và gửi email");
      expect(host.textContent).toContain("Kiểm tra lại email");
      expect(host.querySelector("#reset-temporary")).toBeNull();
      await fill("otp", "123456");
      await click("Xác thực và gửi email");
      await fill("temporary", "expired");
      await fill("password", "example password");
      await fill("confirmation", "example password");
      await click("Đặt lại mật khẩu");
      expect(host.textContent).toContain("đã hết hạn");
      expect(fetcher).toHaveBeenCalledTimes(3);
      await click("Gửi lại email");
      expect(fetcher).toHaveBeenCalledTimes(3);
      expect(host.querySelector<HTMLInputElement>("#auth-totp")?.value).toBe("");
      await fill("otp", "654321");
      await click("Xác thực và gửi email");
      expect(fetcher).toHaveBeenCalledTimes(4);
      expect(host.querySelector<HTMLInputElement>("#reset-temporary")?.value).toBe("");
      expect(host.querySelector<HTMLInputElement>("#reset-password")?.value).toBe("example password");
      await click("Đổi email");
      expect(host.querySelector<HTMLInputElement>("[name=email]")?.value).toBe("test@example.org");
    });

    it("renders unauthenticated form with Health&Human branding and inputs", async () => {
      currentSession = makeSession();

      await act(async () => {
        root.render(<AuthPage />);
      });

      expect(host.textContent).toContain("Health&Human");
      expect(host.textContent).toContain("Đăng nhập quản lý");
      expect(host.querySelector("form[aria-label='Đăng nhập quản lý']")).toBeTruthy();
      expect(host.querySelector("#auth-email")).toBeTruthy();
      expect(host.querySelector("#auth-password")).toBeTruthy();
      expect(host.querySelector("button[type='submit']")).toBeTruthy();
    });

    it("displays error message when submitting empty fields", async () => {
      currentSession = makeSession();

      await act(async () => {
        root.render(<AuthPage />);
      });

      const form = host.querySelector("form")!;
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(host.textContent).toContain("Vui lòng điền đầy đủ email và mật khẩu.");
    });

    it("calls session.signIn and redirects to the dashboard on valid submit", async () => {
      currentSession = makeSession();
      mockSignIn.mockResolvedValueOnce(undefined);

      await act(async () => {
        root.render(<AuthPage />);
      });

      const emailInput = host.querySelector("#auth-email") as HTMLInputElement;
      const passInput = host.querySelector("#auth-password") as HTMLInputElement;
      const form = host.querySelector("form")!;

      await act(async () => {
        changeInput(emailInput, "admin@clinic.vn");
        changeInput(passInput, "password123");
      });

      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(mockSignIn).toHaveBeenCalledWith("admin@clinic.vn", "password123");
      expect(mockPush).toHaveBeenCalledWith("/dashboard");
    });

    it("shows TOTP MFA step for STAFF/ADMIN when login requires MFA", async () => {
      const mockVerifyMfa = vi.fn().mockResolvedValueOnce(undefined);
      currentSession = {
        ...makeSession(),
        signIn: vi.fn().mockResolvedValueOnce({ pendingMfa: true, challengeId: "ch-123" }),
        verifyMfa: mockVerifyMfa,
      };

      await act(async () => {
        root.render(<AuthPage />);
      });

      const emailInput = host.querySelector("#auth-email") as HTMLInputElement;
      const passInput = host.querySelector("#auth-password") as HTMLInputElement;
      const form = host.querySelector("form")!;

      await act(async () => {
        changeInput(emailInput, "staff@clinic.vn");
        changeInput(passInput, "password123");
      });

      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(host.textContent).toContain("Xác thực 2 bước (TOTP)");
      const totpInput = host.querySelector("#auth-totp") as HTMLInputElement;
      expect(totpInput).toBeTruthy();

      const mfaForm = host.querySelector("form")!;
      await act(async () => {
        changeInput(totpInput, "123456");
      });

      await act(async () => {
        mfaForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(mockVerifyMfa).toHaveBeenCalledWith("123456", "ch-123");
      expect(mockPush).toHaveBeenCalledWith("/dashboard");
    });

    it("toggles password visibility when eye button is clicked", async () => {
      currentSession = makeSession();

      await act(async () => {
        root.render(<AuthPage />);
      });

      const passInput = host.querySelector("#auth-password") as HTMLInputElement;
      expect(passInput.type).toBe("password");

      const toggleBtn = host.querySelector("button[aria-label='Hiện mật khẩu']") as HTMLButtonElement;
      expect(toggleBtn).toBeTruthy();

      await act(async () => {
        toggleBtn.click();
      });

      expect(passInput.type).toBe("text");
      expect(toggleBtn.getAttribute("aria-label")).toBe("Ẩn mật khẩu");

      await act(async () => {
        toggleBtn.click();
      });

      expect(passInput.type).toBe("password");
      expect(toggleBtn.getAttribute("aria-label")).toBe("Hiện mật khẩu");
    });

    it("remembers only the email and removes it when unchecked", async () => {
      currentSession = makeSession();
      mockSignIn.mockResolvedValue(undefined);
      localStorage.setItem("clinic_remembered_email", "saved@clinic.vn");

      await act(async () => {
        root.render(<AuthPage />);
      });

      const emailInput = host.querySelector("#auth-email") as HTMLInputElement;
      const rememberCheckbox = host.querySelector("#auth-remember-me") as HTMLInputElement;

      expect(emailInput.value).toBe("saved@clinic.vn");
      expect(rememberCheckbox.checked).toBe(true);
      expect(host.querySelector("label[for='auth-remember-me']")?.textContent).toBe("Ghi nhớ email");

      const passInput = host.querySelector("#auth-password") as HTMLInputElement;
      const form = host.querySelector("form")!;

      await act(async () => {
        changeInput(passInput, "password123");
      });

      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(localStorage.getItem("clinic_remembered_email")).toBe("saved@clinic.vn");

      // Now uncheck and submit with different email
      await act(async () => {
        changeInput(emailInput, "temporary@clinic.vn");
        rememberCheckbox.click();
      });

      expect(rememberCheckbox.checked).toBe(false);

      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });

      expect(localStorage.getItem("clinic_remembered_email")).toBeNull();
      localStorage.clear();
    });

    it("handles login flow correctly for each role (DOCTOR, STAFF, ADMIN)", async () => {
      currentSession = makeSession();
      mockSignIn.mockResolvedValue(undefined);

      const testRoles = [
        { email: "doctor@clinic.vn", pass: "docPass123" },
        { email: "staff@clinic.vn", pass: "staffPass123" },
        { email: "admin@clinic.vn", pass: "adminPass123" },
      ];

      for (const credential of testRoles) {
        mockSignIn.mockClear();
        mockPush.mockClear();

        await act(async () => {
          root.render(<AuthPage />);
        });

        const emailInput = host.querySelector("#auth-email") as HTMLInputElement;
        const passInput = host.querySelector("#auth-password") as HTMLInputElement;
        const form = host.querySelector("form")!;

        await act(async () => {
          changeInput(emailInput, credential.email);
          changeInput(passInput, credential.pass);
        });

        await act(async () => {
          form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        });

        expect(mockSignIn).toHaveBeenCalledWith(credential.email, credential.pass);
        expect(mockPush).toHaveBeenCalledWith("/dashboard");
      }
    });

    it("renders authenticated screen with ConfirmModal on sign out", async () => {
      currentSession = makeSession("DOCTOR");

      await act(async () => {
        root.render(<AuthPage />);
      });

      expect(host.textContent).toContain("Đã đăng nhập");
      expect(host.textContent).toContain("Nguyễn Văn Bác Sĩ");

      // Find the dashboard button
      const dashboardBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Vào bảng điều khiển")
      )!;
      await act(async () => {
        dashboardBtn.click();
      });
      expect(mockPush).toHaveBeenCalledWith("/dashboard");

      // Find the logout button
      const logoutBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Đăng xuất")
      )!;
      await act(async () => {
        logoutBtn.click();
      });

      // Confirm modal should appear
      expect(host.textContent).toContain("Xác nhận đăng xuất");

      // Click Confirm button inside modal
      const confirmBtns = Array.from(host.querySelectorAll("button")).filter(
        (b) => b.textContent?.trim() === "Đăng xuất tất cả thiết bị"
      );
      // The last one is inside the modal footer
      const modalConfirmBtn = confirmBtns[confirmBtns.length - 1];
      await act(async () => {
        modalConfirmBtn.click();
      });

      expect(mockSignOut).toHaveBeenCalled();
    });
  });

  describe("ProfileForm (/profile)", () => {
    const mockProfile = {
      id: "u-12345678",
      email: "doctor@clinic.local",
      fullName: "BS. Trần Văn Nam",
      phone: "0901234567",
      role: "DOCTOR",
      status: "ACTIVE",
    };

    beforeEach(() => {
      currentSession = makeSession("DOCTOR");
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
        const url = new URL(String(input));
        const method = options?.method ?? "GET";

        if (url.pathname === "/api/v1/users/me" && method === "GET") {
          return envelope(mockProfile);
        }

        if (url.pathname === "/api/v1/users/me" && method === "PATCH") {
          const body = JSON.parse(String(options?.body));
          return envelope({
            ...mockProfile,
            fullName: body.fullName,
            phone: body.phone,
          });
        }

        return envelope({});
      });
    });

    it("loads and displays profile information", async () => {
      await act(async () => {
        root.render(<ProfileForm />);
      });

      expect(host.textContent).toContain("Hồ sơ cá nhân");
      const nameInput = host.querySelector("#profile-fullname") as HTMLInputElement;
      expect(nameInput.value).toBe("BS. Trần Văn Nam");
      expect((host.querySelector("#profile-email") as HTMLInputElement).value).toBe("doctor@clinic.local");
    });

    it("directs a doctor without an Authenticator factor to enroll at sign-in", async () => {
      await act(async () => root.render(<ProfileForm />));
      expect(host.textContent).toContain("Chưa thiết lập");
      expect(host.textContent).toContain("Đăng nhập lại để thiết lập Authenticator");
      expect(host.textContent).not.toContain("Thiết lập mã QR Authenticator");
    });

    it("shows the verified status without a second enrollment action for a doctor", async () => {
      const fallback = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((input, options) => {
        if (new URL(String(input)).pathname === "/api/v1/auth/mfa/factors") {
          return Promise.resolve(envelope({ items: [{ type: "totp", status: "verified" }] }));
        }
        return fallback(input, options);
      });
      await act(async () => root.render(<ProfileForm />));
      expect(host.textContent).toContain("Đã kích hoạt");
      expect(host.textContent).not.toContain("Thiết lập mã QR Authenticator");
      expect(host.textContent).not.toContain("Thiết lập lại mã QR mới");
    });

    it("validates full name and phone inline on blur", async () => {
      await act(async () => {
        root.render(<ProfileForm />);
      });

      const nameInput = host.querySelector("#profile-fullname") as HTMLInputElement;
      const phoneInput = host.querySelector("#profile-phone") as HTMLInputElement;

      // Set name to single character (invalid) and blur
      await act(async () => {
        changeInput(nameInput, "A");
        blurInput(nameInput);
      });

      expect(host.textContent).toContain("Họ và tên phải có ít nhất 2 ký tự.");
      expect(nameInput.getAttribute("aria-invalid")).toBe("true");

      // Set phone to invalid string and blur
      await act(async () => {
        changeInput(phoneInput, "invalid-phone-abc");
        blurInput(phoneInput);
      });

      expect(host.textContent).toContain("Số điện thoại không hợp lệ");
      expect(phoneInput.getAttribute("aria-invalid")).toBe("true");
    });

    it("opens ConfirmModal on save and updates profile upon confirmation", async () => {
      const updateIdentitySpy = vi.fn();
      currentSession = { ...currentSession, updateIdentity: updateIdentitySpy };
      await act(async () => {
        root.render(<ProfileForm />);
      });

      const nameInput = host.querySelector("#profile-fullname") as HTMLInputElement;
      const saveBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Lưu thay đổi")
      )!;

      // Update name
      await act(async () => {
        changeInput(nameInput, "BS. Trần Văn Nam Mới");
      });

      // Click save
      await act(async () => {
        saveBtn.click();
      });

      // Confirm modal opens
      expect(host.textContent).toContain("Xác nhận lưu thay đổi");
      expect(host.textContent).toContain("Bạn có chắc chắn muốn cập nhật thông tin hồ sơ cá nhân?");

      // Confirm modal action
      const modalConfirmBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Lưu thay đổi" && b.getAttribute("type") !== "submit"
      )!;

      await act(async () => {
        modalConfirmBtn.click();
      });

      // Verify success notice and immediate session identity sync for AppShell header
      expect(host.textContent).toContain("Đã cập nhật hồ sơ cá nhân thành công.");
      expect(updateIdentitySpy).toHaveBeenCalledWith({
        displayName: "BS. Trần Văn Nam Mới",
        phone: "0901234567",
      });
    });

    it("preserves user input values and displays alert when API save request fails", async () => {
      // Mock PATCH to return failure
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
        const url = new URL(String(input));
        const method = options?.method ?? "GET";

        if (url.pathname === "/api/v1/users/me" && method === "GET") {
          return envelope(mockProfile);
        }

        if (url.pathname === "/api/v1/users/me" && method === "PATCH") {
          return new Response(
            JSON.stringify({
              success: false,
              error: { code: "INTERNAL_ERROR", message: "Máy chủ cơ sở dữ liệu tạm thời bận." },
            }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }

        return envelope({});
      });

      await act(async () => {
        root.render(<ProfileForm />);
      });

      const nameInput = host.querySelector("#profile-fullname") as HTMLInputElement;
      const phoneInput = host.querySelector("#profile-phone") as HTMLInputElement;
      const saveBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Lưu thay đổi")
      )!;

      // Type new inputs
      await act(async () => {
        changeInput(nameInput, "BS. Hoàng Văn Thử Nghiệm");
        changeInput(phoneInput, "0988776655");
      });

      // Submit
      await act(async () => {
        saveBtn.click();
      });

      // Confirm in modal
      const modalConfirmBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Lưu thay đổi" && b.getAttribute("type") !== "submit"
      )!;

      await act(async () => {
        modalConfirmBtn.click();
      });

      // Error alert should show up
      expect(host.textContent).toContain("Máy chủ cơ sở dữ liệu tạm thời bận.");

      // CRITICAL CHECK: User input is NOT wiped or reset on failure!
      expect(nameInput.value).toBe("BS. Hoàng Văn Thử Nghiệm");
      expect(phoneInput.value).toBe("0988776655");
    });

    it("keeps edits when session metadata changes during recovery", async () => {
      await act(async () => {
        root.render(<ProfileForm />);
      });
      const name = host.querySelector("#profile-fullname") as HTMLInputElement;
      await act(async () => {
        changeInput(name, "Tên đang sửa");
        currentSession = { ...currentSession, recovery: { message: "Mất kết nối", pending: false, retry: vi.fn() } };
        root.render(<ProfileForm />);
      });
      expect(name.value).toBe("Tên đang sửa");
      const save = host.querySelector("button[type='submit']") as HTMLButtonElement;
      expect(save.disabled).toBe(true);
      await act(async () => {
        currentSession = { ...currentSession, recovery: undefined };
        root.render(<ProfileForm />);
      });
      expect(name.value).toBe("Tên đang sửa");
      expect(save.disabled).toBe(false);
      expect(vi.mocked(fetch).mock.calls.filter(([url, options]) => String(url).includes("/api/v1/users/me") && (!options?.method || options.method === "GET"))).toHaveLength(1);
    });

    it("confirms the provider's global logout scope before signing out", async () => {
      await act(async () => {
        root.render(<ProfileForm />);
      });

      const logoutBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Đăng xuất tất cả thiết bị")
      )!;

      await act(async () => {
        logoutBtn.click();
      });

      expect(host.textContent).toContain("Xác nhận đăng xuất");
      expect(host.textContent).toContain(
        "Đăng xuất tài khoản trên tất cả thiết bị?"
      );
      expect(mockSignOut).not.toHaveBeenCalled();

      // Confirm logout in modal
      const modalLogoutBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Đăng xuất tất cả thiết bị" && !!b.closest("[role='dialog']")
      )!;

      await act(async () => {
        modalLogoutBtn.click();
      });

      expect(mockSignOut).toHaveBeenCalled();
    });

    it("renders active sessions and allows revoking a non-current session", async () => {
      const mockSessions = [
        {
          sessionId: "sess-current",
          isCurrent: true,
          role: "DOCTOR",
          state: "ACTIVE",
          startedAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
          deviceInfo: "Chrome on macOS",
        },
        {
          sessionId: "sess-other",
          isCurrent: false,
          role: "DOCTOR",
          state: "ACTIVE",
          startedAt: new Date(Date.now() - 3600000).toISOString(),
          lastActiveAt: new Date(Date.now() - 1800000).toISOString(),
          deviceInfo: "Safari on iPhone",
        },
      ];

      const deleteSpy = vi.fn();

      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
        const url = new URL(String(input));
        const method = options?.method ?? "GET";

        if (url.pathname === "/api/v1/users/me" && method === "GET") {
          return envelope(mockProfile);
        }
        if (url.pathname === "/api/v1/auth/sessions" && method === "GET") {
          return envelope({ items: mockSessions });
        }
        if (url.pathname === "/api/v1/auth/sessions/sess-other" && method === "DELETE") {
          deleteSpy();
          return envelope({ sessionId: "sess-other", revoked: true });
        }
        return envelope({});
      });

      await act(async () => {
        root.render(<ProfileForm />);
      });

      expect(host.textContent).toContain("Chrome on macOS");
      expect(host.textContent).toContain("Phiên hiện tại");
      expect(host.textContent).toContain("Safari on iPhone");

      const revokeBtns = Array.from(host.querySelectorAll("button")).filter(
        (b) => b.textContent?.trim() === "Thu hồi"
      );
      expect(revokeBtns.length).toBe(1);

      await act(async () => {
        revokeBtns[0].click();
      });

      expect(host.textContent).toContain("Xác nhận thu hồi phiên đăng nhập");

      const modalConfirmBtn = Array.from(host.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Thu hồi phiên" && !!b.closest("[role='dialog']")
      )!;

      await act(async () => {
        modalConfirmBtn.click();
      });

      expect(deleteSpy).toHaveBeenCalled();
      expect(host.textContent).toContain("Đã thu hồi phiên đăng nhập thành công.");
    });
  });
});
