import type { AppointmentOccupancy } from "../../dependencies.js";
import { ApiError } from "../../middleware/errors.js";
import type { DoctorSchedule, DoctorTimeOff, Slot } from "../../models.js";
import { parseClock, validExactSlot } from "../../slots.js";
export function validateSchedule(value: { startTime: string; endTime: string; slotDurationMinutes: number }) {
  const start = parseClock(value.startTime), end = parseClock(value.endTime);
  if (start === null || end === null || end <= start || end - start < value.slotDurationMinutes) {
    throw new ApiError(422, "SCHEDULE_INVALID", "Schedule must contain at least one complete daytime slot");
  }
}

export function validateTimeOff(value: { startAt: string; endAt: string }) {
  if (Date.parse(value.endAt) <= Date.parse(value.startAt)) {
    throw new ApiError(422, "TIME_OFF_INVALID", "Time off end must be after start");
  }
}

export function createSchedulePolicy(appointments: AppointmentOccupancy | null) {
  async function occupied(doctorId: string, from: string, to?: string, requestId?: string): Promise<Slot[]> {
    if (!appointments) throw new ApiError(503, "APPOINTMENT_AVAILABILITY_UNAVAILABLE", "Appointment occupancy check is not configured");
    return appointments.occupied(doctorId, from, to, requestId);
  }

  async function protectExistingAppointments(doctorId: string, schedules: DoctorSchedule[], timeOffs: DoctorTimeOff[], requestId: string) {
    const now = new Date();
    const booked = await occupied(doctorId, now.toISOString(), undefined, requestId);
    const invalid = booked.filter((slot) => !validExactSlot(slot.startAt, slot.endAt, schedules, timeOffs, now));
    if (invalid.length) throw new ApiError(409, "SCHEDULE_CONFLICT_WITH_APPOINTMENTS",
      "Schedule change would invalidate existing appointments", [{ count: invalid.length, conflictingAppointmentCount: invalid.length, affectedAppointmentsCount: invalid.length }]);
  }

  return { occupied, protectExistingAppointments };
}
export type SchedulePolicy = ReturnType<typeof createSchedulePolicy>;
