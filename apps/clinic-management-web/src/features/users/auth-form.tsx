"use client";

import { QRCodeSVG } from "qrcode.react";

import React, { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useSession } from "../../lib/session/session-context";
import { sessionDisplayName, type MfaEnrollmentInfo } from "../../lib/session/session";
import { Alert, Button, ConfirmModal, Input } from "../../components/ui";
import { PasswordRecovery } from "./password-recovery";
import styles from "./auth-form.module.css";

const REMEMBERED_EMAIL_KEY = "clinic_remembered_email";

function formatSecretGroups(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export function AuthForm() {
  const router = useRouter();
  const session = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberEmail, setRememberEmail] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [enrollingMfa, setEnrollingMfa] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [mfaPending, setMfaPending] = useState<{
    challengeId?: string;
    enrollment?: MfaEnrollmentInfo;
    requiresLoginCode?: boolean;
  } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const totpRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem(REMEMBERED_EMAIL_KEY);
      if (savedEmail) { setEmail(savedEmail); setRememberEmail(true); }
    } catch { /* Remembering email is optional. */ }
  }, []);

  useEffect(() => {
    if (mfaPending) {
      totpRef.current?.focus();
    }
  }, [mfaPending]);

  useEffect(() => {
    if (!errorMessage) return;
    if (fieldErrors.email) emailRef.current?.focus();
    else if (fieldErrors.password) passwordRef.current?.focus();
    else errorRef.current?.focus();
  }, [errorMessage, fieldErrors]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || session.status === "loading" || session.recovery) return;
    setErrorMessage(null);
    const errors = {
      email: !email.trim() ? "Nhập email của bạn." : emailRef.current?.validity.typeMismatch ? "Nhập email hợp lệ, ví dụ ten@phongkham.vn." : undefined,
      password: !password ? "Nhập mật khẩu của bạn." : undefined,
    };
    setFieldErrors(errors);
    if (errors.email || errors.password) {
      setErrorMessage(!email.trim() || !password ? "Vui lòng điền đầy đủ email và mật khẩu." : "Vui lòng kiểm tra lại email.");
      return;
    }
    setLoading(true);
    try {
      const result = await session.signIn(email.trim(), password);
      try {
        if (rememberEmail) localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
        else localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      } catch { /* Login does not depend on browser storage. */ }
      if (result && typeof result === "object" && "pendingMfa" in result && result.pendingMfa) {
        setMfaPending({
          challengeId: result.challengeId,
          enrollment: result.enrollment,
        });
        setTotpCode("");
        setCopiedSecret(false);
        return;
      }
      router.push("/dashboard");
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : "Đăng nhập thất bại. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  async function handleStartEnrollment() {
    if (!session.enrollMfa || enrollingMfa || loading) return;
    setEnrollingMfa(true);
    setErrorMessage(null);
    setCopiedSecret(false);
    try {
      const enrollment = await session.enrollMfa();
      setMfaPending({
        challengeId: enrollment.challengeId,
        enrollment,
      });
      setTotpCode("");
    } catch (cause) {
      setErrorMessage(
        cause instanceof Error ? cause.message : "Không thể khởi tạo mã QR Authenticator mới."
      );
    } finally {
      setEnrollingMfa(false);
    }
  }

  async function handleMfaSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || !totpCode.trim() || !session.verifyMfa) return;
    setErrorMessage(null);
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setErrorMessage("Mã xác thực TOTP phải gồm đúng 6 chữ số.");
      return;
    }
    setLoading(true);
    try {
      const result = await session.verifyMfa(totpCode.trim(), mfaPending?.challengeId);
      if (result?.requiresLoginCode) {
        setMfaPending({ requiresLoginCode: true });
        setTotpCode("");
        setCopiedSecret(false);
        return;
      }
      router.push("/dashboard");
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : "Xác thực mã TOTP thất bại. Vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  const authenticated = session.status === "authenticated" && !!session.identity;
  const disabled = loading || session.status === "loading";

  return (
    <div className={styles.container}>
      <div className={styles.card}>
        <div className={styles.brandHeader}>
          <span className={styles.brandLogo}>
            <Image src="/images/logo.png" alt="" width={34} height={34} />
          </span>
          <span className={styles.brandName}>Health&amp;Human</span>
        </div>
        {session.recovery ? (
          <>
            <h1 className={styles.title}>Khôi phục phiên đăng nhập</h1>
            <Alert variant="warning">{session.recovery.message}</Alert>
            <div className={styles.actions}>
              <Button type="button" loading={session.recovery.pending} onClick={() => void session.recovery?.retry()}>Thử kết nối lại</Button>
              <Button type="button" variant="outline" onClick={() => setConfirmSignOut(true)}>Đăng xuất tất cả thiết bị</Button>
            </div>
          </>
        ) : authenticated ? (
          <>
            <div className={styles.titleArea}>
              <h1 className={styles.title}>Đã đăng nhập</h1>
              <p className={styles.subtitle}>Bạn đang đăng nhập với tài khoản <strong>{sessionDisplayName(session.identity) || "Tài khoản"}</strong>.</p>
            </div>
            <div className={styles.actions}>
              <Button type="button" onClick={() => router.push("/dashboard")}>Vào bảng điều khiển</Button>
              <Button type="button" variant="outline" onClick={() => setConfirmSignOut(true)}>Đăng xuất tất cả thiết bị</Button>
            </div>
          </>
        ) : mfaPending ? (
          <>
            <div className={styles.titleArea}>
              <h1 className={styles.title}>
                {mfaPending.enrollment
                  ? "Thiết lập Xác thực 2 bước (TOTP)"
                  : "Xác thực 2 bước (TOTP)"}
              </h1>
              <p className={styles.subtitle}>
                {mfaPending.enrollment
                  ? `Quét mã QR hoặc nhập khóa bên dưới vào ứng dụng Authenticator cho tài khoản ${email || "này"}`
                  : mfaPending.requiresLoginCode
                    ? "Đã kích hoạt Authenticator. Chờ mã 6 số mới rồi nhập để đăng nhập."
                    : "Nhập mã xác thực 6 chữ số từ ứng dụng Authenticator của bạn"}
              </p>
            </div>
            {errorMessage && (
              <div tabIndex={-1} ref={errorRef} className={styles.errorSummary}>
                <Alert variant="danger" title="Lỗi xác thực">{errorMessage}</Alert>
              </div>
            )}
            {mfaPending.enrollment && (
              <div className={styles.enrollBox}>
                <div className={styles.qrFrame}>
                  <QRCodeSVG
                    value={mfaPending.enrollment.qrCode}
                    size={176}
                    marginSize={4}
                    title="Mã QR thiết lập Authenticator"
                    role="img"
                    aria-label="Mã QR thiết lập Authenticator"
                  />
                </div>
                <div className={styles.secretBox}>
                  <span>Khóa thiết lập thủ công (nếu không quét được QR):</span>
                  <code className={styles.secretCode}>
                    {formatSecretGroups(mfaPending.enrollment.secret)}
                  </code>
                  <button
                    type="button"
                    className={styles.enrollSwitchBtn}
                    onClick={() => {
                      void navigator.clipboard?.writeText(mfaPending.enrollment!.secret);
                      setCopiedSecret(true);
                    }}
                  >
                    {copiedSecret ? "Đã sao chép khóa" : "Sao chép khóa"}
                  </button>
                </div>
              </div>
            )}
            <form onSubmit={handleMfaSubmit} noValidate aria-label="Xác thực TOTP" className={styles.form}>
              <Input
                ref={totpRef}
                id="auth-totp"
                label="Mã TOTP 6 số"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, ""))}
                required
                disabled={disabled || enrollingMfa}
              />
              <Button type="submit" loading={loading} disabled={disabled || enrollingMfa || totpCode.length !== 6} fullWidth>
                {mfaPending.enrollment ? "Kích hoạt Authenticator" : "Xác nhận đăng nhập"}
              </Button>
              {session.enrollMfa && !mfaPending.requiresLoginCode && (mfaPending.enrollment || !mfaPending.challengeId) && (
                <button
                  type="button"
                  className={styles.enrollSwitchBtn}
                  onClick={() => void handleStartEnrollment()}
                  disabled={disabled || enrollingMfa}
                >
                  {enrollingMfa
                    ? "Đang tạo mã QR mới…"
                    : mfaPending.enrollment
                    ? "Tạo lại mã QR khác"
                    : "Chưa có mã cho tài khoản này? Thiết lập mã QR mới"}
                </button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setMfaPending(null);
                  setErrorMessage(null);
                }}
                disabled={disabled || enrollingMfa}
                fullWidth
              >
                Quay lại đăng nhập
              </Button>
            </form>
          </>
        ) : recovering ? (
          <PasswordRecovery onBack={(recoveredEmail) => {
            if (recoveredEmail) setEmail(recoveredEmail);
            setRecovering(false);
          }} />
        ) : (
          <>
            <div className={styles.titleArea}>
              <h1 className={styles.title}>Đăng nhập quản lý</h1>
              <p className={styles.subtitle}>Dành cho Bác sĩ, Nhân viên và Quản trị viên</p>
            </div>
            {errorMessage && (
              <div tabIndex={-1} ref={errorRef} className={styles.errorSummary}>
                <Alert variant="danger" title="Lỗi đăng nhập">{errorMessage}</Alert>
              </div>
            )}
            <form onSubmit={handleSubmit} noValidate aria-label="Đăng nhập quản lý" className={styles.form}>
              <Input ref={emailRef} id="auth-email" label="Email" type="email" value={email}
                onChange={(event) => setEmail(event.target.value)} required disabled={disabled}
                error={fieldErrors.email} autoComplete="username" />
              <div className={styles.passwordField}>
                <Input ref={passwordRef} id="auth-password" label="Mật khẩu" type={showPassword ? "text" : "password"}
                  value={password} onChange={(event) => setPassword(event.target.value)} required disabled={disabled}
                  error={fieldErrors.password} autoComplete="current-password" />
                <Button type="button" variant="ghost" className={styles.passwordToggle}
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={showPassword} disabled={disabled}>
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </Button>
              </div>
              <div className={styles.loginOptions}>
                <label htmlFor="auth-remember-me" className={styles.rememberLabel}>
                  <input type="checkbox" id="auth-remember-me" checked={rememberEmail}
                    onChange={(event) => setRememberEmail(event.target.checked)} disabled={disabled} />
                  <span>Ghi nhớ email</span>
                </label>
                <Button type="button" variant="ghost" className={styles.textButton} disabled={disabled}
                  onClick={() => {
                    setPassword("");
                    setShowPassword(false);
                    setFieldErrors({});
                    setErrorMessage(null);
                    setRecovering(true);
                  }}>
                  Quên mật khẩu?
                </Button>
              </div>
              {session.status === "loading" && !loading && <p className={styles.subtitle} role="status">Đang kiểm tra phiên đăng nhập…</p>}
              <Button type="submit" loading={loading} disabled={disabled} fullWidth>Đăng nhập</Button>
            </form>
          </>
        )}
      </div>
      <ConfirmModal isOpen={confirmSignOut} onCancel={() => setConfirmSignOut(false)}
        onConfirm={async () => {
          setSigningOut(true);
          try { await session.signOut(); } finally { setSigningOut(false); setConfirmSignOut(false); }
        }}
        title="Xác nhận đăng xuất" description="Đăng xuất tài khoản trên tất cả thiết bị? Những thay đổi chưa lưu sẽ bị mất."
        confirmLabel="Đăng xuất tất cả thiết bị" cancelLabel="Quay lại" variant="danger" loading={signingOut} />
    </div>
  );
}
