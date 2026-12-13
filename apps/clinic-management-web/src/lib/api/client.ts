import type { Session } from "../session/session";
import type { SessionReads } from "../data/session-reads";
import { freshness } from "../data/freshness";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export interface ApiResult<T> {
  data: T;
  pagination?: PaginationMeta;
  requestId?: string;
  noStore?: true;
}

export interface PaginatedData<T> extends PaginationMeta {
  items: T[];
}

export interface ApiErrorShape {
  code?: string;
  message?: string;
  details?: unknown[];
}

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details: unknown[] = [],
    public readonly requestId?: string
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  headers?: HeadersInit;
  idempotencyKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  forceRefresh?: boolean;
}

export interface ApiClientOptions {
  baseUrl: string;
  session: Pick<Session, "getAccessToken"> & Partial<Pick<Session, "handleUnauthorized">>;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  reads?: SessionReads;
  isCurrentSession?: () => boolean;
}

interface SuccessEnvelope<T> {
  success: true;
  data: T;
  requestId?: string;
}

interface ErrorEnvelope {
  success: false;
  error?: ApiErrorShape;
  requestId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function paginationFrom(data: unknown): PaginationMeta | undefined {
  if (!data || typeof data !== "object") return undefined;
  const candidate = data as Record<string, unknown>;
  return typeof candidate.page === "number" && typeof candidate.limit === "number" && typeof candidate.total === "number"
    ? { page: candidate.page, limit: candidate.limit, total: candidate.total }
    : undefined;
}

function appendQuery(path: string, query?: Record<string, QueryValue>): string {
  if (!query) return path;
  const [pathname, existing = ""] = path.split("?", 2);
  const params = new URLSearchParams(existing);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `${pathname}?${serialized}` : pathname;
}

function readKey(path: string, query?: Record<string, QueryValue>): string {
  const [pathname, search] = appendQuery(path, query).split("?", 2);
  const params = new URLSearchParams(search);
  params.sort();
  return params.size ? `${pathname}?${params}` : pathname;
}

function cacheAge(key: string): number {
  const [path, query] = key.split("?", 2);
  if (path === "/api/v1/doctors" || path === "/api/v1/specialties") return freshness.catalog;
  if (path === "/api/v1/system/health") return freshness.health;
  if (path === "/api/v1/appointments" && new URLSearchParams(query).get("view") === "summary") {
    return freshness.appointments;
  }
  return 0;
}

function affectedReads(path: string): string[] {
  const resource = path.split(/[/?]/)[3];
  switch (resource) {
    case "appointments":
      return ["/api/v1/appointments", "/api/v1/appointments/summary"];
    case "medical-records":
      if (/^\/api\/v1\/medical-records\/(access-grants|finalization-contexts)(?:\?|$)/.test(path)) return [];
      return ["/api/v1/medical-records", "/api/v1/appointments", "/api/v1/appointments/summary"];
    case "notifications":
      return ["/api/v1/notifications", "/api/v1/notifications/unread-count"];
    case "users":
      return ["/api/v1/users", "/api/v1/users/me"];
    case "doctors":
      if (!/^\/api\/v1\/doctors(?:\/[^/?]+)?$/.test(path)) return [];
      return ["/api/v1/doctors"];
    case "specialties":
      return ["/api/v1/doctors", "/api/v1/specialties"];
    default:
      return [];
  }
}

export class ApiClient {
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;

