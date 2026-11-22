import express from "express";
import { z } from "zod";
import type { UserRepository } from "../../repository.js";
import { actor, requireRoles } from "../../middleware/guards.js";
import { success, error } from "../../http/responses.js";
import { publicUser } from "./presenter.js";
import type { SessionService } from "../../session-service.js";
import type { MfaService } from "../../mfa-service.js";

const updateOwnUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().regex(/^\+?[0-9][0-9 .-]{7,19}$/).nullable().optional()
}).strict();

const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z.enum(["PATIENT", "DOCTOR", "STAFF", "ADMIN"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "LOCKED"]).optional(),
  q: z.string().trim().optional(),
});

export function createUsersRouter(
  repository: Pick<UserRepository, "findUserById" | "findPatientByUserId" | "updateUser" | "findUsers">,
  sessionService: Pick<SessionService, "revokeAllUserSessions">,
  mfaService: Pick<MfaService, "verifyProof" | "consumeProof">,
) {
  const router = express.Router();
  router.get("/api/v1/auth/me", async (req, res) => {
    const userId = req.header("x-user-id");
    if (!userId) return res.status(401).json(error("AUTH_REQUIRED", "Authentication required"));
    const user = await repository.findUserById(userId);
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));
    return res.json(success(publicUser(user)));
  });

  router.get("/api/v1/users/me", requireRoles("PATIENT", "DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const userId = req.header("x-user-id");
    if (!userId) return res.status(401).json(error("AUTH_REQUIRED", "Authentication required"));
    const user = await repository.findUserById(userId);
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));
    let patientProfile = null;
    if (user.role === "PATIENT") {
      patientProfile = await repository.findPatientByUserId(user.id);
    }
    return res.json(success({ ...publicUser(user), patientProfile }));
  });

  router.patch("/api/v1/users/me", requireRoles("PATIENT", "DOCTOR", "STAFF", "ADMIN"), async (req, res) => {
    const userId = req.header("x-user-id");
    if (!userId) return res.status(401).json(error("AUTH_REQUIRED", "Authentication required"));
    const parsed = updateOwnUserSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));
    const user = await repository.updateUser(userId, parsed.data);
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));
    return res.json(success(publicUser(user)));
  });

  router.get("/api/v1/users", requireRoles("ADMIN"), async (req, res) => {
    const parsed = listUsersQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json(error("VALIDATION_ERROR", "Invalid query parameters", parsed.error.issues));
    }
    const result = await repository.findUsers(parsed.data);
    return res.json(success({ ...result, items: result.items.map(publicUser) }));
  });

  router.get("/api/v1/users/:id", requireRoles("ADMIN"), async (req, res) => {
    const user = await repository.findUserById(String(req.params.id));
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));
    return res.json(success(publicUser(user)));
  });

  router.patch("/api/v1/users/:id/status", requireRoles("ADMIN"), async (req, res) => {
    const parsed = z.object({
      status: z.enum(["ACTIVE", "INACTIVE", "LOCKED"]),
      verificationProofId: z.string().min(1, "verificationProofId is required"),
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));

    const who = actor(req)!;
    const targetUserId = String(req.params.id);

    const proofVerify = await mfaService.verifyProof({
      proofId: parsed.data.verificationProofId,
      purpose: "AUTHORIZE_SENSITIVE_OPERATION",
      actorUserId: who.userId,
    });

    if (!proofVerify.valid || !proofVerify.proof) {
      return res.status(403).json(error("STEP_UP_MFA_REQUIRED", `MFA proof verification failed: ${proofVerify.reason ?? "invalid proof"}`));
    }

    const context = proofVerify.proof.context as Record<string, unknown> | undefined;
    if (context) {
      if (context.operation && context.operation !== "UPDATE_USER_STATUS") {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context operation mismatch"));
      }
      if (context.targetUserId && context.targetUserId !== targetUserId) {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context target user mismatch"));
      }
      if (context.resource && context.resource !== targetUserId) {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context resource mismatch"));
      }
      if (context.status && context.status !== parsed.data.status) {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context status mismatch"));
      }
    }

    const consumed = await mfaService.consumeProof(proofVerify.proof.id, "user-service");
    if (!consumed) {
      return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "MFA proof already consumed"));
    }

    const user = await repository.updateUser(targetUserId, { status: parsed.data.status });
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));

    if (parsed.data.status === "LOCKED" || parsed.data.status === "INACTIVE") {
      await sessionService.revokeAllUserSessions(user.id);
    }

    return res.json(success(publicUser(user)));
  });

  router.patch("/api/v1/users/:id/role", requireRoles("ADMIN"), async (req, res) => {
    const parsed = z.object({
      role: z.enum(["PATIENT", "DOCTOR", "STAFF", "ADMIN"]),
      verificationProofId: z.string().min(1, "verificationProofId is required"),
    }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid request body", parsed.error.issues));

    const who = actor(req)!;
    const targetUserId = String(req.params.id);

    const proofVerify = await mfaService.verifyProof({
      proofId: parsed.data.verificationProofId,
      purpose: "AUTHORIZE_SENSITIVE_OPERATION",
      actorUserId: who.userId,
    });

    if (!proofVerify.valid || !proofVerify.proof) {
      return res.status(403).json(error("STEP_UP_MFA_REQUIRED", `MFA proof verification failed: ${proofVerify.reason ?? "invalid proof"}`));
    }

    const context = proofVerify.proof.context as Record<string, unknown> | undefined;
    if (context) {
      if (context.operation && context.operation !== "UPDATE_USER_ROLE") {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context operation mismatch"));
      }
      if (context.targetUserId && context.targetUserId !== targetUserId) {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context target user mismatch"));
      }
      if (context.resource && context.resource !== targetUserId) {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context resource mismatch"));
      }
      if (context.role && context.role !== parsed.data.role) {
        return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "Proof context role mismatch"));
      }
    }

    const consumed = await mfaService.consumeProof(proofVerify.proof.id, "user-service");
    if (!consumed) {
      return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "MFA proof already consumed"));
    }

    const user = await repository.updateUser(targetUserId, { role: parsed.data.role });
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));

    // Invalidate all active sessions for the user so previous role grants cannot be reused
    await sessionService.revokeAllUserSessions(user.id);

    return res.json(success(publicUser(user)));
  });

  return router;
}
