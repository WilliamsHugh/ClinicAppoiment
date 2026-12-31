"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  ClipboardPlus,
  LayoutGrid,
  List,
  Network,
  RefreshCw,
  ShieldCheck,
  Stethoscope,
  UserRound,
} from "lucide-react";
import { ErrorState, Skeleton } from "../../components/states";
import { Alert, Button } from "../../components/ui";
import { PageHeader } from "../../components/page-header";
import styles from "./health-panel.module.css";
import { ApiClientError } from "../../lib/api/client";
import { useSessionApiClient } from "../../lib/data/browser-data";
import { freshness } from "../../lib/data/freshness";
import { useVisibleRefresh } from "../../lib/data/refresh";
import { useSession } from "../../lib/session/session-context";
import {
  canViewSystemHealth,
  formatClientCheckedAt,
  getSystemServiceHealth,
  getSystemServiceStatus,
  loadSystemHealth,
  summarizeServices,
  SYSTEM_SERVICES,
  type SystemHealth,
} from "./health";
import { ServiceStatusBadge } from "./service-status-badge";

const serviceIcons = {
  "api-gateway": Network,
  users: UserRound,
  doctors: Stethoscope,
  appointments: CalendarClock,
  medicalRecords: ClipboardPlus,
  notifications: BellRing,
};
export function HealthPanel() {
  const [grid, setGrid] = useState(false);
  const session = useSession();
  const client = useSessionApiClient(session);
  const allowed = canViewSystemHealth(session);
  const snapshot = allowed ? client.cached<SystemHealth>("/api/v1/system/health") : undefined;
  const [health, setHealth] = useState<SystemHealth | null>(() => snapshot?.result.data ?? null);
  const [loading, setLoading] = useState(!snapshot);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(() =>
    snapshot ? new Date(snapshot.updatedAt) : null,
  );
  const running = useRef(false);

  const refresh = useCallback(
    async (force = true) => {
      if (!allowed || running.current) return;
      const cached = client.cached<SystemHealth>("/api/v1/system/health");
      if (!force && cached && Date.now() - cached.updatedAt < freshness.health) {
        setHealth(cached.result.data);
        setLastChecked(new Date(cached.updatedAt));
        setLoading(false);
        return;
      }
      running.current = true;
      setIsRefreshing(true);
      setError(null);
      try {
        const result = await loadSystemHealth(client, session, force);
        setHealth(result.data);
        setLastChecked(
          new Date(client.cached<SystemHealth>("/api/v1/system/health")?.updatedAt ?? Date.now()),
        );
      } catch (caught) {
        setError(
          caught instanceof ApiClientError
            ? caught
            : new ApiClientError(
                caught instanceof Error ? caught.message : "Không thể tải sức khỏe hệ thống.",
                0,
                "UNKNOWN_ERROR",
              ),
        );
      } finally {
        running.current = false;
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [client, allowed, session],
  );

  useEffect(() => {
    void refresh(false);
  }, [refresh]);
  useVisibleRefresh({
    enabled: allowed,
    maxAge: freshness.health,
    interval: freshness.healthInterval,
    lastSuccess: () => lastChecked?.getTime() ?? 0,
    refresh,
  });

  const busy = loading || isRefreshing;
  const pageHeader = (
    <PageHeader
      pathname="/health"
      subtitle=""
      actions={
        allowed && (
          <Button onClick={() => void refresh()} loading={busy} aria-label="Kiểm tra lại tình trạng hệ thống">
            {!busy && <RefreshCw size={18} aria-hidden />}
            {busy ? "Đang kiểm tra…" : "Kiểm tra lại"}
          </Button>
        )
      }
    />
  );

  if (!allowed && session.status !== "loading") {
    return <ErrorState message="Trang này chỉ dành cho quản trị viên đã đăng nhập." />;
  }
  if (error && !health) {
    return (
      <section className="page-stack">
        {pageHeader}
        <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void refresh()} />
      </section>
    );
  }

  const rows = SYSTEM_SERVICES.map(({ key, shortName, name: title, description }) => {
    const Icon = serviceIcons[key];
    const service = getSystemServiceHealth(health, key);
    const version = typeof service === "object" && service?.version;
    const status = getSystemServiceStatus(health, key);
    return {
      key,
      description,
      name: (
        <div className={styles.name}>
          <span className={styles.tile}>
            <Icon size={20} aria-hidden />
          </span>
          <div>
            <strong>{title}</strong>
            <small>{shortName}</small>
            {typeof version === "string" && version && <small>Phiên bản {version}</small>}
          </div>
        </div>
      ),
      badge: health ? <ServiceStatusBadge rawStatus={status} /> : <Skeleton height={26} width={156} />,
    };
  });
  const { count, healthy } = summarizeServices(health);
  const StatusIcon = healthy ? ShieldCheck : AlertTriangle;
  const summary = healthy
    ? "Tất cả dịch vụ hoạt động bình thường"
    : count < rows.length
      ? `${rows.length - count} dịch vụ cần kiểm tra`
      : "Cần kiểm tra trạng thái tổng hợp";

  return (
    <section className="page-stack">
      {pageHeader}
      {error && (
        <Alert variant="warning" title="Không thể cập nhật trạng thái">
          Đang hiển thị kết quả trước đó. Vui lòng kiểm tra lại.
        </Alert>
      )}
      <div className={styles.panel} aria-busy={busy}>
        <div className={styles.summary}>
          <div className={styles.name} aria-live="polite">
            {health ? (
              <>
                <span className={healthy ? styles.good : styles.warning}>
                  <StatusIcon size={24} aria-hidden />
                </span>
                <div>
                  <h2>{summary}</h2>
                  <small>
                    {count}/{rows.length} dịch vụ ổn định · Nhận kết quả lúc{" "}
                    {formatClientCheckedAt(lastChecked)}
                  </small>
                </div>
              </>
            ) : (
              <h2>Đang kiểm tra dịch vụ…</h2>
            )}
          </div>
          <div className={styles.switcher} role="group" aria-label="Kiểu hiển thị">
            <button aria-pressed={!grid} onClick={() => setGrid(false)}>
              <List size={18} aria-hidden />
              Danh sách
            </button>
            <button aria-pressed={grid} onClick={() => setGrid(true)}>
              <LayoutGrid size={18} aria-hidden />
              Lưới
            </button>
          </div>
        </div>
        {grid ? (
          <div className={styles.grid} role="group" aria-label="Hạ tầng hệ thống">
            {rows.map((row) => (
              <article key={row.key}>
                {row.name}
                <p>{row.description}</p>
                {row.badge}
              </article>
            ))}
          </div>
        ) : (
          <table className={styles.list} aria-label="Hạ tầng hệ thống">
            <thead>
              <tr>
                <th scope="col">Dịch vụ</th>
                <th scope="col">Chức năng</th>
                <th scope="col">Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row">{row.name}</th>
                  <td>{row.description}</td>
                  <td>{row.badge}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
