import { randomUUID } from "node:crypto";
import { createServer, type RequestListener, type Server } from "node:http";
import { once } from "node:events";
import { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import { createGatewayApp } from "../../../gateway/api-gateway/src/app.js";
import { loadGatewayConfig } from "../../../gateway/api-gateway/src/config.js";
import { createApp } from "../../../services/user-service/src/app.js";
import { createSupabaseAuthProvider } from "../../../services/user-service/src/modules/auth/provider.js";
import { SessionService } from "../../../services/user-service/src/session-service.js";
import { MfaService } from "../../../services/user-service/src/mfa-service.js";
import { UserRepository } from "../../../services/user-service/src/repository.js";
import { generateTotpCode, generateTotpSecret, getTotpCounter } from "../../../services/user-service/src/totp.js";

const databaseUrl = process.env.USER_TEST_DATABASE_URL;
const enabled = databaseUrl && process.env.USER_TEST_DATABASE_DISPOSABLE === "1";

describe.skipIf(!enabled)("Gateway → User Service → disposable PostgreSQL with local Auth HTTP fixture", () => {
  it.each(["PATIENT", "STAFF"] as const)("resets %s credentials and revokes the old session", async role => {
    const servers: Server[] = [];
    async function listen(handler: RequestListener) {
      const server = createServer(handler).listen(0, "127.0.0.1");
      servers.push(server);
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw Error("Missing test port");
      return "http://127.0.0.1:" + address.port;
    }

    const pool = new Pool({ connectionString: databaseUrl });
    const repository = new UserRepository(pool);
    const id = randomUUID();
    const authId = randomUUID();
    const email = id + "@example.invalid";
    const secret = generateTotpSecret();
    const temporaryPassword = "001283";
    const newPassword = "new-synthetic-password";
    const writes: unknown[] = [];
    let outstanding = false;
    try {
      await pool.query(
        "INSERT INTO user_service.users (id, supabase_auth_user_id, email, full_name, role) VALUES ($1,$2,$3,'Test',$4)",
        [id, authId, email, role],
      );
      if (role === "STAFF") await repository.createMfaFactor(id, secret, "totp", "verified");
      const session = await repository.createSession({ userId: id, role, status: "ACTIVE", providerSessionId: randomUUID() });
      const auth = await listen(async (req, res) => {
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const data = JSON.parse(raw || "{}");
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/auth/v1/recover" && req.method === "POST" && data.email === email) {
          outstanding = true;
          res.end("{}");
        } else if (req.url === "/auth/v1/verify" && req.method === "POST" && outstanding &&
            data.email === email && data.token === temporaryPassword && data.type === "recovery") {
          outstanding = false;
          res.end(JSON.stringify({ access_token: "fixture-token", refresh_token: "fixture-refresh",
            expires_in: 3600, user: { id: authId, email } }));
        } else if (req.url === "/auth/v1/user" && req.method === "PUT" && req.headers.authorization === "Bearer fixture-token") {
          writes.push(data);
          res.end("{}");
        } else {
          res.writeHead(403).end(JSON.stringify({ error_code: "otp_expired", msg: "Expired" }));
        }
      });
      const users = await listen(createApp({
        repository, sessionService: new SessionService(repository), mfaService: new MfaService(repository),
        authProvider: createSupabaseAuthProvider(auth, "test-key", 2000), internalCredentials: {},
        patientScope: { patientIdForDoctorAppointment: async () => null },
        checkDatabase: () => pool.query("SELECT 1"), passwordRecovery: { mode: "email_otp" },
      }));
      const gateway = await listen(createGatewayApp({
        config: loadGatewayConfig({ NODE_ENV: "test", USER_SERVICE_URL: users }),
        authVerifier: null, logger: { info: vi.fn(), error: vi.fn() },
      }));
      const post = (path: string, body: object) => fetch(gateway + "/api/v1/auth/password/" + path, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Role": "PATIENT" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(4000),
      });
      const forgot = await post("forgot", { email });
      expect(await forgot.json()).toEqual({ success: true, data: { accepted: true, mode: "email_otp" } });
      expect((await repository.findSessionById(session.id))?.status).toBe("ACTIVE");
      const input = { email, temporaryPassword, newPassword, confirmPassword: newPassword };
      let recoveryRequestId: string | undefined;
      if (role === "STAFF") {
        expect(outstanding).toBe(false);
        const approved = await post("forgot", { email, otp: generateTotpCode(secret, getTotpCounter()) });
        expect(approved.status).toBe(200);
        recoveryRequestId = (await approved.json()).data.recoveryRequestId;
        expect(recoveryRequestId).toHaveLength(43);
      }
      expect(outstanding).toBe(true);
      const payload = { ...input, recoveryRequestId };
      const result = await post("reset", payload);
      expect(result.status).toBe(200);
      expect(result.headers.has("x-clinic-invalidate-user")).toBe(false);
      expect(await result.json()).toEqual({ success: true, data: null });
      expect((await repository.findSessionById(session.id))?.status).toBe("REVOKED");
      expect((await post("reset", payload)).status).toBe(400);
      expect(writes).toEqual([{ password: newPassword }]);
    } finally {
      for (const server of servers.reverse()) server.close();
      await pool.query("DELETE FROM user_service.users WHERE id = $1", [id]);
      await pool.end();
    }
  });
});
