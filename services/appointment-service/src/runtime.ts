import { createAppointmentApp } from "./app.js";
import { createClinicalClient } from "./clients/clinical.js";
import { createDoctorClient } from "./clients/doctor.js";
import { createPatientClient } from "./clients/patient.js";
import { createAppointmentPool, PostgresAppointmentRepository } from "./postgres-repository.js";
import { AppointmentRepository } from "./repository.js";

// Preserve the fixture exported by index.ts for existing in-process consumers.
export const repository = new AppointmentRepository();
export const store = process.env.NODE_ENV === "test"
  ? repository : new PostgresAppointmentRepository(createAppointmentPool());
export const app = createAppointmentApp(store,
  createPatientClient(process.env.USER_SERVICE_URL ?? "http://localhost:3001"),
  createDoctorClient(process.env.DOCTOR_SERVICE_URL ?? "http://localhost:3002"),
  createClinicalClient(process.env.MEDICAL_RECORD_SERVICE_URL ?? "http://localhost:3004"));
