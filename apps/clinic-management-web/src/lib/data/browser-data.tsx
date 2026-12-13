"use client";

import { createContext, useContext, useMemo, useRef, type ReactNode } from "react";
import { createBrowserApiClient } from "../api/client";
import type { Session } from "../session/session";
import { useSession } from "../session/session-context";
import { sessionScopeKey, SessionReads } from "./session-reads";

const ReadsContext = createContext<{ scope: string; reads: SessionReads; isCurrent: () => boolean } | null>(null);

export function BrowserDataProvider({ children }: { children: ReactNode }) {
  const scope = sessionScopeKey(useSession());
  const current = useRef<SessionReads | null>(null);
  const value = useMemo(() => {
    const reads = new SessionReads();
    return { scope, reads, isCurrent: () => current.current === reads };
  }, [scope]);
  current.current = value.reads;
  return <ReadsContext.Provider value={value}>{children}</ReadsContext.Provider>;
}

export function useSessionApiClient(session: Session) {
  const scope = sessionScopeKey(session);
  const context = useContext(ReadsContext);
  const scoped = context?.scope === scope ? context : undefined;
  const current = useRef({ session, scope });
  current.current = { session, scope };
  return useMemo(() => {
    const isCurrent = scoped?.isCurrent ?? (() => current.current.scope === scope);
    return createBrowserApiClient({
      getAccessToken: async () => {
        if (!isCurrent()) return null;
        const token = await current.current.session.getAccessToken();
        return isCurrent() ? token : null;
      },
      handleUnauthorized: async () => {
        if (isCurrent()) await current.current.session.handleUnauthorized?.();
      },
    }, session.status === "authenticated" ? scoped?.reads ?? new SessionReads() : undefined, isCurrent);
  }, [scope, scoped, session.status]);
}
