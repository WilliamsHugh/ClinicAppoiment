import type express from "express";
import { logServiceEvent } from "@clinic/request-logging";
import type { UserRepository, UserProfile, SessionRecord } from "../../repository.js";
import { formatSessionMetadata } from "../../session-service.js";
import { AuthProviderError, type AuthTokens } from "./provider.js";
import { fail } from "../../http/responses.js";

export async function profileWithRetry(repository: Pick<UserRepository, "findUserByAuthId">, authUserId: string): Promise<UserProfile | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const profile = await repository.findUserByAuthId(authUserId);
    if (profile) return profile;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
  }
  return null;
}

export function sessionPayload(tokens: AuthTokens, profile: UserProfile, sessionRecord?: SessionRecord | null) {
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresIn: tokens.expiresIn,
    user: { id: profile.id, role: profile.role },
    ...(sessionRecord ? { session: formatSessionMetadata(sessionRecord) } : {}),
  };
}

export function authFailure(res: express.Response, cause: unknown) {
  const code = cause instanceof Error ? cause.message : "";
  const providerCode = cause instanceof AuthProviderError ? cause.providerCode : undefined;
  const status = cause instanceof AuthProviderError ? cause.status : undefined;
  logServiceEvent("user-service", "warn", "auth.provider_error", { code, providerCode, status });

  if (providerCode === "invalid_credentials") return fail(res, 401, "AUTH_INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
  if (providerCode === "email_not_confirmed") return fail(res, 403, "AUTH_EMAIL_NOT_CONFIRMED", "Email chưa được xác nhận");
  if (providerCode === "email_provider_disabled") {
    return fail(res, 503, "AUTH_EMAIL_PROVIDER_DISABLED", "Đăng ký và đăng nhập bằng email đang bị tắt");
  }
  if (providerCode === "email_address_invalid") return fail(res, 400, "AUTH_EMAIL_INVALID", "Địa chỉ email không hợp lệ");
  if (providerCode === "over_email_send_rate_limit" || status === 429) {
    return fail(res, 429, "AUTH_RATE_LIMITED", "Quá nhiều yêu cầu xác thực, vui lòng thử lại sau");
  }
  if (code === "AUTH_LOGIN_FAILED" && status === 400) return fail(res, 401, "AUTH_INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
  if (code === "AUTH_REFRESH_INVALID" || code === "AUTH_SESSION_INVALID") return fail(res, 401, code, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn");
  if (code === "AUTH_REGISTRATION_FAILED" && status !== undefined && status < 500) {
    return fail(res, 400, code, "Không thể đăng ký tài khoản");
  }
  return fail(res, 503, "AUTH_SERVICE_UNAVAILABLE", "Authentication service is unavailable");
}
