import { createProxyMiddleware, responseInterceptor } from "http-proxy-middleware";
import type { GatewayRequest } from "../../types.js";

export function proxyTo(
  target: string,
  upstreamPrefix: string,
  timeoutMs: number,
  corsOrigins: string[],
  onSuccess?: (request: GatewayRequest) => void,
  invalidateUser?: (userId: string) => void,
  invalidateSession?: (sessionId: string) => void,
) {
  return createProxyMiddleware({
    target,
    changeOrigin: true,
    proxyTimeout: timeoutMs,
    selfHandleResponse: true,
    pathRewrite: (path) => `${upstreamPrefix}${path}`,
    on: {
      proxyReq: (proxyReq, rawRequest) => {
        const req = rawRequest as GatewayRequest;
        proxyReq.removeHeader("x-user-id");
        proxyReq.removeHeader("x-role");
        proxyReq.removeHeader("x-session-id");
        proxyReq.removeHeader("x-supabase-auth-user-id");
        proxyReq.removeHeader("x-internal-token");
        if (req.user) {
          proxyReq.setHeader("X-User-Id", req.user.id);
          proxyReq.setHeader("X-Role", req.user.role);
          if (req.user.sessionId) proxyReq.setHeader("X-Session-Id", req.user.sessionId);
        }
        if (req.requestId) proxyReq.setHeader("X-Request-Id", req.requestId);
      },
      proxyRes: responseInterceptor(async (responseBuffer, proxyResponse, rawRequest, rawResponse) => {
        const req = rawRequest as GatewayRequest;
        rawResponse.removeHeader("Access-Control-Allow-Origin");
        rawResponse.removeHeader("Access-Control-Allow-Credentials");
        rawResponse.removeHeader("Access-Control-Expose-Headers");
        rawResponse.removeHeader("X-Powered-By");
        rawResponse.removeHeader("Server");
        const invalidatedUser = proxyResponse.headers["x-clinic-invalidate-user"];
        rawResponse.removeHeader("X-Clinic-Invalidate-User");
        if (typeof invalidatedUser === "string" && /^[0-9a-f-]{36}$/i.test(invalidatedUser)) {
          invalidateUser?.(invalidatedUser);
        }
        const invalidatedSession = proxyResponse.headers["x-clinic-invalidate-session"];
        rawResponse.removeHeader("X-Clinic-Invalidate-Session");
        if (typeof invalidatedSession === "string" && /^[0-9a-f-]{36}$/i.test(invalidatedSession)) {
          invalidateSession?.(invalidatedSession);
        }
        const origin = rawRequest.headers.origin;
        if (origin && corsOrigins.includes(origin)) {
          rawResponse.setHeader("Access-Control-Allow-Origin", origin);
          rawResponse.setHeader("Access-Control-Allow-Credentials", "true");
          rawResponse.setHeader("Vary", "Origin");
        }
        rawResponse.setHeader("Access-Control-Expose-Headers", "X-Request-Id");
        rawResponse.setHeader("X-Request-Id", req.requestId ?? "unknown");
        if ((proxyResponse.statusCode ?? 200) < 400) {
          onSuccess?.(req);
          return responseBuffer;
        }

        try {
          const body = JSON.parse(responseBuffer.toString("utf8")) as {
            success?: unknown;
            error?: { code?: unknown; message?: unknown; details?: unknown };
          };
          if (
            body.success === false &&
            typeof body.error?.code === "string" &&
            typeof body.error.message === "string" &&
            Array.isArray(body.error.details)
          ) {
            return Buffer.from(JSON.stringify({ ...body, requestId: req.requestId }));
          }
        } catch {
          // The upstream error is normalized below.
        }

        if (proxyResponse.statusCode === 404) {
          rawResponse.statusCode = 404;
          rawResponse.setHeader("Content-Type", "application/json; charset=utf-8");
          return Buffer.from(JSON.stringify({
            success: false,
            error: { code: "ROUTE_NOT_FOUND", message: "Route not found", details: [] },
            requestId: req.requestId
          }));
        }

        rawResponse.statusCode = 502;
        rawResponse.setHeader("Content-Type", "application/json; charset=utf-8");
        return Buffer.from(JSON.stringify({
          success: false,
          error: { code: "UPSTREAM_INVALID_RESPONSE", message: "Internal service returned an invalid response", details: [] },
          requestId: req.requestId
        }));
      }),
      error: (error, rawRequest, rawResponse) => {
        const req = rawRequest as GatewayRequest;
        if (("headersSent" in rawResponse && rawResponse.headersSent) || ("writableEnded" in rawResponse && rawResponse.writableEnded)) return;
        const isTimeout = "code" in error && (
          error.code === "ETIMEDOUT" || error.code === "ESOCKETTIMEDOUT" || error.code === "ECONNRESET"
        );
        if ("writeHead" in rawResponse) {
          rawResponse.writeHead(isTimeout ? 504 : 502, { "Content-Type": "application/json", "X-Request-Id": req.requestId ?? "unknown" });
        }
        if ("end" in rawResponse) {
          rawResponse.end(JSON.stringify({
            success: false,
            error: {
              code: isTimeout ? "UPSTREAM_SERVICE_TIMEOUT" : "UPSTREAM_SERVICE_UNAVAILABLE",
              message: isTimeout ? "Internal service timed out" : "Internal service is unavailable",
              details: []
            },
            requestId: req.requestId
          }));
        }
      }
    }
  });
}
