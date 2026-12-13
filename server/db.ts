/** The few parts of Cloudflare's D1 database that are used here (tests use Node's SQLite behind the same shape). */
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}
export interface Database {
  prepare(sql: string): Statement;
  batch<T>(list: Statement[]): Promise<{ results: T[] }[]>;
}
