"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, ConfirmModal } from "../../components/ui";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { useSession } from "../../lib/session/session-context";
import { TotpInput } from "./totp-input";

const path = "/api/v1/users/settings/sample-login";
type Setting = { available: boolean; requireTotp: boolean; expiresAt: string | null };

export function SampleLoginControl() {
  const session = useSession();
  const api = useSessionApiClient(session);
  const [state, setState] = useState<Setting>();
  const [target, setTarget] = useState<boolean | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);

  const refresh = useCallback(async () => {
    const current = ++version.current;
    setError("");
    try {
      const response = await api.get<Setting>(path);
      if (current === version.current) setState(response.data);
    } catch {
      if (current === version.current) setError("Không tải được trạng thái TOTP.");
    }
  }, [api]);

  useEffect(() => {
    if (target !== null) return;
    const reload = () => void refresh();
    reload();
    window.addEventListener("focus", reload);
    return () => {
      version.current++;
      window.removeEventListener("focus", reload);
    };
  }, [refresh, target]);

  useEffect(() => {
    if (target !== null || !state?.expiresAt || error) return;
    const delay = Math.max(1000, Date.parse(state.expiresAt) - Date.now() + 500);
    const timer = window.setTimeout(() => void refresh(), Math.min(delay, 60000));
    return () => window.clearTimeout(timer);
  }, [state, target, refresh, error]);

  function close() {
    setTarget(null);
    setCode("");
    setError("");
  }

  async function confirm() {
    if (target === null || busy) return;
    setBusy(true);
    setError("");
    try {
      let verificationProofId: string | undefined;
      if (!target) {
        const challenge = await api.post<{ challengeId: string }>("/api/v1/auth/mfa/challenges", {
          body: { purpose: "AUTHORIZE_SENSITIVE_OPERATION", context: { operation: "PAUSE_SAMPLE_LOGIN_TOTP" } },
        });
        const verified = await api.post<{ authorization?: { proofId: string } }>("/api/v1/auth/mfa/verify", {
          body: { challengeId: challenge.data.challengeId, code, sessionId: session.sessionId },
        });
        verificationProofId = verified.data.authorization?.proofId;
        if (!verificationProofId) throw new Error("Chưa xác minh được thao tác. Vui lòng dùng mã TOTP mới.");
      }
      const result = await api.patch<Setting>(path, { body: { requireTotp: target, verificationProofId } });
      setState(result.data);
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không cập nhật được yêu cầu TOTP. Hãy tải lại trạng thái.");
    } finally { setBusy(false); }
  }

  if (error && target === null) return <Button variant="secondary" onClick={() => void refresh()}>{error} Thử lại</Button>;
  if (!state) return <Button variant="secondary" loading>Đang kiểm tra TOTP…</Button>;
  if (!state.available) return null;
  const until = state.expiresAt && new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "medium",
  }).format(new Date(state.expiresAt));
  return <>
    {until && <span role="status">Tự bật TOTP lúc {until} (GMT+7)</span>}
    <Button variant="secondary" onClick={() => setTarget(!state.requireTotp)}>
      {state.requireTotp ? "Tạm tắt TOTP đăng nhập" : "Bật lại TOTP đăng nhập"}
    </Button>
    <ConfirmModal isOpen={target !== null} onCancel={close} onConfirm={confirm}
      title={target ? "Bật lại TOTP đăng nhập?" : "Tạm tắt TOTP đăng nhập trong 2 giờ?"}
      confirmLabel={target ? "Bật lại TOTP" : "Tạm tắt trong 2 giờ"}
      variant={target ? "primary" : "danger"} loading={busy}
      confirmDisabled={!target && code.length !== 6}>
      <p>{target ? "Từ lần đăng nhập tiếp theo, các tài khoản mẫu phải nhập mã TOTP. Các phiên đang mở vẫn được giữ."
        : "Trong 2 giờ, 8 tài khoản mẫu Supabase của nhân viên, bác sĩ và quản trị viên chỉ cần nhập email và mật khẩu trên máy này. Việc đổi quyền và khôi phục mật khẩu vẫn yêu cầu TOTP."}</p>
      {!target && <>
        <p>Nhập mã mới từ Authenticator của quản trị viên để xác nhận. Nếu vừa dùng mã, hãy chờ mã tiếp theo.</p>
        <TotpInput value={code} disabled={busy} onChange={setCode} />
      </>}
      {error && <Alert variant="danger">{error}</Alert>}
    </ConfirmModal>
  </>;
}
