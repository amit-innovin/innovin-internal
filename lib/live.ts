// Polling intervals for live data. TanStack already pauses polling while the page is hidden and
// refetches when it becomes visible again; later batches spread live(LIVE_MS.presence) into a query.
export const LIVE_MS = { presence: 30_000, tea: 60_000, adminQueue: 30_000 } as const;

export const live = (ms: number) => ({ refetchInterval: ms, refetchIntervalInBackground: false, refetchOnWindowFocus: true }) as const;
