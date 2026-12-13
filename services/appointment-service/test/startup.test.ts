import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { dispatchBatch, listen, workerCreated, store } = vi.hoisted(() => ({
  dispatchBatch: vi.fn<() => Promise<void>>(),
  listen: vi.fn(),
  workerCreated: vi.fn(),
  store: {}
}));
vi.mock("../src/runtime.js", () => ({ app: { listen }, store }));
vi.mock("../src/outbox-worker.js", () => ({
  AppointmentOutboxWorker: class {
    constructor(...args: unknown[]) { workerCreated(...args); }
    dispatchBatch = dispatchBatch;
  }
}));
import { startAppointmentService } from "../src/startup.js";

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  dispatchBatch.mockResolvedValue(undefined);
  vi.stubEnv("APPOINTMENT_SERVICE_PORT", "4303");
  vi.stubEnv("HOST", "127.0.0.1");
  vi.stubEnv("USER_SERVICE_URL", "http://user.test");
  vi.stubEnv("NOTIFICATION_SERVICE_URL", "http://notification.test");
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it("starts the outbox immediately, polls at the configured interval, and binds the listener", async () => {
  vi.stubEnv("APPOINTMENT_OUTBOX_POLL_MS", "2500");
  startAppointmentService();
  expect(workerCreated).toHaveBeenCalledWith(store, "http://user.test", "http://notification.test");
  expect(listen).toHaveBeenCalledWith(4303, "127.0.0.1", expect.any(Function));
  expect(dispatchBatch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2499);
  expect(dispatchBatch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(dispatchBatch).toHaveBeenCalledTimes(2);
});

it.each([["20", 1000], ["invalid", 5000]])("retains polling bounds for %s", async (value, interval) => {
  vi.stubEnv("APPOINTMENT_OUTBOX_POLL_MS", value);
  startAppointmentService();
  await vi.advanceTimersByTimeAsync(interval - 1);
  expect(dispatchBatch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(dispatchBatch).toHaveBeenCalledTimes(2);
});
