import { createApp } from "./app.js";
import { createDatabasePool } from "./database.js";
import { MedicalRecordRepository } from "./repository.js";
import { createClinicalClients } from "./clients/clinical.js";
import { createTokenReader } from "./clients/internal-token.js";
import { createRecordGuards } from "./middleware/guards.js";
import { createOutboxDispatcher } from "./modules/outbox/worker.js";

const readEnvironment = (variable: string) => process.env[variable];
const pool = createDatabasePool();
const repository = new MedicalRecordRepository(pool);
const appointmentUrl = process.env.APPOINTMENT_SERVICE_URL ?? "http://localhost:3003";
const clients = createClinicalClients({
  appointmentUrl,
  doctorUrl: process.env.DOCTOR_SERVICE_URL ?? "http://localhost:3002",
  userUrl: process.env.USER_SERVICE_URL ?? "http://localhost:3001"
}, readEnvironment);

export const app = createApp(repository, clients, () => pool.query("SELECT 1"), createRecordGuards(readEnvironment));
export const verifyMfaProof = clients.verifyMfaProof;
export const sendOutbox = createOutboxDispatcher(repository, {
  appointmentUrl,
  notificationUrl: process.env.NOTIFICATION_SERVICE_URL ?? "http://localhost:3005"
}, createTokenReader(readEnvironment));
