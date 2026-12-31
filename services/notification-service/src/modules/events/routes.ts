import { Router, type RequestHandler } from "express";
import type { NotificationRepository, EventEffect } from "../../repository.js";
import type { createReminderContextClient } from "../../clients/appointment.js";
import { fail } from "../../middleware/errors.js";
import { ok } from "../../responses.js";
import { eventSchema } from "./schemas.js";
import { message } from "./message.js";

export function createEventRouter(
  repository: Pick<NotificationRepository, "applyEvent" | "hasProcessedEvent">,
  reminderContext: ReturnType<typeof createReminderContextClient>,
  requireEventToken: RequestHandler
) {
  const router = Router();
  router.post("/internal/v1/notifications", requireEventToken, async (req, res) => {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid event");
    const { eventId, type, payload } = parsed.data;
    if (await repository.hasProcessedEvent(eventId)) return res.json(ok({ dedup: true, eventId }));
    let effect: EventEffect = { kind: "none" };
    let stale = false;
    if (type === "appointment.created" || type === "appointment.confirmed" || type === "appointment.rescheduled" ||
        type === "appointment.cancelled" || type === "appointment.checked_in") {
      if (!payload.appointmentId || !payload.patientId ||
          ((type === "appointment.confirmed" || type === "appointment.rescheduled") && !payload.scheduledStartAt))
        return fail(res, 400, "VALIDATION_ERROR", "Invalid appointment event");
      const current = await reminderContext(payload.appointmentId);
      stale = current.patientId !== payload.patientId ||
        (type === "appointment.created" && current.status !== "PENDING") ||
        (type === "appointment.cancelled" && current.status !== "CANCELLED") ||
        (type === "appointment.checked_in" && current.status !== "CHECKED_IN") ||
        (type === "appointment.confirmed" && current.status !== "CONFIRMED") ||
        (type === "appointment.rescheduled" && !["PENDING", "CONFIRMED"].includes(current.status)) ||
        ((type === "appointment.confirmed" || type === "appointment.rescheduled") &&
          Date.parse(current.scheduledStartAt) !== Date.parse(payload.scheduledStartAt!));
      if (!stale && (type === "appointment.cancelled" || type === "appointment.checked_in"))
        effect = { kind: "cancel", appointmentId: payload.appointmentId };
      else if (!stale && current.status === "CONFIRMED" &&
        (type === "appointment.confirmed" || type === "appointment.rescheduled") && payload.scheduledStartAt)
        effect = { kind: "schedule", reminder: { appointmentId: payload.appointmentId,
          patientId: payload.patientId, recipientUserId: payload.recipientUserId,
          scheduledStartAt: payload.scheduledStartAt } };
    }
    const [title, content] = type === "appointment.created" && payload.audience === "reception"
      ? ["Có lịch hẹn mới", "Bệnh nhân vừa đặt lịch khám. Vui lòng kiểm tra và xác nhận lịch."]
      : message(type);
    const { created, notification } = await repository.applyEvent(eventId, stale ? null : {
      recipientUserId: payload.recipientUserId, type, title, message: content,
      payload: { appointmentId: payload.appointmentId, recordId: payload.recordId,
        ...(payload.audience === "reception" && { scheduledStartAt: payload.scheduledStartAt }) }
    }, effect);
    return res.status(created ? 201 : 200).json(ok(created ? (notification ?? { ignored: true, eventId }) : { dedup: true, eventId }));
  });



  return router;
}

export function createDeliveryRetryRouter(
  repository: Pick<NotificationRepository, "retryDelivery">,
  requireEventToken: RequestHandler
) {
  const router = Router();
  router.post("/internal/v1/notifications/:id/retry", requireEventToken, async (req, res) => {
    const delivery = await repository.retryDelivery(String(req.params.id));
    return delivery ? res.json(ok(delivery)) : fail(res, 409, "NOTIFICATION_RETRY_UNAVAILABLE", "No failed delivery can be retried");
  });
  return router;
}
