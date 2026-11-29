import type { ApiResult } from "../api/client";
import type { Session } from "../session/session";

export function sessionScopeKey(session: Session): string {
  return JSON.stringify([session.status, session.identity?.id, session.identity?.role, session.sessionId]);
}

interface Snapshot<T> {
  result: ApiResult<T>;
  updatedAt: number;
}

export class SessionReads {
  private readonly snapshots = new Map<string, Snapshot<unknown>>();
  private readonly pending = new Map<string, Promise<ApiResult<unknown>>>();

  peek<T>(key: string): Snapshot<T> | undefined {
    return this.snapshots.get(key) as Snapshot<T> | undefined;
  }

  read<T>(key: string, maxAge: number, force: boolean, fetch: () => Promise<ApiResult<T>>): Promise<ApiResult<T>> {
    const snapshot = this.peek<T>(key);
    if (!force && snapshot && Date.now() - snapshot.updatedAt < maxAge) return Promise.resolve(snapshot.result);
    const existing = this.pending.get(key) as Promise<ApiResult<T>> | undefined;
    if (existing) return existing;
    const request = fetch().then((result) => {
      if (this.pending.get(key) === request) {
        this.snapshots.delete(key);
        if (maxAge && !result.noStore) {
          if (this.snapshots.size >= 100) this.snapshots.delete(this.snapshots.keys().next().value!);
          this.snapshots.set(key, { result, updatedAt: Date.now() });
        }
      }
      return result;
    }).finally(() => {
      if (this.pending.get(key) === request) this.pending.delete(key);
    });
    this.pending.set(key, request);
    return request;
  }

  invalidate(paths: readonly string[]) {
    for (const entries of [this.snapshots, this.pending]) {
      for (const key of entries.keys()) {
        const path = key.split("?", 1)[0];
        if (paths.includes(path)) entries.delete(key);
      }
    }
  }
}
