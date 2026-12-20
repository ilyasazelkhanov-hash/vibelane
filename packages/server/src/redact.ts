// Terminal colour codes start with the ESC control character; matching it is the point.
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

const SECRET_LIKE = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g,
  /sk-(?:proj-)?[A-Za-z0-9_-]{20,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /AIza[0-9A-Za-z_-]{35}/g,
  /xox[abposr]-[A-Za-z0-9-]{10,}/g,
  /(?:sk|rk)_live_[A-Za-z0-9]{10,}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

/** Hides anything that looks like a credential before text leaves the server. */
export function redact(text: string): string {
  let out = text;
  for (const re of SECRET_LIKE) out = out.replace(re, (m) => `${m.slice(0, 4)}…[скрыто/redacted]`);
  return out;
}

/** Keeps the last lines of command output, within a character budget. */
export function tail(text: string, maxLines = 40, maxChars = 3000): string {
  const clean = redact(stripAnsi(text)).replace(/\r\n/g, '\n').trimEnd();
  const lines = clean.split('\n');
  let out = lines.slice(-maxLines).join('\n');
  if (out.length > maxChars) out = `…${out.slice(-maxChars)}`;
  else if (lines.length > maxLines) out = `…\n${out}`;
  return out;
}
