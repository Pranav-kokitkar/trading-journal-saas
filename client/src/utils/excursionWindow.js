export const buildExcursionHistoricalWindow = (
  entryTime,
  exitTime,
  intervalSeconds,
) => {
  const intervalMs = intervalSeconds * 1000;
  const durationMs = exitTime - entryTime;
  if (
    !Number.isFinite(intervalMs) ||
    intervalMs <= 0 ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  ) {
    return null;
  }
  return {
    windowStart: entryTime,
    windowEnd: exitTime,
    limit: Math.min(1000, Math.ceil(durationMs / intervalMs)),
  };
};
