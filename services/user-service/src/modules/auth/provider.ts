import { createClient } from "@supabase/supabase-js";

export type AuthTokens = {
  authUserId: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  providerSessionId?: string;
};

type SignUpResult = { authUserId: string; tokens: AuthTokens | null };

export class AuthProviderError extends Error {
  constructor(
    message: string,
    readonly providerCode?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "AuthProviderError";
  }
}

export type AuthProvider = {
  signIn(email: string, password: string): Promise<AuthTokens>;
  signUp(fullName: string, email: string, password: string): Promise<SignUpResult>;
  refresh(refreshToken: string): Promise<AuthTokens>;
  signOut(accessToken: string, refreshToken?: string, scope?: "local" | "global"): Promise<void>;
  verify(accessToken: string): Promise<string | null>;
  requestPasswordRecovery?(email: string, redirectTo?: string): Promise<void>;
  verifyRecoveryCode?(email: string, code: string): Promise<Pick<AuthTokens, "authUserId" | "accessToken">>;
  exchangePasswordRecovery?(tokenHash: string): Promise<AuthTokens>;
  updatePassword?(accessToken: string, password: string): Promise<void>;
};

// Read the session claim only from tokens issued by, or verified with, Supabase.
export function providerSessionId(accessToken: string): string | undefined {
  try {
    const encoded = accessToken.split(".")[1];
    const value: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")).session_id;
    return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
      ? value : undefined;
  } catch {
    return undefined;
  }
}

function toTokens(data: {
  session: { access_token: string; refresh_token: string; expires_in: number; user: { id: string } } | null;
}): AuthTokens | null {
  if (!data.session) return null;
  return {
    authUserId: data.session.user.id,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresIn: data.session.expires_in,
    providerSessionId: providerSessionId(data.session.access_token),
  };
}

function providerError(defaultCode: string, error: unknown): AuthProviderError {
  const providerCode = typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
  const status = typeof error === "object" && error !== null && "status" in error && typeof error.status === "number"
    ? error.status
    : undefined;
  return new AuthProviderError(defaultCode, providerCode, status);
}

export function createSupabaseAuthProvider(url?: string, anonKey?: string, timeoutMs = 15_000): AuthProvider | null {
  if (!url || !anonKey) return null;
  const timedFetch: typeof fetch = (input, init) => fetch(input, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
  });
  const client = () => createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: timedFetch },
  });
  return {
    async signIn(email, password) {
      const { data, error } = await client().auth.signInWithPassword({ email, password });
      const tokens = toTokens(data);
      if (error) throw providerError("AUTH_LOGIN_FAILED", error);
      if (!tokens) throw new AuthProviderError("AUTH_LOGIN_FAILED");
      return tokens;
    },
    async signUp(fullName, email, password) {
      const { data, error } = await client().auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } },
      });
      if (error) throw providerError("AUTH_REGISTRATION_FAILED", error);
      if (!data.user) throw new AuthProviderError("AUTH_REGISTRATION_FAILED");
      return { authUserId: data.user.id, tokens: toTokens(data) };
    },
    async refresh(refreshToken) {
      const { data, error } = await client().auth.refreshSession({ refresh_token: refreshToken });
      const tokens = toTokens(data);
      if (error) throw providerError("AUTH_REFRESH_INVALID", error);
      if (!tokens) throw new AuthProviderError("AUTH_REFRESH_INVALID");
      return tokens;
    },
    async signOut(accessToken, _refreshToken, scope = "local") {
      const { error } = await client().auth.admin.signOut(accessToken, scope);
      if (error && error.status !== 404) throw providerError("AUTH_SIGN_OUT_FAILED", error);
    },
    async requestPasswordRecovery(email, redirectTo) {
      const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo });
      if (error && error.code !== "user_not_found") throw providerError("AUTH_RECOVERY_REQUEST_FAILED", error);
    },
    async verifyRecoveryCode(email, code) {
      const { data, error } = await client().auth.verifyOtp({ type: "recovery", email, token: code });
      if (error) throw providerError("AUTH_RECOVERY_INVALID", error);
      const session = data.session;
      if (!session?.access_token || !session.user?.id || session.user.email?.toLowerCase() !== email) {
        throw new AuthProviderError("AUTH_RECOVERY_INVALID", "invalid_recovery", 400);
      }
      // No refresh token or application session leaves this recovery flow.
      return { authUserId: session.user.id, accessToken: session.access_token };
    },
    async exchangePasswordRecovery(tokenHash) {
      const { data, error } = await client().auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
      const tokens = toTokens(data);
      if (error) throw providerError("AUTH_RECOVERY_INVALID", error);
      if (!tokens) throw new AuthProviderError("AUTH_RECOVERY_INVALID");
      return tokens;
    },
    async updatePassword(accessToken, password) {
      // GoTrue's user update needs the verified bearer token without a refresh.
      const response = await timedFetch(new URL("/auth/v1/user", url), {
        method: "PUT",
        headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { code?: string };
        throw new AuthProviderError("AUTH_PASSWORD_UPDATE_FAILED", body.code, response.status);
      }
    },
    async verify(accessToken) {
      const { data, error } = await client().auth.getUser(accessToken);
      return error || !data.user ? null : data.user.id;
    },
  };
}
