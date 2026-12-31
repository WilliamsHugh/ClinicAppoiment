import { z } from "zod";

const rosterSchema = z.object({
  success: z.literal(true),
  data: z.object({
    specialtyId: z.string().uuid(),
    active: z.boolean(),
    doctors: z.array(z.object({ id: z.string().uuid(), isActive: z.boolean() })),
  }),
});

export async function receptionRoster(query: { specialtyId: string } | { doctorId: string }) {
  const token = process.env.DOCTOR_USER_INTERNAL_API_TOKEN;
  if (!token || Buffer.byteLength(token) < 32) throw new Error("Doctor credential unavailable");
  const url = new URL("/internal/v1/doctors/reception", process.env.DOCTOR_SERVICE_URL ?? "http://localhost:3002");
  url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, {
    headers: { "X-Internal-Token": token }, redirect: "error", signal: AbortSignal.timeout(3000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Roster unavailable");
  const { data } = rosterSchema.parse(await response.json());
  if ("specialtyId" in query ? query.specialtyId !== data.specialtyId : !data.doctors.some(d => d.id === query.doctorId))
    throw new Error("Roster mismatch");
  return data;
}

// Both queue visibility and notification delivery use the same active roster.
export function receptionRouting(staff: Array<{ id: string; doctorIds: string[] }>) {
  const owners = new Map(staff.flatMap(person => person.doctorIds.map(id => [id, person.id] as const)));
  const shared = staff.map(person => person.id);
  return {
    recipients(doctorId: string) {
      const owner = owners.get(doctorId);
      return owner ? [owner] : shared;
    },
    doctorsFor(staffId: string, doctors: Array<{ id: string }>) {
      if (!shared.includes(staffId)) return [];
      return doctors.filter(d => (owners.get(d.id) ?? staffId) === staffId).map(d => d.id);
    },
  };
}
