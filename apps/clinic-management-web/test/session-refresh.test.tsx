// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiClient } from "../src/lib/api/client";
import { freshness } from "../src/lib/data/freshness";
import { useVisibleRefresh } from "../src/lib/data/refresh";
import { SessionReads } from "../src/lib/data/session-reads";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function envelope(data: unknown, headers?: HeadersInit) {
  return new Response(JSON.stringify({ success: true, data }), { status: 200, headers });
}

function makeClient(fetcher: typeof fetch, reads = new SessionReads(), isCurrentSession?: () => boolean) {
  return new ApiClient({ baseUrl: "http://gateway.test", session: { getAccessToken: async () => "fixture-token" }, fetcher, reads, isCurrentSession });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Session cache policy", () => {
  it("coalesces identical catalog queries, refreshes after five minutes and isolates sessions", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => envelope({ items: [] }));
    const reads = new SessionReads();
    const first = makeClient(fetcher, reads);
    const second = makeClient(fetcher, reads);
    const path = "/api/v1/specialties";

    await Promise.all([first.get(path, { query: { limit: 100, page: 1 } }), second.get(path, { query: { page: 1, limit: 100 } })]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await makeClient(fetcher).get(path, { query: { page: 1, limit: 100 } });
    expect(fetcher).toHaveBeenCalledTimes(2);
    now.mockReturnValue(1_000_000 + freshness.catalog);
    await first.get(path, { query: { limit: 100, page: 1 } });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("keeps sensitive GETs and no-store responses out of the reusable cache", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => envelope({ items: [] }));
    const client = makeClient(fetcher);
    const privatePath = "/api/v1/medical-records";
    await client.get(privatePath);
    await client.get(privatePath);
    expect(client.cached(privatePath)).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockImplementation(async () => envelope({ status: "ok" }, { "Cache-Control": "private, no-store" }));
    await client.get("/api/v1/system/health");
    await client.get("/api/v1/system/health");
    expect(client.cached("/api/v1/system/health")).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("reuses appointment summaries across clinical verification and invalidates them after a booking change", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => envelope({ items: [] }));
    const client = makeClient(fetcher);
    const path = "/api/v1/appointments";
    const summary = { view: "summary", page: 1, from: "2026-11-01T17:00:00.000Z" };
    const otherPage = { ...summary, page: 2 };
    const detail = { ...summary, view: "detail" };

    await client.get(path, { query: summary });
    expect(client.cached(path, summary)).toBeDefined();
    expect(client.cached(path, otherPage)).toBeUndefined();
    await client.post("/api/v1/medical-records/access-grants", { body: {} });
    await client.get(path, { query: summary });
    expect(fetcher).toHaveBeenCalledTimes(2);

    await client.get(path, { query: detail });
    await client.get(path, { query: detail });
    expect(client.cached(path, detail)).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(4);

    await client.patch(`${path}/appointment/check-in`, { body: {} });
    expect(client.cached(path, summary)).toBeUndefined();
    await client.get(path, { query: summary });
    expect(fetcher).toHaveBeenCalledTimes(6);
  });

  it("invalidates affected queries after writes and prevents a late pre-write response from repopulating them", async () => {
    let resolveOld!: (result: Response) => void;
    const old = new Promise<Response>((resolve) => { resolveOld = resolve; });
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => old)
      .mockImplementationOnce(async () => envelope({ id: "spec", name: "Updated" }))
      .mockImplementationOnce(async () => envelope({ items: ["new"] }));
    const client = makeClient(fetcher);
    const path = "/api/v1/specialties";
    const staleRequest = client.get(path);
    await client.patch(`${path}/spec`, { body: { name: "Updated" } });
    await client.get(path);
    resolveOld(envelope({ items: ["old"] }));
    await staleRequest;
    expect((await client.get(path)).data).toEqual({ items: ["new"] });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("ignores cached values and in-flight responses belonging to a retired scope", async () => {
    let active = true;
    let resolveOld!: (result: Response) => void;
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(async () => envelope({ status: "ok" }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveOld = resolve; }));
    const client = makeClient(fetcher, new SessionReads(), () => active);
    const path = "/api/v1/system/health";
    await client.get(path);
    const staleRequest = client.get(path, { forceRefresh: true });
    await Promise.resolve();
    active = false;
    expect(client.cached(path)).toBeUndefined();
    await expect(client.get(path)).rejects.toMatchObject({ code: "REQUEST_ABORTED" });
    resolveOld(envelope({ status: "down" }));
    await expect(staleRequest).rejects.toMatchObject({ code: "REQUEST_ABORTED" });
  });
});

describe("Visible refresh", () => {
  it("pauses when hidden, offline or locked and refreshes once on return", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 29) });
    let updatedAt = Date.now();
    let hidden = false;
    let online = true;
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    const refresh = vi.fn(async () => { updatedAt = Date.now(); });
    const host = document.createElement("div");
    const root = createRoot(host);
    function Panel({ active }: { active: boolean }) {
      useVisibleRefresh({ enabled: active, maxAge: freshness.queue, interval: freshness.queue, lastSuccess: () => updatedAt, refresh });
      return null;
    }
    try {
      await act(async () => root.render(<Panel active />));
      await act(async () => vi.advanceTimersByTimeAsync(freshness.queue));
      expect(refresh).toHaveBeenCalledTimes(1);
      hidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await act(async () => vi.advanceTimersByTimeAsync(freshness.queue * 3));
      expect(refresh).toHaveBeenCalledTimes(1);
      hidden = false;
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(refresh).toHaveBeenCalledTimes(2);
      online = false;
      window.dispatchEvent(new Event("offline"));
      await act(async () => vi.advanceTimersByTimeAsync(freshness.queue));
      expect(refresh).toHaveBeenCalledTimes(2);
      await act(async () => root.render(<Panel active={false} />));
      online = true;
      window.dispatchEvent(new Event("online"));
      await act(async () => vi.advanceTimersByTimeAsync(freshness.queue));
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
    }
  });
});
