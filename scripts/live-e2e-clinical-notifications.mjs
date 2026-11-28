import crypto from "node:crypto";
import { strict as assert } from "node:assert";

const GATEWAY_URL = process.env.GATEWAY_URL || "http://127.0.0.1:8080";
const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for the live E2E runner`);
  return value;
};
if (process.env.M2_E2E_RUN_LIVE !== "1") {
  throw new Error("Refusing live E2E writes; set M2_E2E_RUN_LIVE=1 for an isolated test environment");
}
const gatewayTarget = new URL(GATEWAY_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(gatewayTarget.hostname)) {
  throw new Error("Live clinical E2E is restricted to a loopback API Gateway");
}
if (process.env.M2_E2E_ALLOW_DATABASE_WRITES !== "1" || process.env.M2_E2E_AUTH_PROJECT_ISOLATED !== "1") {
  throw new Error("Live clinical E2E requires explicit disposable-database and isolated-Auth attestations");
}
const authUrl = new URL(required("M2_E2E_SUPABASE_URL"));
const isLoopbackAuth = ["localhost", "127.0.0.1", "[::1]"].includes(authUrl.hostname);
if (!((authUrl.protocol === "https:" && authUrl.hostname.endsWith(".supabase.co")) || (authUrl.protocol === "http:" && isLoopbackAuth))) {
  throw new Error("Live clinical E2E Auth must use HTTPS on Supabase or a loopback development Auth instance");
}
if (authUrl.hostname.endsWith(".supabase.co") && authUrl.hostname !== `${required("M2_E2E_SUPABASE_PROJECT_REF")}.supabase.co`) {
  throw new Error("Supabase Auth URL must match the attested E2E project reference");
}
const TOTP_SECRET = required("M2_E2E_TEST_TOTP_SECRET");
const ACCOUNTS = {
  patient: { email: required("M2_E2E_PATIENT_EMAIL"), password: required("M2_E2E_TEST_PASSWORD") },
  staff: { email: required("M2_E2E_STAFF_EMAIL"), password: required("M2_E2E_TEST_PASSWORD") },
  doctor: { email: required("M2_E2E_DOCTOR_EMAIL"), password: required("M2_E2E_TEST_PASSWORD") },
};

function base32Decode(base32) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (let i = 0; i < base32.length; i++) {
    const val = chars.indexOf(base32.charAt(i).toUpperCase());
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.substr(i, 8), 2));
  }
  return Buffer.from(bytes);
}

function generateTOTP(secret, step = 30) {
  const key = base32Decode(secret);
  const epoch = Math.floor(Date.now() / 1000);
  const counter = Math.floor(epoch / step);
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = ((hmac[offset] & 0x7f) << 24) |
               ((hmac[offset + 1] & 0xff) << 16) |
               ((hmac[offset + 2] & 0xff) << 8) |
               (hmac[offset + 3] & 0xff);
  return (code % 1000000).toString().padStart(6, "0");
}

async function request(path, options = {}) {
  const url = `${GATEWAY_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, data: json };
}

