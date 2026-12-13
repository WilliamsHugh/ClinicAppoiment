import { logServiceEvent } from "@clinic/request-logging";
import type { MedicalRecordRepository } from "../../repository.js";

type OutboxRepository = Pick<MedicalRecordRepository, "claimOutbox" | "deferOutbox" | "markAppointmentCompletion" | "markOutboxSent">;

export function createOutboxDispatcher(
  repository: OutboxRepository,
  urls: { appointmentUrl: string; notificationUrl: string },
  requiredInternalToken: (variable: string) => string
) {
  const { appointmentUrl, notificationUrl } = urls;
  return async function sendOutbox() {
    const events = await repository.claimOutbox();
    for (const event of events) {
      try {
        if (event.eventType === "medical-record.created" || event.eventType === "medical-record.updated") {
          const response = await fetch(`${notificationUrl}/internal/v1/notifications`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Request-Id": event.id,
              "X-Internal-Token": requiredInternalToken("NOTIFICATION_INTERNAL_API_TOKEN")
            },
            body: JSON.stringify({ eventId: event.id, type: event.eventType, payload: event.payload }),
            signal: AbortSignal.timeout(4000)
          });
          if (!response.ok) throw new Error(`Notification returned ${response.status}`);
        } else if (event.eventType === "appointment.complete") {
          const id = String(event.payload.appointmentId);
          const recordId = String(event.payload.recordId ?? event.aggregateId);
          const completionBody: Record<string, unknown> = { recordId };
          if (event.payload.doctorId) completionBody.doctor_id = event.payload.doctorId;
          if (event.payload.proofId) completionBody.proof_token = event.payload.proofId;
          const response = await fetch(`${appointmentUrl}/internal/v1/appointments/${encodeURIComponent(id)}/complete-from-record`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Request-Id": event.id,
              "X-Internal-Token": requiredInternalToken("APPOINTMENT_RECORD_INTERNAL_API_TOKEN")
            },
            body: JSON.stringify(completionBody),
            redirect: "error",
            signal: AbortSignal.timeout(4000)
          });
          if (!response.ok) throw new Error(`Appointment returned ${response.status}`);
          // Mark appointment completion as COMPLETED in record repository
          if (typeof repository.markAppointmentCompletion === "function") {
            await repository.markAppointmentCompletion(recordId, "COMPLETED");
          }
        }
        await repository.markOutboxSent(event.id);
      } catch {
        logServiceEvent("medical-record-service", "warn", "outbox.delivery_deferred", {
          eventType: event.eventType,
          code: "OUTBOX_DELIVERY_UNAVAILABLE"
        });
        await repository.deferOutbox(event.id, event.retryCount);
      }
    }
  };
}
