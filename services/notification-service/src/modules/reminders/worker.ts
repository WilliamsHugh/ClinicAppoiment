import { logServiceEvent } from "@clinic/request-logging";
import type { NotificationRepository } from "../../repository.js";
import type { createReminderContextClient } from "../../clients/appointment.js";
import { message } from "../events/message.js";

export function createReminderDispatcher(
  repository: Pick<NotificationRepository, "cancelReminder" | "claimDueReminders" | "deferReminder" | "deliverClaimedReminder">,
  reminderContext: ReturnType<typeof createReminderContextClient>
) {
  return async function dispatchReminders() {
    for (const reminder of await repository.claimDueReminders()) {
      const scheduledStartAt = reminder.scheduledStartAt.toISOString();
      try {
        const appointment = await reminderContext(reminder.appointmentId);
        if (appointment.status !== "CONFIRMED" || Date.parse(appointment.scheduledStartAt) !== reminder.scheduledStartAt.getTime() || appointment.patientId !== reminder.patientId) {
          await repository.cancelReminder(reminder.appointmentId, scheduledStartAt);
          continue;
        }
        const [title, content] = message("appointment.reminder");
        await repository.deliverClaimedReminder(reminder, title, content);
      } catch {
        logServiceEvent("notification-service", "warn", "reminder.delivery_deferred", {
          code: "APPOINTMENT_LOOKUP_UNAVAILABLE"
        });
        await repository.deferReminder(reminder.appointmentId, scheduledStartAt);
      }
    }
  };
}
