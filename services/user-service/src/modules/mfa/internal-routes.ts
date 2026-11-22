import express from "express";
import type { MfaService } from "../../mfa-service.js";
import type { MfaPurpose } from "../../types/internal-proof-verify.js";
import { requireInternalCaller, type InternalCredentials } from "../../middleware/internal-caller.js";
import { success, error } from "../../http/responses.js";

export function createInternalMfaRouter(
  mfaService: Pick<MfaService, "verifyProof">,
  internalCredentials: InternalCredentials,
) {
  const router = express.Router();
  const handleInternalProofVerify: express.RequestHandler = async (req, res) => {
    const proofId = (req.body?.proofId ?? req.body?.proof_token) as string | undefined;
    const purpose = req.body?.purpose as MfaPurpose | undefined;
    const actorUserId = (req.body?.actorUserId ?? req.body?.actor_id) as string | undefined;
    const sessionId = (req.body?.sessionId ?? req.body?.session_id) as string | undefined;
    const context = req.body?.context as Record<string, unknown> | undefined;

    if (!proofId || !purpose || !actorUserId || !sessionId || !context || typeof context !== "object" || Array.isArray(context)) {
      return res.status(400).json(error("VALIDATION_ERROR", "proofId, purpose, actorUserId, sessionId and context are required"));
    }

    const result = await mfaService.verifyProof({
      proofId,
      purpose,
      actorUserId,
      sessionId,
      context,
    });

    if (!result.valid || !result.proof) {
      return res.json(success({
        valid: false,
        proofId,
        proof_token: proofId,
        purpose,
        reason: result.reason ?? "INVALID_PROOF",
      }));
    }

    return res.json(success({
      valid: true,
      proofId: result.proof.id,
      proof_token: result.proof.id,
      purpose: result.proof.purpose,
      expiresAt: result.proof.expiresAt,
      context: result.proof.context,
    }));
  };

  router.post("/internal/v1/auth/mfa/proofs/verify",
    requireInternalCaller(["gateway", "doctor", "record", "appointment"], internalCredentials),
    handleInternalProofVerify);
  router.post("/internal/v1/mfa/verify-proof",
    requireInternalCaller(["gateway", "doctor", "record", "appointment"], internalCredentials),
    handleInternalProofVerify);

  return router;
}
