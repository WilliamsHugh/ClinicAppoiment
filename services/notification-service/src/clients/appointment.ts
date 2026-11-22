export function createReminderContextClient(
  appointmentUrl: string,
  requiredInternalToken: (variable: string) => string
) {
  async function reminderContext(id: string): Promise<{ id: string; patientId: string; status: string; scheduledStartAt: string }> {
    const response = await fetch(`${appointmentUrl}/internal/v1/appointments/${encodeURIComponent(id)}/reminder-context`, {
      headers: { "X-Internal-Token": requiredInternalToken("APPOINTMENT_NOTIFICATION_INTERNAL_API_TOKEN") },
      redirect: "error", signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) throw new Error(`Appointment lookup returned ${response.status}`);
    const body = await response.json() as { success?: boolean; data?: { id?: string; patientId?: string;
      status?: string; scheduledStartAt?: string } };
    if (body.success !== true || body.data?.id !== id || !body.data.patientId ||
        !body.data.status || !body.data.scheduledStartAt || !Number.isFinite(Date.parse(body.data.scheduledStartAt)))
      throw new Error("Invalid appointment response");
    return body.data as { id: string; patientId: string; status: string; scheduledStartAt: string };
  }
  return reminderContext;
}
