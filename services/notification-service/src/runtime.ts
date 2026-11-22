import { createApp } from "./app.js";
import { createDatabasePool } from "./database.js";
import { NotificationRepository } from "./repository.js";
import { createTokenReader } from "./clients/internal-token.js";
import { createReminderContextClient } from "./clients/appointment.js";
import { createEventGuard } from "./middleware/guards.js";
import { createReminderDispatcher } from "./modules/reminders/worker.js";

const readEnvironment = (variable: string) => process.env[variable];
const pool = createDatabasePool();
const repository = new NotificationRepository(pool);
const reminderContext = createReminderContextClient(
  process.env.APPOINTMENT_SERVICE_URL ?? "http://localhost:3003",
  createTokenReader(readEnvironment)
);

export const app = createApp(repository, reminderContext,
  () => pool.query("SELECT id FROM notification_service.notifications LIMIT 0"), createEventGuard(readEnvironment));
export const dispatchReminders = createReminderDispatcher(repository, reminderContext);
