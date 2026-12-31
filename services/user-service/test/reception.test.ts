import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createUsersRouter } from "../src/modules/users/routes.js";
import { createInternalUsersRouter } from "../src/modules/users/internal-routes.js";
import { receptionRouting } from "../src/modules/users/reception.js";

const staffId = crypto.randomUUID();
const doctorId = crypto.randomUUID();
const specialtyId = crypto.randomUUID();
const adminId = crypto.randomUUID();
const token = "reception-synthetic-test-credential-32-bytes";
const verificationProofId = crypto.randomUUID();
const assignment = { specialtyId, doctorIds: [doctorId] };

function fixture() {
  vi.stubEnv("DOCTOR_USER_INTERNAL_API_TOKEN", token);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, data: {
    specialtyId, active: true, doctors: [{ id: doctorId, isActive: true }]
  } })));
  const repository = {
    findUserById: vi.fn(), findPatientByUserId: vi.fn(), findUsers: vi.fn(), updateUser: vi.fn(),
    updateUserWithMfaProof: vi.fn().mockResolvedValue({ id: staffId, role: "STAFF", assignment }),
    activeReception: vi.fn().mockResolvedValue([]), activeAdminIds: vi.fn().mockResolvedValue([adminId])
  };
  const app = express();
  app.use(express.json(), createUsersRouter(repository), createInternalUsersRouter(repository, { appointment: token }));
  const role = (data: object) => request(app).patch("/api/v1/users/" + staffId + "/role")
    .set({ "X-User-Id": adminId, "X-Role": "ADMIN", "X-Session-Id": crypto.randomUUID() })
    .send({ role: "STAFF", verificationProofId, ...data });
  return { app, repository, role };
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("reception assignments", () => {
  it("requires a specialty and active doctors in that specialty, and binds the selection to the MFA proof", async () => {
    const { role, repository } = fixture();
    expect((await role({})).status).toBe(400);
    expect((await role({ role: "ADMIN", assignment })).status).toBe(400);
    expect((await role({ assignment: { specialtyId, doctorIds: [crypto.randomUUID()] } })).status).toBe(422);
    expect(repository.updateUserWithMfaProof).not.toHaveBeenCalled();
    expect((await role({ assignment })).status).toBe(200);
    expect(repository.updateUserWithMfaProof).toHaveBeenCalledWith(expect.objectContaining({
      assignment, context: expect.objectContaining({ assignment, role: "STAFF" })
    }));
    repository.updateUserWithMfaProof.mockResolvedValueOnce("DOCTOR_ASSIGNED");
    expect((await role({ assignment })).status).toBe(409);
  });

  it("shares unowned doctors only with current active colleagues", () => {
    const colleague = crypto.randomUUID(), other = crypto.randomUUID();
    const doctors = [{ id: doctorId }, { id: other }];
    const team = receptionRouting([{ id: staffId, doctorIds: [doctorId] }, { id: colleague, doctorIds: [] }]);
    expect(team.recipients(doctorId)).toEqual([staffId]);
    expect(team.recipients(other)).toEqual([staffId, colleague]);
    expect(team.doctorsFor(colleague, doctors)).toEqual([other]);
    const lockedOwner = receptionRouting([{ id: colleague, doctorIds: [] }]);
    expect(lockedOwner.recipients(doctorId)).toEqual([colleague]);
    expect(lockedOwner.doctorsFor(staffId, doctors)).toEqual([]);
  });

  it("requires the Appointment credential, denies unassigned staff and routes uncovered clinics to admin", async () => {
    const { app, repository } = fixture();
    const path = "/internal/v1/users/reception";
    expect((await request(app).get(path).query({ doctorId })).status).toBe(401);
    expect(repository.activeReception).not.toHaveBeenCalled();
    const get = (query: object) => request(app).get(path).query(query).set("X-Internal-Token", token);
    expect((await get({ staffId, doctorId })).status).toBe(400);
    expect((await get({ staffId })).body.data.doctorIds).toBeNull();
    expect((await get({ doctorId })).body.data.recipientIds).toEqual([adminId]);
    repository.findUserById.mockResolvedValueOnce({ id: staffId, role: "STAFF", status: "ACTIVE", assignment });
    repository.activeReception.mockResolvedValue([{ id: staffId, doctorIds: [doctorId] }]);
    expect((await get({ staffId })).body.data.doctorIds).toEqual([doctorId]);
    expect((await get({ doctorId })).body.data.recipientIds).toEqual([staffId]);
  });
});
