"use client";

import { useEffect, useRef } from "react";

export function useVisibleRefresh({
  enabled, query, maxAge, interval, lastSuccess, refresh,
}: {
  enabled: boolean;
  query?: string;
  maxAge: number;
  interval?: number;
  lastSuccess: () => number;
  refresh: () => void | Promise<void>;
}) {
  const handlers = useRef({ lastSuccess, refresh });
  handlers.current = { lastSuccess, refresh };
  const attempt = useRef({ query, time: 0 });
  if (attempt.current.query !== query) attempt.current = { query, time: 0 };

  useEffect(() => {
    if (!enabled) return;
    const available = () => !document.hidden && navigator.onLine !== false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let running = false;

    async function check(age: number) {
      if (stopped || running || !available()) return;
      const last = Math.max(attempt.current.time, handlers.current.lastSuccess());
      if (Date.now() - last < age) return;
      attempt.current.time = Date.now();
      running = true;
      try {
        await handlers.current.refresh();
      } finally {
        running = false;
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (stopped || !interval || !available()) return;
      const last = Math.max(attempt.current.time, handlers.current.lastSuccess());
      const delay = last && !running ? Math.max(1, interval - (Date.now() - last)) : interval;
      timer = setTimeout(async () => {
        await check(interval);
        schedule();
      }, delay);
    }

    function onVisibility() {
      clearTimeout(timer);
      if (available()) void check(maxAge).finally(schedule);
    }

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    window.addEventListener("online", onVisibility);
    window.addEventListener("offline", onVisibility);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
      window.removeEventListener("online", onVisibility);
      window.removeEventListener("offline", onVisibility);
    };
  }, [enabled, query, maxAge, interval]);
}

export function formatUpdatedTime(time: number): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh", timeStyle: "short",
  }).format(time);
}
