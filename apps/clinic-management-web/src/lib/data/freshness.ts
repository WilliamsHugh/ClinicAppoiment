export const freshness = {
  queue: 30_000,
  appointments: 60_000,
  slots: 15_000,
  catalog: 5 * 60_000,
  schedules: 120_000,
  unread: 60_000,
  health: 60_000,
  healthInterval: 120_000,
} as const;
