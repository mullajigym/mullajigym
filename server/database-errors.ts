export function duplicateKey(error: unknown): boolean {
  let current = error as { code?: unknown; cause?: unknown } | undefined;
  for (
    let i = 0;
    current && i < 6;
    i++, current = current.cause as typeof current
  ) {
    if (current.code === "ER_DUP_ENTRY" || current.code === "23505")
      return true;
  }
  return false;
}
