const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A lesson id is a booking uuid; anything else is a dead link, not a loading state. */
export function isLessonId(value: string | undefined): value is string {
  return !!value && UUID_RE.test(value);
}
