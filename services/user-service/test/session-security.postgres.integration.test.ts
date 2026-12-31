import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserRepository } from "../src/repository.js";
import { MfaService } from "../src/mfa-service.js";
import { generateTotpCode, generateTotpSecret, getTotpCounter } from "../src/totp.js";

const databaseUrl = process.env.USER_TEST_DATABASE_URL;
const integration = databaseUrl && process.env.USER_TEST_DATABASE_DISPOSABLE === "1" ? describe : describe.skip;

integration("User security transactions on PostgreSQL", () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const repository = new UserRepository(pool);
  const adminId = randomUUID();
  const targetId = randomUUID();
  const providerId = randomUUID();
  const expiresAt = () => new Date(Date.now() + 60_000);

  beforeAll(async () => {
    await pool.query(
      `INSERT INTO user_service.users (id, supabase_auth_user_id, email, full_name, role)
       VALUES ($1, $2, 'admin@example.invalid', 'Test Administrator', 'ADMIN'),
              ($3, $4, 'staff@example.invalid', 'Test Staff', 'STAFF')`,
      [adminId, randomUUID(), targetId, randomUUID()],
    );
  });

  afterAll(async () => {
    await pool.query("DELETE FROM user_service.users WHERE id = ANY($1::uuid[])", [[adminId, targetId]]);
    await pool.end();
  });

  it("keeps tokens bound to their provider session and rejects a stale status update after revocation", async () => {
    const session = await repository.createSession({ userId: targetId, role: "STAFF", status: "PENDING_MFA", providerSessionId: providerId });
    const other = await repository.createSession({ userId: targetId, role: "STAFF", status: "ACTIVE", providerSessionId: randomUUID() });
    expect((await repository.findSessionByProviderId(targetId, providerId))?.id).toBe(session.id);
    expect(await repository.findSessionByProviderId(adminId, providerId)).toBeNull();
    await repository.revokeSession(session.id);
    expect(await repository.updateSession(session.id, { status: "ACTIVE" }, "PENDING_MFA")).toBeNull();
    expect((await repository.findSessionById(other.id))?.status).toBe("ACTIVE");
  });

  it("accepts one TOTP counter across concurrent challenges and consumes an exact admin proof once", async () => {
    const admin = await repository.createSession({ userId: adminId, role: "ADMIN", status: "ACTIVE", mfaState: "VERIFIED" });
    const target = await repository.createSession({ userId: targetId, role: "STAFF", status: "ACTIVE" });
    const factor = await repository.createMfaFactor(adminId, "JBSWY3DPEHPK3PXP", "totp", "verified");
    const purpose = "AUTHORIZE_SENSITIVE_OPERATION";
    const context = { operation: "UPDATE_USER_STATUS", targetUserId: targetId, resource: targetId, status: "INACTIVE" };
    const challenges = await Promise.all(Array.from({ length: 2 }, () => repository.createMfaChallenge({
      factorId: factor.id, userId: adminId, sessionId: admin.id, purpose, context, expiresAt: expiresAt(),
    })));
    const accepted = await Promise.all(challenges.map(challenge => repository.acceptMfaChallenge(challenge, 123)));
    expect(accepted.filter(Boolean)).toHaveLength(1);

    const proof = await repository.createMfaProof({
      userId: adminId, sessionId: admin.id, challengeId: challenges[accepted.indexOf(true)].id,
      purpose, context, expiresAt: expiresAt(),
    });
    const update = { targetId, actorId: adminId, sessionId: admin.id, proofId: proof.id,
      context, changes: { status: "INACTIVE" as const } };
    expect(await repository.updateUserWithMfaProof({ ...update, context: { ...context, status: "LOCKED" } })).toBe("INVALID_PROOF");
    expect((await repository.findUserById(targetId))?.status).toBe("ACTIVE");
    const changes = await Promise.all([repository.updateUserWithMfaProof(update), repository.updateUserWithMfaProof(update)]);
    expect(changes).toContain("INVALID_PROOF");
    expect(changes).toContainEqual(expect.objectContaining({ id: targetId, status: "INACTIVE" }));
    expect((await repository.findSessionById(target.id))?.status).toBe("REVOKED");
  });

  it("enforces one owner per doctor and rolls back conflicting changes and proof consumption", async () => {
    const admin = await repository.createSession({ userId: adminId, role: "ADMIN", status: "ACTIVE", mfaState: "VERIFIED" });
    const factor = (await pool.query("SELECT id FROM user_service.mfa_factors WHERE user_id=$1", [adminId])).rows[0]
      ?? await repository.createMfaFactor(adminId, generateTotpSecret(), "totp", "verified");
    const colleague = randomUUID(), specialtyId = randomUUID(), doctorId = randomUUID();
    const assignment = { specialtyId, doctorIds: [doctorId] };
    const context = { operation: "UPDATE_USER_ROLE", role: "STAFF", targetUserId: targetId, resource: targetId, assignment };
    const input = { userId: adminId, sessionId: admin.id, purpose: "AUTHORIZE_SENSITIVE_OPERATION" as const, context, expiresAt: expiresAt() };
    const challenge = await repository.createMfaChallenge({ ...input, factorId: factor.id });
    const proof = await repository.createMfaProof({ ...input, challengeId: challenge.id });
    await pool.query(`INSERT INTO user_service.users (id,supabase_auth_user_id,email,full_name,role)
      VALUES ($1,$2,'colleague@example.invalid','Colleague','STAFF')`, [colleague, randomUUID()]);
    try {
      await pool.query("INSERT INTO user_service.staff_assignments(staff_id,specialty_id) VALUES ($1,$2)", [colleague, specialtyId]);
      await pool.query("INSERT INTO user_service.staff_doctors(staff_id,doctor_id) VALUES ($1,$2)", [colleague, doctorId]);
      const change = { targetId, actorId: adminId, sessionId: admin.id, proofId: proof.id,
        context, changes: { role: "STAFF" as const }, assignment };
      expect(await repository.updateUserWithMfaProof(change)).toBe("DOCTOR_ASSIGNED");
      expect((await repository.findUserById(targetId))?.assignment).toBeNull();
      await pool.query("DELETE FROM user_service.staff_assignments WHERE staff_id=$1", [colleague]);
      expect(await repository.updateUserWithMfaProof(change)).toMatchObject({ assignment });
      expect((await repository.findUserById(targetId))?.assignment).toEqual(assignment);
    } finally {
      await pool.query("DELETE FROM user_service.users WHERE id=$1", [colleague]);
    }
  });

  it("takes a recovery context only once across concurrent resets", async () => {
    const context = randomUUID();
    await repository.createRecoveryContext(context, adminId, "opaque-test-envelope");
    const results = await Promise.all([repository.takeRecoveryContext(context), repository.takeRecoveryContext(context)]);
    expect(results).toContain(null);
    expect(results).toContainEqual({ userId: adminId, credential: "opaque-test-envelope" });
  });

  it("accepts a recovery authenticator code once across concurrent requests without creating a login proof", async () => {
    const secret = generateTotpSecret();
    const factor = await repository.createMfaFactor(targetId, secret, "totp", "verified");
    const mfa = new MfaService(repository);
    const code = generateTotpCode(secret, getTotpCounter());
    const results = await Promise.all([mfa.verifyRecoveryTotp(targetId, code), mfa.verifyRecoveryTotp(targetId, code)]);
    expect(results.sort()).toEqual([false, true]);
    const verified = await pool.query(
      `SELECT c.session_id, p.id AS proof
       FROM user_service.mfa_challenges c LEFT JOIN user_service.mfa_proofs p ON p.challenge_id = c.id
       WHERE c.factor_id = $1 AND c.verified_at IS NOT NULL AND c.context->>'operation' = 'RESET_PASSWORD'`,
      [factor.id],
    );
    expect(verified.rows).toEqual([{ session_id: null, proof: null }]);
  });
});
