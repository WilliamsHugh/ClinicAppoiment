import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Alert, Button, Input } from "../../components/ui";
import { authBaseUrl, authRequest } from "../../lib/session/auth-request";
import { TotpInput } from "./totp-input";
import styles from "./auth-form.module.css";

type Step = "email" | "otp" | "reset" | "done";
type Approval = { recoveryRequestId: string; mode: "email_otp" | "link" };
const labels = {
  temporary: "Mật khẩu tạm thời",
  password: "Mật khẩu mới",
  confirmation: "Xác nhận mật khẩu mới",
};
type Field = keyof typeof labels;
type Errors = Partial<Record<Field | "email" | "otp", string>>;

async function request(path: "forgot" | "recovery/exchange" | "reset", body: object) {
  const { response, payload } = await authRequest(authBaseUrl(), "password/" + path, body);
  if (!response.ok || payload?.success !== true) {
    const code = (payload?.error as { code?: string } | undefined)?.code;
    if (response.status === 429) throw new Error("Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau.");
    if (code === "MFA_CODE_INVALID") throw new Error("Kiểm tra lại email và mã Authenticator. Nếu đã dùng mã này, hãy chờ mã mới.");
    if (code === "STEP_UP_MFA_REQUIRED") throw new Error("Xác thực đã hết hạn. Chọn Gửi lại email để xác thực lại.");
    if (code === "AUTH_RECOVERY_INVALID") throw new Error("Mật khẩu tạm thời không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc chọn Gửi lại email.");
    if (code === "AUTH_PASSWORD_UPDATE_FAILED") throw new Error("Hãy chọn Gửi lại email rồi thử một mật khẩu mới khác.");
    if (code === "AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED") throw new Error("Chức năng cấp lại mật khẩu chưa được cấu hình. Vui lòng liên hệ phòng khám.");
    if (path === "forgot" && response.status === 400) throw new Error("Vui lòng kiểm tra lại địa chỉ email.");
    throw new Error("Chưa thể xử lý yêu cầu. Vui lòng thử lại sau.");
  }
  return payload.data;
}

function SecretInput({ field, error, disabled }: { field: Field; error?: string; disabled: boolean }) {
  const [visible, setVisible] = useState(false);
  const label = labels[field];
  return (
    <div className={styles.passwordField}>
      <Input id={"reset-" + field} name={field} label={label} type={visible ? "text" : "password"}
        required disabled={disabled} autoComplete={field === "temporary" ? "one-time-code" : "new-password"}
        autoCapitalize="none" spellCheck={false} error={error}
        hint={field === "password" ? "Dùng từ 8 đến 128 ký tự." : undefined} />
      <Button type="button" variant="ghost" className={styles.passwordToggle} disabled={disabled}
        aria-label={(visible ? "Ẩn " : "Hiện ") + label.toLowerCase()} aria-pressed={visible}
        onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
      </Button>
    </div>
  );
}

