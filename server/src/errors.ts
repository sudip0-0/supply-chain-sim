/**
 * Central error surface: convert thrown values into user-facing messages.
 * Server handlers should never leak raw stack traces or "Cannot read
 * properties of undefined" to clients.
 */

const KNOWN_FRIENDLY: { test: RegExp; message: string }[] = [
  { test: /out of date/i, message: 'This tab is out of date — refresh the page and try again.' },
  { test: /host/i, message: 'Only the host can do that.' },
  { test: /room not found/i, message: 'Room not found — check the code.' },
  { test: /already started/i, message: 'That game has already started.' },
  { test: /already submitted/i, message: 'You already submitted an order this week.' },
  { test: /not in a room/i, message: 'You are not in a room.' },
  { test: /not open/i, message: 'That seat is not available.' },
  { test: /already taken/i, message: 'That seat is already taken.' },
  { test: /paused/i, message: 'The game is paused right now.' },
  { test: /lobby/i, message: 'That can only be changed in the lobby.' },
  { test: /invalid order/i, message: 'That order is not valid.' },
  { test: /role/i, message: 'That role cannot be used here.' },
  { test: /too many rooms/i, message: 'Too many rooms from this browser — close some first.' },
]

/** Map an unknown error to a friendly message, falling back when unknown. */
export function toUserMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    for (const known of KNOWN_FRIENDLY) {
      if (known.test.test(err.message)) return known.message
    }
    return fallback
  }
  return fallback
}
