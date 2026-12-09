export function assertSafeTestDatabase(rawUrl: string) {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("Refusing: NODE_ENV must be 'test'");
  }
  if (process.env.ALLOW_DESTRUCTIVE_DB_TESTS !== "1") {
    throw new Error("Refusing: set ALLOW_DESTRUCTIVE_DB_TESTS=1 to run destructive DB tests");
  }
  const url = new URL(rawUrl);
  const dbName = url.pathname.replace(/^\//, "");
  if (!/_test$/.test(dbName)) {
    throw new Error(`Refusing: database name '${dbName}' must end with _test`);
  }
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  if (!localHosts.has(url.hostname) && process.env.ALLOW_REMOTE_TEST_DB !== "1") {
    throw new Error(`Refusing: host '${url.hostname}' is not local; set ALLOW_REMOTE_TEST_DB=1 only for disposable CI databases`);
  }
}
