import { createClient } from "@supabase/supabase-js";

export type AuthTokens = {
  authUserId: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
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
  signOut(accessToken: string, refreshToken: string): Promise<void>;
  verify(accessToken: string): Promise<string | null>;
};

function toTokens(data: {
  session: { access_token: string; refresh_token: string; expires_in: number; user: { id: string } } | null;
}): AuthTokens | null {
  if (!data.session) return null;
  return {
    authUserId: data.session.user.id,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresIn: data.session.expires_in,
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
    async signOut(accessToken, refreshToken) {
      const auth = client().auth;
      const { error: sessionError } = await auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      if (sessionError) throw new Error("AUTH_SESSION_INVALID");
      const { error } = await auth.signOut({ scope: "global" });
      if (error) throw new Error("AUTH_SIGN_OUT_FAILED");
    },
    async verify(accessToken) {
      const { data, error } = await client().auth.getUser(accessToken);
      return error || !data.user ? null : data.user.id;
    },
  };
}
