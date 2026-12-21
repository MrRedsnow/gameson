// Pick only the server types used here. The full ambient Worker definitions
// would override browser DOM types in the client half of this project.
type D1Database = import("@cloudflare/workers-types").D1Database;
type Fetcher = Pick<typeof globalThis, "fetch">;

declare module "cloudflare:workers" {
  export const env: { DB: D1Database };
  export function waitUntil(task: Promise<unknown>): void;
}
