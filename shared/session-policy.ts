export const normalSessionMs = 12 * 60 * 60 * 1000;
export const rememberedSessionMs = 30 * 24 * 60 * 60 * 1000;
export function sessionDuration(rememberDevice: boolean, role: string) {
  return rememberDevice && ["member", "admin", "frontdesk"].includes(role)
    ? rememberedSessionMs
    : normalSessionMs;
}
