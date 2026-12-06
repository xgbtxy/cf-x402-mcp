export declare const MAX_SECRET_BYTES: number;
export declare function escapeAsciiJson(o: unknown): string;
export declare function compactStats(stats: unknown): Record<string, unknown> | undefined;
export declare function compactSignal(signal: unknown, defaultStrategy?: string): Record<string, unknown> | null;
export declare function buildSignalsPayload(
  obj: Record<string, unknown>,
  maxBytes?: number,
): {
  payload: string;
  bytes: number;
  count: number;
  total: number;
  sha: string;
  parsed: Record<string, unknown>;
};
