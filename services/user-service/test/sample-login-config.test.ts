import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSampleLogin } from "../src/modules/auth/sample-login.js";
import { MfaService } from "../src/mfa-service.js";
import { SessionService } from "../src/session-service.js";
import { generateTotpSecret } from "../src/totp.js";
import type { UserRepository } from "../src/repository.js";

vi.mock("node:fs", () => ({ readFileSync: vi.fn() }));

const users = ["admin", "staff1", "staff2", "staff3", "doctor1", "doctor2", "doctor3", "doctor4"].map(name => ({
  email: name + "@hh-demo.test", role: name.replace(/\d$/, "").toUpperCase(), totpSecret: generateTotpSecret(),
}));
const localDatabase = "postgresql://hh_user:" + "a".repeat(64) + "@demo-postgres:5432/user_service_test";
const repository = {} as UserRepository;
const load = () => loadSampleLogin(new MfaService(repository), new SessionService(repository));

describe("desktop login configuration", () => {
  beforeEach(() => {
    vi.stubEnv("HH_SAMPLE_LOGIN", "hh-show-auto");
    vi.stubEnv("DATABASE_SSL", "false");
    vi.stubEnv("SUPABASE_URL", "http://demo-supabase:9999");
    vi.stubEnv("DATABASE_URL", localDatabase);
    vi.mocked(readFileSync).mockReturnValue(JSON.stringify(users));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("keeps the local prompt off until restored, then honors normal two-hour pauses", () => {
    vi.useFakeTimers();
    const policy = load()!;
    vi.advanceTimersByTime(3 * 3600000);
    expect(policy.status()).toEqual({ available: true, requireTotp: false, expiresAt: null });
    expect(policy.setRequired(true).requireTotp).toBe(true);
    expect(policy.setRequired(false).expiresAt).toBe(new Date(Date.now() + 7200000).toISOString());
  });

  it("does not enable automatic login for hosted Auth or unrecognized database targets", () => {
    vi.stubEnv("DATABASE_URL", localDatabase + "?host=outside.invalid");
    expect(load()).toBeUndefined();
    vi.stubEnv("DATABASE_URL", localDatabase);
    vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
    expect(load()).toBeUndefined();
    vi.stubEnv("DATABASE_SSL", "true");
    expect(load()).toBeUndefined();
    expect(readFileSync).not.toHaveBeenCalled();
    vi.stubEnv("HH_SAMPLE_LOGIN", "1");
    expect(load()?.status().requireTotp).toBe(true);
  });

  it("requires an explicit opt-in and the complete set of independent factors", () => {
    vi.stubEnv("HH_SAMPLE_LOGIN", undefined);
    expect(load()).toBeUndefined();
    vi.stubEnv("HH_SAMPLE_LOGIN", "hh-show-auto");
    vi.mocked(readFileSync).mockReturnValueOnce(JSON.stringify(users.slice(1)));
    expect(load()).toBeUndefined();
    vi.mocked(readFileSync).mockReturnValueOnce(JSON.stringify(users.map(u => ({ ...u, totpSecret: users[0]!.totpSecret }))));
    expect(load()).toBeUndefined();
  });
});
