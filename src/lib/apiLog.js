/** Short opaque id for correlating one HTTP attempt in Vercel logs. */
export function requestId() {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * One JSON line per API outcome. Never pass tokens, emails, Apple subjects, or message bodies.
 * @param {{ route: string, status: number, code?: string, ms?: number, requestId?: string, uid?: string }} fields
 */
export function apiLog(fields) {
  const row = {
    route: fields.route,
    status: fields.status,
    ...(fields.code ? { code: fields.code } : {}),
    ...(Number.isFinite(fields.ms) ? { ms: Math.round(fields.ms) } : {}),
    ...(fields.requestId ? { requestId: fields.requestId } : {}),
    ...(fields.uid ? { uid: fields.uid } : {}),
  };
  console.log(JSON.stringify(row));
}
