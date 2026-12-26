/** `error` should fail a build. `warning` deserves a look. */
export type Level = 'error' | 'warning';

export interface Issue {
  rule: string;
  level: Level;
  /** Where it is, such as `tool search` or `tool search > query`. */
  target: string;
  message: string;
}