export function PasswordRecovery({ onBack }: { onBack: (email?: string) => void }) {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [approval, setApproval] = useState<Approval | null>(null);
  const [busy, setBusy] = useState<"send" | "reset" | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState("");
  const [resent, setResent] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const done = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (step === "done") done.current?.focus();
    else form.current?.querySelector("input")?.focus();
  }, [step]);

  function beginOtp() {
    const address = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || address.length > 254) {
      setErrors({ email: "Nhập email hợp lệ, ví dụ ten@phongkham.vn." });
      form.current?.querySelector("input")?.focus();
      return;
    }
    setEmail(address);
    setOtp("");
    setErrors({});
    setFailure("");
    setResent(false);
    setStep("otp");
  }

  async function verifyAndSend() {
    if (!/^\d{6}$/.test(otp)) {
      setErrors({ otp: "Nhập đủ 6 chữ số từ Authenticator." });
      form.current?.querySelector("input")?.focus();
      return;
    }
    setBusy("send");
    setFailure("");
    try {
      const data = await request("forgot", { email, otp }) as Partial<Approval> & { accepted?: boolean } | null;
      if (!data?.accepted || typeof data.recoveryRequestId !== "string" || !/^[\w-]{43}$/.test(data.recoveryRequestId)
        || (data.mode !== "email_otp" && data.mode !== "link")) {
        throw new Error("Chưa thể gửi email. Vui lòng thử lại.");
      }
      setApproval({ recoveryRequestId: data.recoveryRequestId, mode: data.mode });
      setOtp("");
      setErrors({});
      setResent(!!approval);
      const temporary = form.current?.querySelector<HTMLInputElement>("[name=temporary]");
      if (temporary) temporary.value = "";
      setStep("reset");
    } catch (error) {
      setFailure(error instanceof TypeError || !(error instanceof Error) || error.name === "AbortError"
        ? "Không thể kết nối. Vui lòng thử lại." : error.message);
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === "email") return beginOtp();
    if (step === "otp") return verifyAndSend();
    if (!approval) return;
    const values = new FormData(event.currentTarget);
    const temporaryPassword = String(values.get("temporary") ?? "").trim();
    const newPassword = String(values.get("password") ?? "");
    const confirmPassword = String(values.get("confirmation") ?? "");
    const errors: Errors = {};
    if (!temporaryPassword || temporaryPassword.length > 512) errors.temporary = "Nhập mật khẩu tạm thời trong email.";
    if (approval.mode === "email_otp" && !/^\d{6,10}$/.test(temporaryPassword)) errors.temporary = "Nhập dãy số trong email.";
    if (newPassword.length < 8 || newPassword.length > 128) errors.password = "Mật khẩu mới phải có từ 8 đến 128 ký tự.";
    if (!confirmPassword || confirmPassword !== newPassword) errors.confirmation = "Nhập lại đúng mật khẩu mới.";
    setFailure("");
    setResent(false);
    setErrors(errors);
    const first = Object.keys(errors)[0];
    if (first) {
      form.current?.querySelector<HTMLInputElement>("[name=" + first + "]")?.focus();
      return;
    }
    setBusy("reset");
    try {
      const { recoveryRequestId, mode } = approval;
      let body: object = { email, temporaryPassword, newPassword, confirmPassword, recoveryRequestId };
      if (mode === "link") {
        const data = await request("recovery/exchange", { tokenHash: temporaryPassword });
        const id = (data as { recoveryContextId?: unknown } | null)?.recoveryContextId;
        if (typeof id !== "string" || !/^[\w-]{43}$/.test(id)) throw new Error("Không thể xác minh. Hãy chọn Gửi lại email.");
        body = { recoveryContextId: id, newPassword, recoveryRequestId };
      }
      const result = await request("reset", body);
      if (result !== null) throw new Error("Chưa thể xác nhận kết quả. Vui lòng thử đăng nhập.");
      setApproval(null);
      setStep("done");
    } catch (error) {
      setFailure(error instanceof TypeError || !(error instanceof Error) || error.name === "AbortError"
        ? "Mất kết nối. Nếu chưa đăng nhập được bằng mật khẩu mới, hãy chọn Gửi lại email." : error.message);
    } finally {
      setBusy(null);
    }
  }

  if (step === "done") return <>
    <h1 className={styles.title} ref={done} tabIndex={-1}>Đã đặt lại mật khẩu</h1>
    <Alert variant="success">Bạn có thể đăng nhập bằng mật khẩu mới.</Alert>
    <Button type="button" onClick={() => onBack(email)}>Quay lại đăng nhập</Button>
  </>;

  const reset = step === "reset";
  const verifying = step === "otp";
  const title = reset ? "Đặt lại mật khẩu" : verifying ? "Xác thực 2 bước (TOTP)" : "Quên mật khẩu?";
  return <>
    <div className={styles.titleArea}>
      <span className={styles.recoveryStep}>Bước {reset ? 3 : verifying ? 2 : 1} / 3</span>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.subtitle}>{reset
        ? <>Kiểm tra email <strong>{email}</strong> và nhập mật khẩu tạm thời trong vòng 5 phút.</>
        : verifying
          ? <>Nhập mã từ Authenticator để gửi mật khẩu tạm thời đến <strong>{email}</strong>.</>
          : "Nhập email đã đăng ký với phòng khám."}</p>
    </div>
    <form ref={form} onSubmit={submit} noValidate aria-label={title}
      className={styles.form + " " + styles.recoveryForm}
      onInput={(event) => {
        const name = (event.target as HTMLInputElement).name;
        setErrors(previous => ({ ...previous, [name]: undefined }));
      }}>
      {step === "email" && <Input label="Email" name="email" type="email" autoComplete="email" value={email}
        required disabled={!!busy} onChange={event => setEmail(event.target.value)} error={errors.email} />}
      {verifying && <TotpInput value={otp} onChange={setOtp} disabled={!!busy} error={errors.otp} />}
      {approval && <div hidden={!reset}><div className={styles.form}>
        {resent && <p className={styles.subtitle} role="status">Đã yêu cầu gửi lại. Hãy dùng email mới nhất.</p>}
        <SecretInput field="temporary" disabled={!!busy} error={errors.temporary} />
        <SecretInput field="password" disabled={!!busy} error={errors.password} />
        <SecretInput field="confirmation" disabled={!!busy} error={errors.confirmation} />
      </div></div>}
      {failure && <Alert variant="danger">{failure}</Alert>}
      <Button type="submit" disabled={!!busy} loading={busy === (reset ? "reset" : "send")} fullWidth>
        {reset ? "Đặt lại mật khẩu" : verifying ? "Xác thực và gửi email" : "Tiếp tục"}
      </Button>
      {step !== "email" && <div className={styles.loginOptions}>
        <Button type="button" variant="ghost" className={styles.textButton} disabled={!!busy}
          onClick={() => { setFailure(""); setErrors({}); setResent(false); setOtp(""); setApproval(null); setStep("email"); }}>Đổi email</Button>
        {reset && <Button type="button" variant="ghost" className={styles.textButton} disabled={!!busy}
          onClick={beginOtp}>Gửi lại email</Button>}
        {verifying && approval && <Button type="button" variant="ghost" className={styles.textButton} disabled={!!busy}
          onClick={() => { setOtp(""); setFailure(""); setErrors({}); setStep("reset"); }}>Dùng email trước</Button>}
      </div>}
      <Button type="button" variant="outline" disabled={!!busy} onClick={() => onBack()}>Quay lại đăng nhập</Button>
    </form>
  </>;
}
