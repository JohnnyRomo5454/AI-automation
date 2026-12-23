/** `$` for a Code node run in a test: the node before it gave these same items (the AI nodes are switched off). */
export const before =
  (items: unknown) =>
  (): { all: () => unknown; isExecuted: boolean } => ({ all: () => items, isExecuted: true });