async function loginUser(email, password) {
  const res = await request("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
  assert.equal(res.status, 200, `Login failed (${res.status})`);
  assert(res.data.success, `Login not successful for ${email}`);
  let token = res.data.data.accessToken;

  // If PENDING_MFA, perform TOTP verification
  if (res.data.data.session?.state === "PENDING_MFA") {
    let challengeId = res.data.data.mfaChallenge?.challengeId;
    if (!challengeId) {
      const factorsRes = await request("/api/v1/auth/mfa/factors", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      const factor = factorsRes.data.data?.items?.find((f) => f.type === "totp" && f.status === "verified");
      assert(factor, `User ${email} must have a verified TOTP factor`);
      const chRes = await request("/api/v1/auth/mfa/challenges", {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}` },
        body: JSON.stringify({
          factorId: factor.factorId,
          purpose: "STAFF_ADMIN_LOGIN"
        })
      });
      assert.equal(chRes.status, 201, `Failed to create login challenge (${chRes.status})`);
      challengeId = chRes.data.data?.challengeId;
    }
    assert(challengeId, "MFA challengeId missing for PENDING_MFA session");
    const code = generateTOTP(TOTP_SECRET);
    const verifyRes = await request("/api/v1/auth/mfa/verify", {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}` },
      body: JSON.stringify({ challengeId, code })
    });
    assert.equal(verifyRes.status, 200, `MFA verify failed (${verifyRes.status})`);
    token = verifyRes.data.data.accessToken || token;

    // Gateway invalidates its own identity cache after successful MFA verification.
  }
  return token;
}

async function run() {
  console.log("=== STARTING LIVE E2E: CLINICAL & NOTIFICATIONS VIA GATEWAY ===");
  console.log(`Gateway Target: ${GATEWAY_URL}`);

  // Health check
  const health = await request("/health");
  assert.equal(health.status, 200, "Gateway /health must return 200");
  assert.equal(health.data.data.status, "ok", "Gateway status must be ok");
  console.log("✓ Gateway health verified");

  // Step 1: Login as PATIENT
  console.log("\n--- STEP 1: PATIENT Login & Appointment Booking ---");
  const patientToken = await loginUser(ACCOUNTS.patient.email, ACCOUNTS.patient.password);
  console.log("✓ Patient logged in via Gateway");

  const doctorId = "214fec14-aa56-4ac1-ba9d-4768a31cba3a";
  const patientId = "d2f9a2e0-2413-4d1d-96b4-f3f0bbe9dcd0";

  // Check available slots
  const slotsRes = await request(`/api/v1/doctors/${doctorId}/available-slots?date=2026-11-18`, {
    headers: { "Authorization": `Bearer ${patientToken}` }
  });
  assert.equal(slotsRes.status, 200, "Must fetch available slots");
  assert(slotsRes.data.data.length > 0, "Must have available slots");
  const chosenSlot = slotsRes.data.data[0];
  console.log(`✓ Retrieved available slot: ${chosenSlot.startAt} - ${chosenSlot.endAt}`);

  // Book appointment with Idempotency-Key
  const bookIdempotencyKey = `live-e2e-book-${Date.now()}`;
  const bookPayload = {
    doctorId,
    patientId,
    scheduledStartAt: chosenSlot.startAt,
    scheduledEndAt: chosenSlot.endAt,
    reason: "Khám viêm họng và sốt cao kéo dài"
  };

  const bookRes = await request("/api/v1/appointments", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${patientToken}`,
      "Idempotency-Key": bookIdempotencyKey
    },
    body: JSON.stringify(bookPayload)
  });
  assert([200, 201].includes(bookRes.status), `Booking failed: ${JSON.stringify(bookRes.data)}`);
  const appointmentId = bookRes.data.data.id;
  assert(appointmentId, "Appointment ID must be returned");
  console.log(`✓ Appointment created: ${appointmentId} (status: ${bookRes.data.data.status})`);

  // Step 2: Idempotent Booking Replay
  const bookReplayRes = await request("/api/v1/appointments", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${patientToken}`,
      "Idempotency-Key": bookIdempotencyKey
    },
    body: JSON.stringify(bookPayload)
  });
  assert.equal(bookReplayRes.status, 200, "Idempotent replay must return 200");
  assert.equal(bookReplayRes.data.data.id, appointmentId, "Replay must return exact same appointment");
  console.log("✓ Booking idempotency replay verified (200 OK with identical appointment)");

  // Step 3: Staff Login & MFA
  console.log("\n--- STEP 2: STAFF Confirmation & Check-In ---");
  const staffToken = await loginUser(ACCOUNTS.staff.email, ACCOUNTS.staff.password);
  console.log("✓ Staff logged in & MFA verified via Gateway");

  // Confirm appointment
  const confirmRes = await request(`/api/v1/appointments/${appointmentId}/confirm`, {
    method: "PATCH",
    headers: {
      "Authorization": `Bearer ${staffToken}`,
      "Idempotency-Key": `confirm-${appointmentId}`
    },
    body: JSON.stringify({})
  });
  assert.equal(confirmRes.status, 200, `Confirm failed: ${JSON.stringify(confirmRes.data)}`);
  assert.equal(confirmRes.data.data.status, "CONFIRMED", "Appointment must be CONFIRMED");
  console.log("✓ Appointment confirmed by Staff");

  // Check-in patient
  const checkinRes = await request(`/api/v1/appointments/${appointmentId}/check-in`, {
    method: "PATCH",
    headers: {
      "Authorization": `Bearer ${staffToken}`,
      "Idempotency-Key": `checkin-${appointmentId}`
    },
    body: JSON.stringify({})
  });
  assert.equal(checkinRes.status, 200, `Check-in failed: ${JSON.stringify(checkinRes.data)}`);
  assert.equal(checkinRes.data.data.status, "CHECKED_IN", "Appointment must be CHECKED_IN");
  console.log("✓ Patient checked-in (status: CHECKED_IN)");

  // Step 4: Doctor Login & Clinical Grant
  console.log("\n--- STEP 3: DOCTOR Clinical Workflow & Access Grants (E2E-DOCTOR-CLINICAL) ---");
  const doctorToken = await loginUser(ACCOUNTS.doctor.email, ACCOUNTS.doctor.password);
  console.log("✓ Doctor logged in via Gateway");

  // Doctor queries checked-in appointments
  const docAppts = await request("/api/v1/appointments?status=CHECKED_IN&sort=createdAt:desc&limit=50", {
    headers: { "Authorization": `Bearer ${doctorToken}` }
  });
  assert.equal(docAppts.status, 200, "Doctor must list checked-in appointments");
  const found = docAppts.data.data.items.find((a) => a.id === appointmentId);
  assert(found, "Checked-in appointment must appear in doctor list");
  console.log("✓ Doctor found checked-in encounter");

  // Step 5: Detail Access WITHOUT Grant Must Be Forbidden
  const detailWithoutGrant = await request(`/api/v1/medical-records?scope=patient-history&patientId=${patientId}&view=detail`, {
    headers: { "Authorization": `Bearer ${doctorToken}` }
  });
  assert([401, 403].includes(detailWithoutGrant.status), `Detail without grant must be 403: got ${detailWithoutGrant.status}`);
  console.log("✓ Clinical read without grant properly rejected (403 Forbidden)");

  // Step 6: Request Clinical MFA Challenge & Verify for CURRENT_ENCOUNTER
  const factorsRes = await request("/api/v1/auth/mfa/factors", {
    headers: { "Authorization": `Bearer ${doctorToken}` }
  });
  const totpFactor = factorsRes.data.data.items.find((f) => f.type === "totp" && f.status === "verified");
  assert(totpFactor, "Doctor must have verified TOTP factor");

  const clinicalChallengeRes = await request("/api/v1/auth/mfa/challenges", {
    method: "POST",
    headers: { "Authorization": `Bearer ${doctorToken}` },
    body: JSON.stringify({
      factorId: totpFactor.factorId,
      purpose: "OPEN_CLINICAL_RECORDS",
      context: {
        appointmentId,
        patientId,
        accessMode: "CURRENT_ENCOUNTER"
      }
    })
  });
  assert.equal(clinicalChallengeRes.status, 201, "Clinical challenge creation must return 201");
  const clinicalChallengeId = clinicalChallengeRes.data.data.challengeId;

  const clinicalVerifyRes = await request("/api/v1/auth/mfa/verify", {
    method: "POST",
    headers: { "Authorization": `Bearer ${doctorToken}` },
    body: JSON.stringify({
      challengeId: clinicalChallengeId,
      code: generateTOTP(TOTP_SECRET)
    })
  });
  assert.equal(clinicalVerifyRes.status, 200, "MFA verification for clinical grant must return 200");
  const clinicalProofId = clinicalVerifyRes.data.data.authorization?.proofId;
  assert(clinicalProofId, "Verification proofId must be returned");
  console.log(`✓ TOTP verified for clinical grant; proofId: ${clinicalProofId}`);

  // Step 7: Exchange proof for Access Grant
  const grantRes = await request("/api/v1/medical-records/access-grants", {
    method: "POST",
    headers: { "Authorization": `Bearer ${doctorToken}` },
    body: JSON.stringify({
      verificationProofId: clinicalProofId,
      accessMode: "CURRENT_ENCOUNTER",
      appointmentId,
      patientId
    })
  });
  assert.equal(grantRes.status, 201, `Grant creation failed: ${JSON.stringify(grantRes.data)}`);
  const grantId = grantRes.data.data.grantId || grantRes.data.data.id;
  assert(grantId, "Grant ID must be returned");
  console.log(`✓ Clinical grant issued: ${grantId}`);

  // Step 8: Read Detail WITH Clinical Grant
  const detailWithGrant = await request(`/api/v1/medical-records?scope=patient-history&patientId=${patientId}&view=detail`, {
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "X-Clinical-Grant": grantId
    }
  });
  assert.equal(detailWithGrant.status, 200, "Detail read with grant must return 200");
  console.log("✓ Clinical detail read succeeded with X-Clinical-Grant header");

  // Step 9: Tamper Protection - grant for different patient or appointment must fail
  const tamperGrant = await request(`/api/v1/medical-records?scope=patient-history&patientId=00000000-0000-0000-0000-000000000000&view=detail`, {
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "X-Clinical-Grant": grantId
    }
  });
  assert([401, 403].includes(tamperGrant.status), "Tampered grant must be rejected (403)");
  console.log("✓ Grant tamper protection verified (grant bound to encounter)");

  // Step 10: Create Draft Medical Record with Idempotency-Key
  console.log("\n--- STEP 4: Draft Record Creation, Idempotency & Concurrency ---");
  const draftIdempotencyKey = `live-draft-${appointmentId}-${Date.now()}`;
  const draftBody = {
    appointmentId,
    patientId,
    doctorId,
    symptoms: "Bệnh nhân sốt cao 39 độ, đau rát cổ họng, mệt mỏi toàn thân",
    diagnosis: "Viêm họng cấp tính do virus",
    treatmentPlan: "Nghỉ ngơi, bù điện giải, uống thuốc hạ sốt khi sốt trên 38.5 độ",
    notes: "Tái khám sau 3 ngày nếu sốt không giảm",
    prescription: [
      { medicineName: "Paracetamol", dosage: "500mg", frequency: "3 lần/ngày, mỗi lần 1 viên", duration: "5 ngày" },
      { medicineName: "Vitamin C", dosage: "500mg", frequency: "1 lần/ngày", duration: "10 ngày" }
    ],
    status: "DRAFT"
  };

  const createDraftRes = await request("/api/v1/medical-records", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": draftIdempotencyKey
    },
    body: JSON.stringify(draftBody)
  });
  assert([200, 201].includes(createDraftRes.status), `Create draft failed: ${JSON.stringify(createDraftRes.data)}`);
  const recordId = createDraftRes.data.data.id;
  const initialVersion = createDraftRes.data.data.version ?? 1;
  assert.equal(createDraftRes.data.data.status, "DRAFT", "Record must be in DRAFT status");
  console.log(`✓ Draft record created: ${recordId} (version: ${initialVersion})`);

  // Step 11: Idempotent Draft Creation Replay
  const draftReplayRes = await request("/api/v1/medical-records", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": draftIdempotencyKey
    },
    body: JSON.stringify(draftBody)
  });
  assert.equal(draftReplayRes.status, 200, "Draft creation replay must return 200");
  assert.equal(draftReplayRes.data.data.id, recordId, "Draft replay must return same record");
  console.log("✓ Draft idempotency replay verified");

  // Step 12: Draft Update with Optimistic Concurrency (expectedVersion)
  const patchRes = await request(`/api/v1/medical-records/${recordId}`, {
    method: "PATCH",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": `patch-v1-${recordId}`
    },
    body: JSON.stringify({
      expectedVersion: initialVersion,
      symptoms: draftBody.symptoms,
      diagnosis: "Viêm họng cấp tính do virus kèm theo viêm kết mạc nhẹ",
      treatmentPlan: draftBody.treatmentPlan,
      notes: draftBody.notes,
      prescription: draftBody.prescription,
      status: "DRAFT"
    })
  });
  assert.equal(patchRes.status, 200, `Draft patch failed: ${JSON.stringify(patchRes.data)}`);
  const updatedVersion = patchRes.data.data.version;
  assert.equal(updatedVersion, initialVersion + 1, "Version must increment by 1 on update");
  console.log(`✓ Draft updated with expectedVersion: ${initialVersion} -> new version: ${updatedVersion}`);

  // Step 13: Stale expectedVersion conflict protection
  const stalePatchRes = await request(`/api/v1/medical-records/${recordId}`, {
    method: "PATCH",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": `patch-stale-${Date.now()}`
    },
    body: JSON.stringify({
      expectedVersion: initialVersion, // STALE!
      diagnosis: "Ghi đè xung đột",
      status: "DRAFT"
    })
  });
  assert.equal(stalePatchRes.status, 409, `Stale expectedVersion must return 409: got ${stalePatchRes.status}`);
  console.log("✓ Concurrency conflict prevented: 409 RECORD_VERSION_CONFLICT on stale expectedVersion");

  // Step 14: Finalization Context & Digest
  console.log("\n--- STEP 5: Finalization with Context Digest & TOTP (FINAL State) ---");
  const finalBody = {
    symptoms: draftBody.symptoms,
    diagnosis: "Viêm họng cấp tính do virus kèm theo viêm kết mạc nhẹ",
    treatmentPlan: draftBody.treatmentPlan,
    notes: draftBody.notes,
    prescription: draftBody.prescription
  };

  const contextRes = await request("/api/v1/medical-records/finalization-contexts", {
    method: "POST",
    headers: { "Authorization": `Bearer ${doctorToken}` },
    body: JSON.stringify({
      appointmentId,
      recordId,
      expectedVersion: updatedVersion,
      record: finalBody
    })
  });
  assert.equal(contextRes.status, 201, `Context creation failed: ${JSON.stringify(contextRes.data)}`);
  const { contextId, contentDigest } = contextRes.data.data;
  assert(contextId && contentDigest, "ContextId and contentDigest must be returned");
  console.log(`✓ Finalization context generated: ${contextId} (digest: ${contentDigest.slice(0, 16)}...)`);

  // Step 15: TOTP Challenge for FINALIZE_MEDICAL_RECORD
  const finalizeChallengeRes = await request("/api/v1/auth/mfa/challenges", {
    method: "POST",
    headers: { "Authorization": `Bearer ${doctorToken}` },
    body: JSON.stringify({
      factorId: totpFactor.factorId,
      purpose: "FINALIZE_MEDICAL_RECORD",
      context: {
        contextId,
        contentDigest,
        recordId
      }
    })
  });
  assert.equal(finalizeChallengeRes.status, 201, "Finalize MFA challenge creation must return 201");
  const finalizeChallengeId = finalizeChallengeRes.data.data.challengeId;

  const finalizeVerifyRes = await request("/api/v1/auth/mfa/verify", {
    method: "POST",
    headers: { "Authorization": `Bearer ${doctorToken}` },
    body: JSON.stringify({
      challengeId: finalizeChallengeId,
      code: generateTOTP(TOTP_SECRET)
    })
  });
  assert.equal(finalizeVerifyRes.status, 200, "MFA verification for finalize must return 200");
  const finalizeProofId = finalizeVerifyRes.data.data.authorization?.proofId;
  assert(finalizeProofId, "Finalize proofId must be returned");
  console.log(`✓ TOTP verified for finalization; proofId: ${finalizeProofId}`);

  // Step 16: Finalize Record with proof & Idempotency-Key
  const finalizeIdempotencyKey = `live-finalize-${recordId}-${Date.now()}`;
  const finalizeRes = await request(`/api/v1/medical-records/${recordId}/finalize`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": finalizeIdempotencyKey
    },
    body: JSON.stringify({
      verificationProofId: finalizeProofId,
      contextId,
      expectedVersion: updatedVersion,
      status: "FINAL",
      ...finalBody
    })
  });
  assert([200, 201].includes(finalizeRes.status), `Finalize failed: ${JSON.stringify(finalizeRes.data)}`);
  assert.equal(finalizeRes.data.data.status, "FINAL", "Record status must be FINAL");
  console.log(`✓ Medical record finalized: ${recordId} (status: FINAL)`);

  // Step 17: Immutability & Anti-Replay Verifications
  // 17a. Updating FINAL record must fail
  const mutateFinalRes = await request(`/api/v1/medical-records/${recordId}`, {
    method: "PATCH",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": `mutate-final-${Date.now()}`
    },
    body: JSON.stringify({
      expectedVersion: updatedVersion + 1,
      diagnosis: "Sửa đổi trái phép sau khi chốt",
      status: "DRAFT"
    })
  });
  assert([400, 403, 409].includes(mutateFinalRes.status), `Modifying FINAL record must fail: got ${mutateFinalRes.status}`);
  console.log("✓ Immutability verified: modifying FINAL record rejected");

  // 17b. Reusing consumed proofId must fail (anti-replay)
  const reuseProofRes = await request(`/api/v1/medical-records/${recordId}/finalize`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": `finalize-reuse-${Date.now()}`
    },
    body: JSON.stringify({
      verificationProofId: finalizeProofId,
      contextId,
      expectedVersion: updatedVersion + 1,
      status: "FINAL",
      ...finalBody
    })
  });
  assert([400, 403, 409].includes(reuseProofRes.status), `Reusing proof must fail: got ${reuseProofRes.status}`);
  console.log("✓ Anti-replay verified: re-using consumed proofId rejected");

  // 17c. Idempotent Finalize Replay with same Idempotency-Key must succeed
  const finalizeReplayRes = await request(`/api/v1/medical-records/${recordId}/finalize`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${doctorToken}`,
      "Idempotency-Key": finalizeIdempotencyKey
    },
    body: JSON.stringify({
      verificationProofId: finalizeProofId,
      contextId,
      expectedVersion: updatedVersion,
      status: "FINAL",
      ...finalBody
    })
  });
  assert.equal(finalizeReplayRes.status, 200, "Finalize idempotency replay must return 200");
  assert.equal(finalizeReplayRes.data.data.status, "FINAL", "Replay must return FINAL record");
  console.log("✓ Finalize idempotency replay verified (200 OK without re-consuming proof)");

  // Step 18: Verify Appointment Completion via Outbox / Callback
  console.log("\n--- STEP 6: Outbox & Appointment Completion Verification ---");
  // Give outbox worker a moment to process the appointment completion callback
  let apptCompleted = false;
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const apptCheck = await request(`/api/v1/appointments/${appointmentId}`, {
      headers: { "Authorization": `Bearer ${doctorToken}` }
    });
    if (apptCheck.data.data?.status === "COMPLETED") {
      apptCompleted = true;
      break;
    }
  }
  assert(apptCompleted, "Appointment status must transition to COMPLETED following record finalization");
  console.log(`✓ Appointment ${appointmentId} status confirmed: COMPLETED`);

  // Step 19: Patient Reads Final Record & Prescriptions (E2E-PATIENT-RESULT)
  console.log("\n--- STEP 7: Patient Reads FINAL Records & Prescriptions (E2E-PATIENT-RESULT) ---");
  const patientRecordsRes = await request("/api/v1/medical-records", {
    headers: { "Authorization": `Bearer ${patientToken}` }
  });
  assert.equal(patientRecordsRes.status, 200, "Patient must list own records");
  const patientRecords = patientRecordsRes.data.data.items;
  assert(patientRecords.length > 0, "Patient must have at least one record");

  // Assert all returned records are FINAL and have no drafts
  for (const r of patientRecords) {
    assert.equal(r.status, "FINAL", "Patient must ONLY see FINAL records, never DRAFT");
    assert.equal(r.patientId, patientId, "Record must belong to this patient");
  }

  const myFinalRecord = patientRecords.find((r) => r.id === recordId);
  assert(myFinalRecord, "Patient must find the finalized record");
  assert.equal(myFinalRecord.diagnosis, finalBody.diagnosis, "Diagnosis must match finalized data");
  assert(myFinalRecord.prescription && myFinalRecord.prescription.length >= 2, "Prescription must contain items");
  assert.equal(myFinalRecord.prescription[0].medicineName, "Paracetamol", "Prescription medicine must match");
  console.log("✓ Patient successfully retrieved FINAL record with full prescriptions (0 drafts exposed)");

  // Step 20: Notifications Unread Count & Bulk Read-All
  console.log("\n--- STEP 8: Notifications Unread-Count & Bulk Read-All (G09-G10) ---");
  const unreadCountRes = await request("/api/v1/notifications/unread-count", {
    headers: { "Authorization": `Bearer ${patientToken}` }
  });
  assert.equal(unreadCountRes.status, 200, "Must get unread count");
  const initialUnread = unreadCountRes.data.data.unreadCount ?? unreadCountRes.data.data.totalUnread;
  console.log(`✓ Initial patient unread notification count: ${initialUnread}`);

  const notifsListRes = await request("/api/v1/notifications?page=1&limit=20", {
    headers: { "Authorization": `Bearer ${patientToken}` }
  });
  assert.equal(notifsListRes.status, 200, "Must list notifications");
  console.log(`✓ Notifications fetched: ${notifsListRes.data.data.items.length} items (total: ${notifsListRes.data.data.total})`);

  // Bulk read-all with empty body (server cutoff)
  const readAllRes = await request("/api/v1/notifications/read-all", {
    method: "PATCH",
    headers: { "Authorization": `Bearer ${patientToken}` },
    body: JSON.stringify({})
  });
  assert.equal(readAllRes.status, 200, `Bulk read-all failed: ${JSON.stringify(readAllRes.data)}`);
  const { updatedCount, unreadCount, readBefore, readAt } = readAllRes.data.data;
  assert(typeof updatedCount === "number", "updatedCount must be number");
  assert(typeof unreadCount === "number", "unreadCount must be number");
  assert(readBefore && readAt, "readBefore and readAt cutoff timestamps must be present");
  console.log(`✓ Bulk read-all succeeded: updated ${updatedCount} notifications, remaining unread: ${unreadCount}, cutoff: ${readBefore}`);

  // Re-verify unread count matches
  const postUnreadCountRes = await request("/api/v1/notifications/unread-count", {
    headers: { "Authorization": `Bearer ${patientToken}` }
  });
  assert.equal(postUnreadCountRes.status, 200);
  const finalUnread = postUnreadCountRes.data.data.unreadCount ?? postUnreadCountRes.data.data.totalUnread;
  assert.equal(finalUnread, unreadCount, "Unread count must match read-all response");
  console.log(`✓ Post bulk read-all unread count verified: ${finalUnread}`);

  console.log("\n=======================================================");
  console.log("🎉 ALL E2E-DOCTOR-CLINICAL & E2E-PATIENT-RESULT FLOWS PASSED!");
  console.log("=======================================================");
}

run().catch((err) => {
  console.error("\n[m2-e2e] Clinical/notification journey failed; details suppressed to avoid leaking credentials or clinical data.");
  process.exit(1);
});