  constructor(private readonly options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  get<T>(path: string, options?: RequestOptions) {
    if (this.options.isCurrentSession?.() === false) {
      return Promise.reject(new ApiClientError("Yêu cầu thuộc phiên đã kết thúc.", 0, "REQUEST_ABORTED"));
    }
    const reads = this.options.reads;
    if (reads && !options?.signal && !options?.headers && !options?.timeoutMs) {
      const key = readKey(path, options?.query);
      return reads.read(key, cacheAge(key), options?.forceRefresh === true, () =>
        this.request<T>("GET", path, options));
    }
    return this.request<T>("GET", path, options);
  }

  cached<T>(path: string, query?: RequestOptions["query"]) {
    if (this.options.isCurrentSession?.() === false) return undefined;
    return this.options.reads?.peek<T>(readKey(path, query));
  }

  post<T>(path: string, options?: RequestOptions) {
    return this.request<T>("POST", path, options);
  }

  patch<T>(path: string, options?: RequestOptions) {
    return this.request<T>("PATCH", path, options);
  }

  delete<T>(path: string, options?: RequestOptions) {
    return this.request<T>("DELETE", path, options);
  }

  private async request<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
    let token: string | null;
    try {
      token = await this.options.session.getAccessToken();
    } catch (error) {
      if (error instanceof ApiClientError) throw error;
      throw new ApiClientError("Không thể đọc phiên đăng nhập.", 0, "SESSION_UNAVAILABLE");
    }
    if (!token) {
      throw new ApiClientError("Phiên đăng nhập không khả dụng.", 0, "SESSION_REQUIRED");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"), options.timeoutMs ?? this.timeoutMs);
    const abortFromCaller = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener("abort", abortFromCaller, { once: true });
    if (options.signal?.aborted) abortFromCaller();

    const headers = new Headers(options.headers);
    headers.delete("X-Role");
    headers.delete("X-User-Id");
    headers.set("Accept", "application/json");
    headers.set("Authorization", `Bearer ${token}`);
    if (!headers.has("X-Request-Id")) headers.set("X-Request-Id", crypto.randomUUID());
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (options.idempotencyKey) headers.set("Idempotency-Key", options.idempotencyKey);

    try {
      const response = await this.fetcher(`${this.baseUrl}${appendQuery(path, options.query)}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
        cache: "no-store"
      });
      const requestId = response.headers.get("X-Request-Id") ?? undefined;
      const text = await response.text();
      if (this.options.isCurrentSession?.() === false) {
        throw new ApiClientError("Yêu cầu thuộc phiên đã kết thúc.", 0, "REQUEST_ABORTED");
      }
      let parsed: unknown;

      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        throw new ApiClientError("Gateway trả về dữ liệu không hợp lệ.", response.status, "INVALID_RESPONSE", [], requestId);
      }
      if (!isRecord(parsed) || typeof parsed.success !== "boolean") {
        throw new ApiClientError("Gateway trả về dữ liệu không hợp lệ.", response.status, "INVALID_RESPONSE", [], requestId);
      }
      const envelope = parsed as unknown as SuccessEnvelope<T> | ErrorEnvelope;

      if (!response.ok || envelope.success !== true) {
        const failure = envelope as ErrorEnvelope;
        if (method === "GET" && (response.status === 401 || response.status === 403)) {
          this.options.reads?.invalidate([path.split("?", 1)[0]]);
        }
        if (response.status === 401) await this.options.session.handleUnauthorized?.();
        if (
          response.status === 403 &&
          (failure.error?.code === "AUTH_SESSION_LOCKED" || failure.error?.message === "Session is locked")
        ) {
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("clinic:session-locked"));
          }
          throw new ApiClientError(
            "Phiên làm việc đã tạm khóa do không hoạt động. Vui lòng nhập mã TOTP 6 số để mở khóa.",
            response.status,
            "AUTH_SESSION_LOCKED",
            Array.isArray(failure.error?.details) ? failure.error.details : [],
            failure.requestId ?? requestId
          );
        }
        throw new ApiClientError(
          failure.error?.message ?? `Yêu cầu thất bại (${response.status}).`,
          response.status,
          failure.error?.code ?? "REQUEST_FAILED",
          Array.isArray(failure.error?.details) ? failure.error.details : [],
          failure.requestId ?? requestId
        );
      }

      if (method !== "GET") this.options.reads?.invalidate(affectedReads(path));
      return {
        data: envelope.data,
        pagination: paginationFrom(envelope.data),
        requestId: envelope.requestId ?? requestId,
        ...(response.headers.get("Cache-Control")?.split(",").some((directive) => directive.trim().toLowerCase() === "no-store")
          ? { noStore: true as const } : {}),
      };
    } catch (error) {
      if (error instanceof ApiClientError) throw error;
      if (controller.signal.aborted) {
        const timedOut = options.signal?.aborted !== true;
        throw new ApiClientError(
          timedOut ? "Yêu cầu đã quá thời gian chờ." : "Yêu cầu đã bị hủy.",
          0,
          timedOut ? "REQUEST_TIMEOUT" : "REQUEST_ABORTED"
        );
      }
      throw new ApiClientError("Không thể kết nối tới Gateway.", 0, "NETWORK_ERROR");
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abortFromCaller);
    }
  }
}

export function createBrowserApiClient(
  session: Pick<Session, "getAccessToken"> & Partial<Pick<Session, "handleUnauthorized">>,
  reads?: SessionReads,
  isCurrentSession?: () => boolean,
): ApiClient {
  return new ApiClient({
    baseUrl: process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080",
    session,
    reads,
    isCurrentSession
  });
}

/** Formats any caught API error into a friendly Vietnamese message */
export function toUserFriendlyError(caught: unknown, fallback = "Đã xảy ra lỗi khi kết nối hệ thống."): string {
  if (caught instanceof ApiClientError) {
    const messages: Record<string, string> = {
      SESSION_UNAVAILABLE: "Chưa thể xác minh phiên đăng nhập. Vui lòng kiểm tra kết nối và thử lại.",
      AUTH_SERVICE_UNAVAILABLE: "Dịch vụ xác thực tạm thời không khả dụng. Vui lòng thử lại, thông tin đang nhập được giữ nguyên.",
      AUTH_SESSION_LOCKED: "Phiên đang khóa. Vui lòng xác minh để tiếp tục.",
      AUTH_SESSION_EXPIRED: "Ca làm việc đã hết phiên. Vui lòng đăng nhập lại.",
      CLINICAL_VERIFICATION_REQUIRED: "Cần xác minh quyền truy cập ca khám trước khi xem hồ sơ.",
      MFA_ENROLLMENT_REQUIRED: "Tài khoản cần thiết lập xác minh hai bước trước khi tiếp tục.",
      MFA_CODE_INVALID: "Mã xác minh không hợp lệ. Vui lòng kiểm tra và nhập lại.",
      MFA_CHALLENGE_EXPIRED: "Yêu cầu xác minh đã hết hạn. Vui lòng bắt đầu xác minh lại.",
      MFA_RATE_LIMITED: "Đã đạt giới hạn xác minh. Vui lòng thử lại sau thời gian được thông báo.",
      RECORD_VERSION_CONFLICT: "Bệnh án đã có phiên bản mới. Vui lòng đối chiếu trước khi lưu lại.",
      FINALIZATION_CONTEXT_CHANGED: "Nội dung cần chốt đã thay đổi. Vui lòng xem lại và xác minh lại.",
    };
    if (messages[caught.code]) return messages[caught.code];
    if (caught.code === "APPOINTMENT_SLOT_UNAVAILABLE") {
      return "Khung giờ này vừa có người đặt. Vui lòng chọn khung giờ khác.";
    }
    if (caught.status === 401) {
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    }
    if (caught.status === 403) {
      return "Bạn không có quyền thực hiện thao tác này.";
    }
    if (caught.status === 404) {
      return "Không tìm thấy dữ liệu yêu cầu.";
    }
    if (caught.status === 409) {
      return caught.message || "Xung đột dữ liệu. Vui lòng thử lại.";
    }
    if (caught.status >= 500) {
      return "Dịch vụ máy chủ tạm thời không khả dụng. Vui lòng thử lại sau.";
    }
    return caught.message || fallback;
  }
  if (caught instanceof Error) {
    return caught.message || fallback;
  }
  return fallback;
}

