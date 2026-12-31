/**
 * One-command dev session: takes over a leftover stack, brings the dev stack up
 * with file-watching, and tears it down on exit.
 */
import { spawn, type ChildProcess } from "child_process";
import { readFileSync } from "fs";
import { join, resolve } from "path";
import {
  DEV_PROJECT_NAME,
  assertPortAvailable,
  clearStaleComposeLock,
  parseComposeLockPid,
  pruneDanglingAnonymousVolumes,
  runCompose,
} from "./dev-utils";

const REPO_ROOT = resolve(__dirname, "..", "..");
const COMPOSE_FILE = join(REPO_ROOT, "docker-compose.dev.yml");

// Loads KEY=VALUE pairs from an env file into process.env without clobbering
// anything already set in the real environment.
function loadEnvFile(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(path, "utf-8");
  } catch {
    return;
  }

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

// Bring the stack up detached so its container logs don't flood the terminal.
async function composeUp(): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { code, output } = await runCompose(
      // --build picks up dependency bumps (layer-cached: a no-op when
      // package.json/.npmrc are unchanged); --renew-anon-volumes re-seeds the
      // anonymous node_modules volumes from the fresh image on recreation.
      ["compose", "-f", COMPOSE_FILE, "up", "-d", "--build", "--renew-anon-volumes"],
      REPO_ROOT,
    );
    if (code === 0) return;
    const pid = parseComposeLockPid(output);
    if (pid !== null && attempt === 0) {
      const cleared = clearStaleComposeLock(DEV_PROJECT_NAME);
      if (cleared.cleared) continue;
      throw new Error(
        `Another dev session holds the compose lock (PID ${pid}). Stop it, then run npm run dev again.`,
      );
    }
    throw new Error(`docker compose up exited with code ${code}`);
  }
}

// Stale pidfiles survive Ctrl+C on Windows and block every later run, so take
// over leftover containers before checking ports or starting watch.
async function takeOverPreviousStack(): Promise<void> {
  const cleared = clearStaleComposeLock(DEV_PROJECT_NAME);
  if (cleared.cleared) {
    console.log(`Cleared stale compose lock (${cleared.reason}).`);
  }
  console.log("Stopping any previous dev stack...");
  const { code, output } = await runCompose(
    ["compose", "-f", COMPOSE_FILE, "down", "--remove-orphans"],
    REPO_ROOT,
  );
  pruneDanglingAnonymousVolumes(REPO_ROOT);
  if (code !== 0 && parseComposeLockPid(output) !== null) {
    const retry = clearStaleComposeLock(DEV_PROJECT_NAME);
    if (retry.cleared) {
      await runCompose(
        ["compose", "-f", COMPOSE_FILE, "down", "--remove-orphans"],
        REPO_ROOT,
      );
      pruneDanglingAnonymousVolumes(REPO_ROOT);
      return;
    }
    const pid = parseComposeLockPid(output);
    throw new Error(
      `Another dev session holds the compose lock (PID ${pid}). Stop it, then run npm run dev again.`,
    );
  }
}

// Run `docker compose watch` in the foreground for just the sync/rebuild
// output. The returned process owns the session lifecycle.
function startWatch(): { proc: ChildProcess; output: () => string } {
  let output = "";
  const proc = spawn("docker", ["compose", "-f", COMPOSE_FILE, "watch"], {
    cwd: REPO_ROOT,
    stdio: ["inherit", "pipe", "pipe"],
    windowsHide: true,
  });

  proc.stdout?.on("data", (chunk: Buffer) => {
    output += chunk.toString();
    process.stdout.write(chunk);
  });
  proc.stderr?.on("data", (chunk: Buffer) => {
    output += chunk.toString();
    process.stderr.write(chunk);
  });

  proc.on("error", (err) => {
    console.error(`Failed to start docker compose watch: ${err.message}`);
    process.exit(1);
  });

  return { proc, output: () => output };
}

async function awaitWatchHealthy(
  watch: { proc: ChildProcess; output: () => string },
  graceMs = 3000,
): Promise<void> {
  const { proc } = watch;
  const failFast = (): void => {
    if (proc.exitCode !== null && proc.exitCode !== 0) {
      throw new Error(`docker compose watch exited with code ${proc.exitCode}`);
    }
  };
  failFast();
  if (proc.exitCode !== null) return;
  await new Promise<void>((resolveWait) => {
    const timer = setTimeout(() => {
      proc.off("exit", onExit);
      resolveWait();
    }, graceMs);
    const onExit = () => {
      clearTimeout(timer);
      resolveWait();
    };
    proc.once("exit", onExit);
  });
  failFast();
}

async function startHealthyWatch(): Promise<{
  proc: ChildProcess;
  output: () => string;
}> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const watch = startWatch();
    try {
      await awaitWatchHealthy(watch);
      return watch;
    } catch (error) {
      const pid = parseComposeLockPid(watch.output());
      if (pid !== null && attempt === 0) {
        const cleared = clearStaleComposeLock(DEV_PROJECT_NAME);
        if (cleared.cleared) {
          console.log(
            `Watch hit a stale lock (${cleared.reason}), retrying...`,
          );
          continue;
        }
        throw new Error(
          `Another dev session holds the compose lock (PID ${pid}). Stop it, then run npm run dev again.`,
        );
      }
      throw error;
    }
  }
  throw new Error("docker compose watch failed to start");
}

async function stopCompose(): Promise<void> {
  try {
    await runCompose(
      ["compose", "-f", COMPOSE_FILE, "down", "--remove-orphans"],
      REPO_ROOT,
    );
    pruneDanglingAnonymousVolumes(REPO_ROOT);
  } catch {
    // teardown is best-effort during shutdown
  }
}

async function main() {
  loadEnvFile(join(REPO_ROOT, ".env.local"));
  loadEnvFile(join(__dirname, "..", ".env"));

  const port = Number(process.env.BACKEND_API_PORT ?? 8000);

  let shuttingDown = false;
  await takeOverPreviousStack();
  await assertPortAvailable(3000, "web client");
  await assertPortAvailable(port, "web api");
  await composeUp();
  const watch = await startHealthyWatch();
  const compose = watch.proc;

  async function shutdown(code: number) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("\nShutting down dev session...");
    if (!compose.killed) {
      compose.kill("SIGINT");
    }
    await stopCompose();
    process.exit(code);
  }

  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));
  compose.on("exit", (code) => void shutdown(code ?? 0));

  console.log("\nDev stack is running with --watch. Ctrl+C to stop.\n");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
