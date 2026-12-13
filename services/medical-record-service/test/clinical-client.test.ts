import { afterEach, describe, expect, it, vi } from "vitest";
import { createClinicalClients } from "../src/clients/clinical.js";

const urls = {
  appointmentUrl: "http://appointment.test",
  doctorUrl: "http://doctor.test",
  userUrl: "http://user.test"
};
const fixtureToken = "fixture-clinical-token-at-least-32-bytes";
const doctor = { id: "doctor-fixture", userId: "user-fixture", isActive: true };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Medical Record clinical client", () => {
  it("allows a Doctor lookup to complete after the usual four-second dependency timeout", async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), milliseconds);
      return controller.signal;
    });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>((_url, options) => new Promise((resolve, reject) => {
      const response = setTimeout(() => resolve(Response.json({ success: true, data: doctor })), 4_500);
      options?.signal?.addEventListener("abort", () => {
        clearTimeout(response);
        reject(options.signal?.reason);
      }, { once: true });
    })));

    const clients = createClinicalClients(urls, () => fixtureToken);
    const lookup = expect(clients.doctorByUser(doctor.userId)).resolves.toEqual(doctor);
    await vi.advanceTimersByTimeAsync(4_500);
    await lookup;
  });

  it("identifies Doctor dependency failures in service logs and preserves lookup 404s", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError")));
    const clients = createClinicalClients(urls, () => fixtureToken);

    await expect(clients.doctorByUser(doctor.userId)).resolves.toBeNull();
    await expect(clients.doctorByUser(doctor.userId)).rejects.toMatchObject({ name: "DoctorProfileLookupError" });
  });
});
