import { useCallback, useEffect, useState } from "react";
import { verifyEmulatorConnection } from "./emulatorGuard";
import type { EmulatorCheck } from "./emulatorGuard";
import { clearEmulatorData } from "./emulatorAccounts";
import { seedEmulator } from "./seedRunner";
import { runDatabaseChecks } from "./databaseChecks";
import { runSyncChecks } from "./syncChecks";

/** DEVELOPMENT ONLY. Served at /seed.html by the Vite dev server; not part of the production build. */
export default function SeedPage() {
  const [checks, setChecks] = useState<EmulatorCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const appendLog = useCallback((line: string) => setLog((lines) => [...lines, line]), []);

  const refreshChecks = useCallback(async () => {
    setChecks(await verifyEmulatorConnection());
  }, []);

  useEffect(() => {
    let cancelled = false;
    verifyEmulatorConnection().then((result) => {
      if (!cancelled) setChecks(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const ready = checks !== null && checks.every((check) => check.ok);

  async function run(label: string, action: () => Promise<string>) {
    setBusy(true);
    appendLog(`--- ${label} ---`);
    try {
      appendLog(await action());
    } catch (error) {
      appendLog(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
      await refreshChecks();
    }
  }

  const seed = () =>
    run("Seed synthetic data", async () => {
      const summary = await seedEmulator(appendLog);
      return `Seeded ${summary.users} users, ${summary.groups} groups, ${summary.tasks} tasks.`;
    });

  const summarize = (results: { status: string }[]) => {
    const count = (status: string) => results.filter((result) => result.status === status).length;
    return `${count("pass")} passed, ${count("fail")} failed, ${count("skip")} skipped.`;
  };

  const check = () => run("Database checks", async () => summarize(await runDatabaseChecks(appendLog)));

  const syncCheck = () =>
    run("Sync and presence checks", async () => summarize(await runSyncChecks(appendLog)));

  const clear = () => {
    if (!window.confirm("Delete all Firestore documents and Auth accounts in the emulators?")) return;
    void run("Clear emulator data", async () => {
      await clearEmulatorData();
      return "Emulator data cleared.";
    });
  };

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: 24, maxWidth: 900 }}>
      <h1>Emulator seed and database checks</h1>
      <p>Development only. Every action is blocked unless all connection checks pass.</p>

      <h2>Connection</h2>
      {checks === null ? (
        <p>Checking emulators…</p>
      ) : (
        <ul>
          {checks.map((item) => (
            <li key={item.label}>
              <strong>{item.ok ? "OK" : "FAIL"}</strong> {item.label} ({item.detail})
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={() => void refreshChecks()} disabled={busy}>
        Re-check connection
      </button>

      <h2>Actions</h2>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={() => void seed()} disabled={!ready || busy}>
          Seed synthetic data
        </button>
        <button type="button" onClick={() => void check()} disabled={!ready || busy}>
          Run database checks
        </button>
        <button type="button" onClick={() => void syncCheck()} disabled={!ready || busy}>
          Run sync and presence checks
        </button>
        <button type="button" onClick={clear} disabled={!ready || busy}>
          Clear emulator data
        </button>
      </div>

      <h2>Log</h2>
      <pre style={{ background: "#f4f4f4", padding: 12, whiteSpace: "pre-wrap", minHeight: 120 }}>
        {log.join("\n")}
      </pre>
    </main>
  );
}
