// Always creates a disposable loopback cluster. Never accepts a database URL.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createServer } from "node:net";
import pg from "pg";
const exec = promisify(execFile);
export async function localPlacesCluster() {
  const bin =
    process.env.KUPBIZ_TEST_PG_BIN || "C:/Program Files/PostgreSQL/17/bin";
  const suffix = process.platform === "win32" ? ".exe" : "";
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !key.toUpperCase().startsWith("PG"),
    ),
  );
  // This runs in the dedicated test process; pg must not inherit credentials,
  // service files or TLS options from another database either.
  for (const key of Object.keys(process.env))
    if (key.toUpperCase().startsWith("PG")) delete process.env[key];
  const directory = await mkdtemp(join(tmpdir(), "kupbiz-places-mvcc-"));
  const data = join(directory, "data");
  const marker = join(directory, "test-cluster.marker");
  await writeFile(marker, "synthetic-local-places-tests-only");
  const command = (name, args) =>
    exec(join(bin, name + suffix), args, {
      env,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 1024 * 1024,
    });
  const version = (await command("postgres", ["--version"])).stdout.trim();
  if (!/PostgreSQL\) 17\./.test(version))
    throw new Error("PostgreSQL 17 local necessário");
  const server = createServer();
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  const port = server.address().port;
  await new Promise((ok) => server.close(ok));
  let started = false;
  const clients = [];
  async function close() {
    for (const client of clients) await client.end().catch(() => {});
    if (started)
      await command("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    // Remove only our newly created marked temp directory, never an existing cluster.
    if (
      dirname(resolve(directory)) !== resolve(tmpdir()) ||
      !basename(directory).startsWith("kupbiz-places-mvcc-") ||
      (await readFile(marker, "utf8")) !== "synthetic-local-places-tests-only"
    )
      throw new Error("Limpeza recusada");
    await rm(directory, { recursive: true });
  }
  try {
    await command("initdb", [
      "-D",
      data,
      "-U",
      "postgres",
      "-A",
      "trust",
      "--no-locale",
      "-E",
      "UTF8",
    ]);
    // Trust is limited to a disposable cluster on IPv4 loopback; no production secrets.
    await writeFile(
      join(data, "pg_hba.conf"),
      "host all all 127.0.0.1/32 trust\n",
    );
    await writeFile(
      join(data, "postgresql.auto.conf"),
      `listen_addresses='127.0.0.1'\nport=${port}\nlog_statement='none'\nlog_min_error_statement='panic'\nlog_parameter_max_length_on_error=0\n`,
    );
    await command("pg_ctl", [
      "-D",
      data,
      "-l",
      join(directory, "server.log"),
      "-w",
      "start",
    ]);
    started = true;
    return {
      version,
      async connect() {
        const client = new pg.Client({
          host: "127.0.0.1",
          port,
          database: "postgres",
          user: "postgres",
          ssl: false,
          application_name: "kupbiz-local-mvcc-test",
          connectionTimeoutMillis: 5000,
        });
        await client.connect();
        await client.query(
          "set statement_timeout='15s';set lock_timeout='10s'",
        );
        clients.push(client);
        return client;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
