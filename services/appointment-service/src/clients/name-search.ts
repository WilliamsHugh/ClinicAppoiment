import { z } from "zod";
import { UpstreamUnavailableError } from "../middleware/errors.js";

const nameMatchPage = z.object({
  success: z.literal(true),
  data: z.object({
    items: z.array(z.object({ id: z.string().uuid() })).max(100),
    total: z.number().int().nonnegative(),
  }),
});

export function createNameSearch(baseUrl: string, path: string, tokenName: string) {
  return async (q: string, requestId?: string): Promise<string[]> => {
    const token = process.env[tokenName];
    if (!token || Buffer.byteLength(token) < 32) throw new UpstreamUnavailableError("Directory credential unavailable");
    const signal = AbortSignal.timeout(4000);
    const matches = new Set<string>();
    const url = new URL(path, baseUrl);
    url.searchParams.set("q", q);
    try {
      for (let page = 1; ; page += 1) {
        url.searchParams.set("page", String(page));
        const response = await fetch(url, {
          headers: { "X-Internal-Token": token, ...(requestId ? { "X-Request-Id": requestId } : {}) },
          redirect: "error",
          signal,
        });
        if (!response.ok) throw new Error("Directory rejected the request");
        const { data } = nameMatchPage.parse(await response.json());
        for (const item of data.items) matches.add(item.id);
        if (page * 100 >= data.total || data.items.length === 0) return [...matches];
      }
    } catch {
      throw new UpstreamUnavailableError("Name search is unavailable");
    }
  };
}
