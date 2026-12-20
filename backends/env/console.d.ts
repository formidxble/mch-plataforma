// Solo para el tsconfig de backends (sin tipos de Node): Apps Script V8 expone `console`.
declare const console: {
  log(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
};
