import { readFileSync } from "node:fs";
import { Router } from "express";
import { z } from "zod";
import { logServiceEvent } from "@clinic/request-logging";
import { fail, success } from "../../http/responses.js";
import { requireRoles } from "../../middleware/guards.js";
import type { MfaService } from "../../mfa-service.js";
import type { SessionRecord, UserProfile } from "../../repository.js";
import type { SessionService } from "../../session-service.js";
import { generateTotpCode, getTotpCounter } from "../../totp.js";
import type { ResolveActor } from "./resolve-actor.js";

const windowMs = 2 * 60 * 60 * 1000;
const purpose = "STAFF_ADMIN_LOGIN";
const sampleRoles = new Map([
  ["admin@hh-demo.test", "ADMIN"],
  ...[1, 2, 3].map(n => [`staff${n}@hh-demo.test`, "STAFF"] as const),
  ...[1, 2, 3, 4].map(n => [`doctor${n}@hh-demo.test`, "DOCTOR"] as const),
]);
const fixtures = z.array(z.object({ email: z.string(), role: z.string(), totpSecret: z.string().optional() }));

// The two desktop stacks use separate rosters. Only the disposable stack
// can opt in at startup. A hosted project always starts with the prompt on.
export function loadSampleLogin(mfa: MfaService, sessions: SessionService) {
  const file = "/run/clinic/supabase-sample-logins.json";
  const hosted = process.env.HH_SAMPLE_LOGIN === "1" && process.env.DATABASE_SSL === "true" &&
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(process.env.SUPABASE_URL ?? "");
  const demo = process.env.HH_SAMPLE_LOGIN === "hh-show-auto" && process.env.DATABASE_SSL === "false" &&
    process.env.SUPABASE_URL === "http://demo-supabase:9999" &&
    /^postgresql:\/\/hh_user:[0-9a-f]{64}@demo-postgres:5432\/user_service_test$/.test(process.env.DATABASE_URL ?? "");
  if (!hosted && !demo) return;
  try {
    const rows = fixtures.parse(JSON.parse(readFileSync(file, "utf8")));
    const keys = new Map<string, string>();
    for (const [email, role] of sampleRoles) {
      const matches = rows.filter(row => row.email === email);
      const row = matches[0];
      if (matches.length !== 1 || row?.role !== role || !row.totpSecret || !/^[A-Z2-7]{32}$/.test(row.totpSecret)) return;
      keys.set(email, row.totpSecret);
    }
    if (new Set(keys.values()).size !== sampleRoles.size) return;
    return new SampleLogin(keys, mfa, sessions, demo);
  } catch {
    logServiceEvent("user-service", "warn", "sample_login.unavailable", {});
  }
}

export class SampleLogin {
  private until: number;
  constructor(
    private readonly keys: ReadonlyMap<string, string>,
    private readonly mfa: Pick<MfaService, "listFactors" | "createChallenge" | "verifyChallenge">,
    private readonly sessions: Pick<SessionService, "activateMfaLogin">,
    autoVerifyDemoLogin = false,
  ) {
    this.until = autoVerifyDemoLogin ? Infinity : 0;
  }

  status() {
    const paused = this.until > Date.now();
    const expiresAt = paused && Number.isFinite(this.until) ? new Date(this.until).toISOString() : null;
    return { available: true, requireTotp: !paused, expiresAt };
  }

  setRequired(required: boolean) {
    if (required) this.until = 0;
    else if (this.status().requireTotp) this.until = Date.now() + windowMs;
    return this.status();
  }

  // Run only after a successful password login. The ordinary challenge still
  // enforces ownership, single use, and the session binding for clinical access.
  async complete(profile: UserProfile, session: SessionRecord) {
    const deadline = this.until;
    const key = this.keys.get(profile.email);
    if (Date.now() >= deadline || !key || sampleRoles.get(profile.email) !== profile.role ||
        profile.status !== "ACTIVE" || session.userId !== profile.id || session.role !== profile.role ||
        session.status !== "PENDING_MFA") return session;
    const factor = (await this.mfa.listFactors(profile.id)).find(f => f.type === "totp" && f.status === "verified");
    if (!factor) return session;
    const binding = { sessionId: session.id, userId: profile.id };
    const challenge = await this.mfa.createChallenge({ ...binding, purpose, factorId: factor.factorId });
    const result = await this.mfa.verifyChallenge({
      ...binding, challengeId: challenge.challengeId, allowedPurposes: [purpose],
      code: generateTotpCode(key, getTotpCounter()),
    });
    if (!result.success || result.purpose !== purpose || deadline !== this.until || Date.now() >= deadline) return session;
    return await this.sessions.activateMfaLogin(session.id) ?? session;
  }
}

const update = z.union([
  z.object({ requireTotp: z.literal(true) }).strict(),
  z.object({ requireTotp: z.literal(false), verificationProofId: z.string().uuid() }).strict(),
]);

export function sampleLoginRouter(resolveActor: ResolveActor, sessions: Pick<SessionService, "getSession">,
  mfa: Pick<MfaService, "verifyProof" | "consumeProof">, policy?: SampleLogin) {
  const router = Router();
  const path = "/api/v1/users/settings/sample-login";
  router.route(path).all(requireRoles("ADMIN"), async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    const actor = await resolveActor(req);
    const sessionId = req.header("x-session-id");
    const session = actor && sessionId ? await sessions.getSession(sessionId) : null;
    if (!actor || actor.profile.role !== "ADMIN" || actor.profile.id !== req.header("x-user-id") ||
        session?.userId !== actor.profile.id || session.role !== "ADMIN" ||
        session.status !== "ACTIVE" || session.mfaState !== "VERIFIED") {
      return fail(res, 403, "ACCESS_DENIED", "An active administrator session is required");
    }
    next();
  }).get((_req, res) => {
    res.json(success(policy?.status() ?? { available: false, requireTotp: true, expiresAt: null }));
  }).patch(async (req, res) => {
    if (!policy) return fail(res, 403, "SAMPLE_LOGIN_UNAVAILABLE", "Sample login is unavailable");
    const body = update.safeParse(req.body);
    if (!body.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid sample login setting");
    const actorUserId = req.header("x-user-id")!;
    if (!body.data.requireTotp) {
      const proofId = body.data.verificationProofId;
      const proof = await mfa.verifyProof({
        proofId, actorUserId, sessionId: req.header("x-session-id")!, purpose: "AUTHORIZE_SENSITIVE_OPERATION",
        context: { operation: "PAUSE_SAMPLE_LOGIN_TOTP" },
      });
      if (!proof.valid || !await mfa.consumeProof(proofId, "sample-login")) {
        return fail(res, 403, "STEP_UP_MFA_REQUIRED", "A new TOTP verification is required");
      }
    }
    const state = policy.setRequired(body.data.requireTotp);
    logServiceEvent("user-service", "info", "sample_login.changed", { actorUserId, requireTotp: state.requireTotp, expiresAt: state.expiresAt ?? undefined });
    res.json(success(state));
  });
  return router;
}
