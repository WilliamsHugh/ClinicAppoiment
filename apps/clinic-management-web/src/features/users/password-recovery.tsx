import React, { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Alert, Button, Input } from "../../components/ui";
import { authBaseUrl, authRequest } from "../../lib/session/auth-request";
import styles from "./auth-form.module.css";

type Step = "email" | "reset" | "done";
const labels = {
  temporary: "Mật khẩu tạm thời",
  password: "Mật khẩu mới",
  confirmation: "Xác nhận mật khẩu mới",
};
type Field = keyof typeof labels;
type Errors = Partial<Record<Field | "email", string>>;

async function request(path: "forgot" | "recovery/exchange" | "reset", body: object) {
  const { response, payload } = await authRequest(authBaseUrl(), "password/" + path, body);
  if (!response.ok || payload?.success !== true) {
    const code = (payload?.error as { code?: string } | undefined)?.code;
    if (response.status === 429) throw new Error("Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau.");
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

  async function send() {
    if (busy) return;
    const address = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || address.length > 254) {
      setErrors({ email: "Nhập email hợp lệ, ví dụ ten@phongkham.vn." });
      form.current?.querySelector("input")?.focus();
      return;
    }
    setBusy("send");
    setFailure("");
    setResent(false);
    try {
      const data = await request("forgot", { email: address });
      if (!data || typeof data !== "object" || !("accepted" in data) || data.accepted !== true) {
        throw new Error("Chưa thể gửi email. Vui lòng thử lại.");
      }
      setEmail(address);
      setErrors({});
      setResent(step === "reset");
      if (step === "reset" && form.current) {
        const input = form.current.querySelector<HTMLInputElement>("[name=temporary]")!;
        input.value = "";
      }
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
    if (step === "email") return send();
    const values = new FormData(event.currentTarget);
    const tokenHash = String(values.get("temporary") ?? "").trim();
    const newPassword = String(values.get("password") ?? "");
    const errors: Errors = {};
    if (!tokenHash || tokenHash.length > 512) errors.temporary = "Nhập mật khẩu tạm thời trong email.";
    if (newPassword.length < 8 || newPassword.length > 128) errors.password = "Mật khẩu mới phải có từ 8 đến 128 ký tự.";
    if (!values.get("confirmation") || values.get("confirmation") !== newPassword) errors.confirmation = "Nhập lại đúng mật khẩu mới.";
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
      const data = await request("recovery/exchange", { tokenHash });
      const id = (data as { recoveryContextId?: unknown } | null)?.recoveryContextId;
      if (typeof id !== "string" || !/^[\w-]{43}$/.test(id)) throw new Error("Không thể xác minh. Hãy chọn Gửi lại email.");
      const result = await request("reset", { recoveryContextId: id, newPassword });
      if (result !== null) throw new Error("Chưa thể xác nhận kết quả. Vui lòng thử đăng nhập.");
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
  const title = reset ? "Đặt lại mật khẩu" : "Quên mật khẩu?";
  return <>
    <div className={styles.titleArea}>
      <span className={styles.recoveryStep}>Bước {reset ? 2 : 1} / 2</span>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.subtitle}>{reset
        ? <>Nếu <strong>{email}</strong> đã đăng ký, bạn sẽ nhận được mật khẩu tạm thời. Hãy kiểm tra cả thư rác.</>
        : "Nhập email đã đăng ký để nhận mật khẩu tạm thời."}</p>
    </div>
    <form key={step} ref={form} onSubmit={submit} noValidate aria-label={title}
      className={styles.form + " " + styles.recoveryForm}
      onInput={(event) => {
        const name = (event.target as HTMLInputElement).name;
        setErrors(previous => ({ ...previous, [name]: undefined }));
      }}>
      {reset ? <>
        {resent && <p className={styles.subtitle} role="status">Đã yêu cầu gửi lại. Hãy dùng email mới nhất.</p>}
        <SecretInput field="temporary" disabled={!!busy} error={errors.temporary} />
        <SecretInput field="password" disabled={!!busy} error={errors.password} />
        <SecretInput field="confirmation" disabled={!!busy} error={errors.confirmation} />
      </> : <Input label="Email" name="email" type="email" autoComplete="email" value={email}
        required disabled={!!busy} onChange={event => setEmail(event.target.value)} error={errors.email} />}
      {failure && <Alert variant="danger">{failure}</Alert>}
      <Button type="submit" disabled={!!busy} loading={busy === (reset ? "reset" : "send")} fullWidth>
        {reset ? "Đặt lại mật khẩu" : "Gửi mật khẩu tạm thời"}
      </Button>
      {reset && <div className={styles.loginOptions}>
        <Button type="button" variant="ghost" className={styles.textButton} disabled={!!busy}
          onClick={() => { setFailure(""); setErrors({}); setResent(false); setStep("email"); }}>Đổi email</Button>
        <Button type="button" variant="ghost" className={styles.textButton} disabled={!!busy}
          loading={busy === "send"} onClick={send}>Gửi lại email</Button>
      </div>}
      <Button type="button" variant="outline" disabled={!!busy} onClick={() => onBack()}>Quay lại đăng nhập</Button>
    </form>
  </>;
}
