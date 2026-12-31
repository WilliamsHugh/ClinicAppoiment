import { receptionRoster } from "./reception.js";
import express from "express";
import { z } from "zod";
import type { UserRepository } from "../../repository.js";
import { actor, requireRoles } from "../../middleware/guards.js";
import { success, error } from "../../http/responses.js";
import { publicUser } from "./presenter.js";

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
}).strict();

export function createUsersRouter(
  repository: Pick<UserRepository, "findUserById" | "findPatientByUserId" | "updateUser" | "findUsers" | "updateUserWithMfaProof">,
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
    const target = z.string().uuid().safeParse(req.params.id);
    if (!target.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid user ID"));
    const user = await repository.findUserById(target.data);
    if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));
    return res.json(success(publicUser(user)));
  });

  for (const field of ["status", "role"] as const) {
    const proof = { verificationProofId: z.string().uuid() };
    const schema = field === "status"
      ? z.object({ ...proof, status: z.enum(["ACTIVE", "INACTIVE", "LOCKED"]) }).strict()
      : z.discriminatedUnion("role", [
        z.object({ ...proof, role: z.enum(["PATIENT", "DOCTOR", "ADMIN"]) }).strict(),
        z.object({ ...proof, role: z.literal("STAFF"), assignment: z.object({
          specialtyId: z.string().uuid(),
          doctorIds: z.array(z.string().uuid()).max(500).refine(ids => new Set(ids).size === ids.length),
        }).strict() }).strict(),
      ]);
    router.patch(`/api/v1/users/:id/${field}`, requireRoles("ADMIN"), async (req, res) => {
      const body = schema.safeParse(req.body);
      const target = z.string().uuid().safeParse(req.params.id);
      if (!body.success || !target.success) return res.status(400).json(error("VALIDATION_ERROR", "Invalid user update"));
      const sessionId = req.header("x-session-id");
      if (!sessionId) return res.status(401).json(error("AUTH_SESSION_INVALID", "A verified session is required"));
      const targetUserId = target.data;
      const changes = "role" in body.data ? { role: body.data.role } : { status: body.data.status };
      const assignment = "assignment" in body.data ? body.data.assignment : undefined;
      if (assignment) {
        const roster = await receptionRoster({ specialtyId: assignment.specialtyId });
        const activeIds = new Set(roster?.doctors.filter(d => d.isActive).map(d => d.id));
        if (!roster?.active || assignment.doctorIds.some(id => !activeIds.has(id)))
          return res.status(422).json(error("INVALID_ASSIGNMENT", "Chọn khoa đang hoạt động và bác sĩ thuộc khoa này."));
      }
      const user = await repository.updateUserWithMfaProof({
        targetId: targetUserId,
        actorId: actor(req)!.userId,
        sessionId,
        proofId: String(body.data.verificationProofId),
        context: {
          operation: field === "role" ? "UPDATE_USER_ROLE" : "UPDATE_USER_STATUS",
          targetUserId,
          resource: targetUserId,
          ...changes,
          ...(assignment && { assignment }),
        },
        changes,
        assignment,
      });
      if (user === "DOCTOR_ASSIGNED")
        return res.status(409).json(error("DOCTOR_ASSIGNED", "Bác sĩ đã có người phụ trách. Hãy gỡ phân công cũ trước."));
      if (user === "INVALID_PROOF") return res.status(403).json(error("STEP_UP_MFA_REQUIRED", "An unused proof for this session and change is required"));
      if (!user) return res.status(404).json(error("USER_NOT_FOUND", "User not found"));
      res.setHeader("X-Clinic-Invalidate-User", user.id);
      return res.json(success(publicUser(user)));
    });
  }

  return router;
}
