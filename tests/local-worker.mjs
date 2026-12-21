import { Miniflare } from "miniflare";

// Test Workers use private, temporary storage and never fetch remote CF metadata.
export function createLocalWorker({ script, binding, exportName, databaseId }) {
  const name = "gameson-test";
  return new Miniflare({
    host: "127.0.0.1",
    cf: false,
    logRequests: false,
    enableDevRegistry: false,
    telemetry: { enabled: false },
    workers: [{
      config: {
        name,
        compatibilityDate: "2026-05-15",
        compatibilityFlags: ["nodejs_compat"],
        manifest: {
          mainModule: "worker.mjs",
          modules: { "worker.mjs": { type: "esm", contents: script } },
        },
        env: {
          ...(databaseId ? { DB: { type: "d1", id: databaseId } } : {}),
          [binding]: { type: "durable-object", worker: name, exportName },
        },
        exports: { [exportName]: { type: "durable-object", storage: "sqlite" } },
      },
    }],
  });
}
