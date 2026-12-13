import { startAppointmentService } from "./startup.js";
export { createAppointmentApp } from "./app.js";
export { app, repository } from "./runtime.js";

if (process.env.NODE_ENV !== "test") startAppointmentService();
