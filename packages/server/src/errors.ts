import { t, type MessageKey } from './i18n.js';

/** An error the user can act on: what happened and what to do next. */
export class VibeError extends Error {
  readonly code: string;
  readonly fix: string;
  constructor(code: string, message: string, fix: string) {
    super(message);
    this.code = code;
    this.fix = fix;
  }

  static of(
    code: string,
    key: MessageKey,
    fixKey: MessageKey,
    vars: Record<string, string> = {},
  ): VibeError {
    return new VibeError(code, t(key, vars), t(fixKey, vars));
  }
}
