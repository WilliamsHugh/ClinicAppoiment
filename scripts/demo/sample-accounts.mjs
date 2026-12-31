import assert from "node:assert/strict";

// Each destination gets a new identity through User Service's provider.
// A signup trigger makes a temporary PATIENT and a blank profile. Only those
// freshly generated rows may acquire the sample IDs, details and roles.
export async function registerSamples(provider, data, password, logins) {
  const created = [];
  for (const user of data.users) {
    const profile = data.patient_profiles.find(p => p.user_id === user.id);
    const login = logins.find(a => a.email === user.email && a.role === user.role);
    assert.ok(profile && login && user.status === "ACTIVE");
    const auth = await provider.signUp(user.full_name, user.email, password);
    assert.ok(auth.tokens && auth.authUserId, "Expected confirmed signup");
    await provider.signOut(auth.tokens.accessToken, auth.tokens.refreshToken, "local");
    created.push({ user, profile, authId: auth.authUserId, factor: login.totpSecret });
  }
  return created;
}

export async function linkSamples(client, created) {
  for (const entry of created) {
    const { user, profile, authId, factor } = entry;
    const initial = await client.query(
      `SELECT u.id FROM user_service.users u JOIN auth.users a ON a.id=u.supabase_auth_user_id
       WHERE a.id=$1 AND lower(a.email)=lower($2) AND a.email_confirmed_at IS NOT NULL
         AND u.role='PATIENT' AND u.status='ACTIVE' AND u.email=a.email
         AND NOT EXISTS (SELECT 1 FROM user_service.sessions WHERE user_id=u.id)
       FOR UPDATE OF u`, [authId, user.email]);
    assert.equal(initial.rowCount, 1, "Expected fresh profile");
    const [original] = initial.rows;
    const patient = await client.query(
      `UPDATE user_service.patient_profiles SET id=$1,user_id=$2,date_of_birth=$3,gender=$4,address=$5,
        emergency_contact=$6,insurance_number=$7,created_at=$8,updated_at=$9
       WHERE user_id=$10 AND date_of_birth IS NULL AND gender IS NULL AND address IS NULL
         AND emergency_contact IS NULL AND insurance_number IS NULL`,
      [profile.id, user.id, profile.date_of_birth, profile.gender, profile.address,
        profile.emergency_contact, profile.insurance_number, profile.created_at, profile.updated_at, original.id]);
    assert.equal(patient.rowCount, 1, "Expected blank signup profile");
    const updated = await client.query(
      `UPDATE user_service.users SET id=$1, full_name=$2, phone=$3, role=$4, created_at=$5, updated_at=$6, email=$7
       WHERE id=$8 AND supabase_auth_user_id=$9`,
      [user.id, user.full_name, user.phone, user.role, user.created_at, user.updated_at, user.email, original.id, authId]);
    assert.equal(updated.rowCount, 1);
    if (user.role !== "PATIENT") {
      assert.match(factor, /^[A-Z2-7]{32}$/);
      const result = await client.query(`INSERT INTO user_service.mfa_factors(user_id,type,status,secret_encrypted)
        VALUES ($1,'totp','verified',$2) RETURNING id`, [user.id, factor]);
      entry.factorId = result.rows[0].id;
    }
  }
}
