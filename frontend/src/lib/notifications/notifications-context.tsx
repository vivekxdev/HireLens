"use client";

import * as React from "react";
import { notificationsApi } from "@/lib/api/services";

interface NotificationsContextValue {
  unreadCount: number;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  refreshUnreadCount: () => Promise<void>;
}

const DEFAULT_VALUE: NotificationsContextValue = {
  unreadCount: 0,
  setUnreadCount: () => undefined,
  refreshUnreadCount: async () => undefined,
};

const NotificationsContext =
  React.createContext<NotificationsContextValue>(DEFAULT_VALUE);

const REFRESH_INTERVAL_MS = 60_000;
const FOCUS_THROTTLE_MS = 15_000;

export function NotificationsProvider({
  enabled = true,
  children,
}: {
  enabled?: boolean;
  children: React.ReactNode;
}) {
  const [unreadCount, setUnreadCount] = React.useState(0);
  const lastFetchedAtRef = React.useRef<number>(0);

  const refreshUnreadCount = React.useCallback(async () => {
    if (!enabled) return;
    if (typeof notificationsApi?.unreadCount !== "function") return;
    lastFetchedAtRef.current = Date.now();
    try {
      const res = await notificationsApi.unreadCount();
      if (res && typeof res.unread_count === "number") {
        setUnreadCount(Math.max(0, res.unread_count));
      }
    } catch {
      // Never break the application shell if unread-count polling fails.
    }
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled) {
      setUnreadCount(0);
      lastFetchedAtRef.current = 0;
      return;
    }
    if (typeof notificationsApi?.unreadCount !== "function") return;

    const controller = new AbortController();
    lastFetchedAtRef.current = Date.now();
    notificationsApi
      .unreadCount(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res && typeof res.unread_count === "number") {
          setUnreadCount(Math.max(0, res.unread_count));
        }
      })
      .catch(() => {
        // Silent failure: keep existing count without breaking the shell.
      });

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshUnreadCount();
      }
    }, REFRESH_INTERVAL_MS);

    function handleFocus() {
      // Prevent redundant unread-count requests on rapid Alt-Tab / focus switches.
      if (Date.now() - lastFetchedAtRef.current < FOCUS_THROTTLE_MS) return;
      void refreshUnreadCount();
    }
    window.addEventListener("focus", handleFocus);

    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, [enabled, refreshUnreadCount]);

  const value = React.useMemo<NotificationsContextValue>(
    () => ({ unreadCount, setUnreadCount, refreshUnreadCount }),
    [unreadCount, refreshUnreadCount]
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications(): NotificationsContextValue {
  return React.useContext(NotificationsContext);
}
