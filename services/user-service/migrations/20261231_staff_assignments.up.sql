-- Legacy STAFF without an assignment have no reception access.
-- Doctor Service owns specialty_id and doctor_id.
CREATE TABLE user_service.staff_assignments (
  staff_id uuid PRIMARY KEY REFERENCES user_service.users(id) ON DELETE CASCADE,
  specialty_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_by_specialty ON user_service.staff_assignments (specialty_id);
CREATE TABLE user_service.staff_doctors (
  doctor_id uuid PRIMARY KEY,
  staff_id uuid NOT NULL REFERENCES user_service.staff_assignments(staff_id) ON DELETE CASCADE
);
CREATE INDEX doctors_by_staff ON user_service.staff_doctors (staff_id);
ALTER TABLE user_service.staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_service.staff_doctors ENABLE ROW LEVEL SECURITY;
