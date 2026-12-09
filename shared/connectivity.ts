export function connectionUnavailable(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return !status || status === 408 || status >= 500;
}
