import type { PostgresAppointmentRepository } from "./postgres-repository.js";
import type { AppointmentRepository } from "./repository.js";

export type AppointmentStore = AppointmentRepository | PostgresAppointmentRepository;
