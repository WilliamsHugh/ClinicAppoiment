"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiClientError } from "../../lib/api/client";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { freshness } from "../../lib/data/freshness";
import { useVisibleRefresh } from "../../lib/data/refresh";
import { sessionScopeKey } from "../../lib/data/session-reads";
import type { Session } from "../../lib/session/session";
import { useSession } from "../../lib/session/session-context";

export interface NotificationContextValue {
  unreadCount: number | null;
  unreadRevision?: number;
  isLoading: boolean;
  loading?: boolean;
  error?: string | null;
  refreshUnreadCount: () => Promise<void>;
  setUnreadCount: (countOrUpdater: number | null | ((prev: number | null) => number | null)) => void;
  decrementUnreadCount: (by?: number) => void;
  markAllReadSuccess?: () => void;
  markAsRead?: (id: string) => Promise<void>;
  markAllAsRead?: (ids?: string[]) => Promise<void>;
}

export type NotificationContextType = NotificationContextValue;

const defaultContextValue: NotificationContextValue = {
  unreadCount: null,
  isLoading: false,
  loading: false,
  error: null,
  refreshUnreadCount: async () => {},
  setUnreadCount: () => {},
  decrementUnreadCount: () => {},
  markAllReadSuccess: () => {},
  markAsRead: async () => {},
  markAllAsRead: async () => {},
};

export const NotificationContext = createContext<NotificationContextValue>(defaultContextValue);

interface NotificationProviderProps {
  children: ReactNode;
  initialUnreadCount?: number | null;
}

export function NotificationProvider(props: NotificationProviderProps) {
  const session = useSession();
  // Keep the sign-in form mounted while a guest's password or TOTP request is pending.
  const scope = session.identity ? sessionScopeKey(session) : "guest";
  return <SessionNotifications key={scope} session={session} {...props} />;
}

function SessionNotifications({ children, initialUnreadCount, session }: NotificationProviderProps & { session: Session }) {
  const [unreadCount, setUnreadCountState] = useState<number | null>(
    typeof initialUnreadCount !== "undefined" ? initialUnreadCount : null
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const client = useSessionApiClient(session);
  const count = useRef(unreadCount);
  const [unreadRevision, setUnreadRevision] = useState(0);
  const version = useRef(0);
  const lastSuccess = useRef(0);
  const pending = useRef<Promise<void> | null>(null);
  const supportsCount = useRef(true);

  const setUnreadCount = useCallback<NotificationContextValue["setUnreadCount"]>((value) => {
    version.current += 1;
    const next = typeof value === "function" ? value(count.current) : value;
    count.current = next === null ? null : Math.max(0, next);
    setUnreadCountState(count.current);
  }, []);

  const refreshUnreadCount = useCallback(() => {
    if (session.status !== "authenticated") return Promise.resolve();
    if (pending.current) return pending.current;
    const requestVersion = version.current;

    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        let total: number | undefined;
        if (supportsCount.current) {
          try {
            const result = await client.get<{ unreadCount: number }>("/api/v1/notifications/unread-count");
            total = result.data?.unreadCount;
          } catch (caught) {
            if (!(caught instanceof ApiClientError) || caught.status !== 404) throw caught;
            supportsCount.current = false;
          }
        }
        if (!supportsCount.current) {
          const result = await client.get<{ total?: number }>("/api/v1/notifications", { query: { status: "UNREAD", limit: 1 } });
          total = result.data?.total;
        }
        if (version.current !== requestVersion) return;
        if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) {
          throw new Error("Máy chủ chưa trả số lượng thông báo hợp lệ.");
        }
        lastSuccess.current = Date.now();
        if (count.current !== null && count.current !== total) setUnreadRevision((value) => value + 1);
        setUnreadCount(total);
      } catch (caught) {
        if (version.current === requestVersion) {
          setError(caught instanceof Error ? caught.message : "Không thể lấy số lượng thông báo chưa đọc.");
        }
      } finally {
        setIsLoading(false);
      }
    };
    const request = load().finally(() => { if (pending.current === request) pending.current = null; });
    pending.current = request;
    return request;
  }, [client, session.status, setUnreadCount]);

  useEffect(() => {
    if (session.status === "authenticated" && !document.hidden && navigator.onLine !== false) void refreshUnreadCount();
    return () => { version.current += 1; pending.current = null; };
  }, [session.status, refreshUnreadCount]);

  useVisibleRefresh({
    enabled: session.status === "authenticated",
    maxAge: freshness.unread,
    interval: freshness.unread,
    lastSuccess: () => lastSuccess.current,
    refresh: refreshUnreadCount,
  });

  const decrementUnreadCount = useCallback((by: number = 1) => {
    setUnreadCount((previous) => previous === null ? null : previous - by);
  }, [setUnreadCount]);

  const markAllReadSuccess = useCallback(() => setUnreadCount(0), [setUnreadCount]);

  const markAsRead = useCallback(
    async (id: string) => {
      await client.patch(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
        body: {},
      });
      decrementUnreadCount(1);
    },
    [client, decrementUnreadCount]
  );

  const markAllAsRead = useCallback(
    async (ids?: string[]) => {
      if (ids && ids.length > 0) {
        await Promise.all(
          ids.map((id) =>
            client.patch(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
              body: {},
            })
          )
        );
        decrementUnreadCount(ids.length);
      } else {
        setUnreadCount(0);
      }
    },
    [client, decrementUnreadCount, setUnreadCount]
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      unreadCount: session.status === "authenticated" ? unreadCount : null,
      unreadRevision,
      isLoading,
      loading: isLoading,
      error,
      refreshUnreadCount,
      setUnreadCount,
      decrementUnreadCount,
      markAllReadSuccess,
      markAsRead,
      markAllAsRead,
    }),
    [
      unreadCount,
      unreadRevision,
      isLoading,
      error,
      refreshUnreadCount,
      setUnreadCount,
      decrementUnreadCount,
      markAllReadSuccess,
      markAsRead,
      markAllAsRead,
      session.status,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const context = useContext(NotificationContext);
  return context ?? defaultContextValue;
}
