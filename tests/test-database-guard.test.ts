import { afterEach, describe, expect, it } from "vitest";
import { assertSafeTestDatabase } from "./integration/safety";

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
});

describe("destructive test database guard", () => {
  it("rejects a database name that does not end in _test", () => {
    process.env.NODE_ENV = "test";
    process.env.ALLOW_DESTRUCTIVE_DB_TESTS = "1";
    expect(() => assertSafeTestDatabase("postgres://x@localhost:5432/helpful")).toThrow("must end with _test");
  });

  it("rejects a remote host by default", () => {
    process.env.NODE_ENV = "test";
    process.env.ALLOW_DESTRUCTIVE_DB_TESTS = "1";
    expect(() => assertSafeTestDatabase("postgres://x@prod.example.com:5432/helpful_test")).toThrow("not local");
  });

  it("rejects when the explicit destructive flag is missing", () => {
    process.env.NODE_ENV = "test";
    delete process.env.ALLOW_DESTRUCTIVE_DB_TESTS;
    expect(() => assertSafeTestDatabase("postgres://x@localhost:5432/helpful_test")).toThrow("ALLOW_DESTRUCTIVE_DB_TESTS");
  });

  it("allows a local _test database when explicitly enabled", () => {
    process.env.NODE_ENV = "test";
    process.env.ALLOW_DESTRUCTIVE_DB_TESTS = "1";
    expect(() => assertSafeTestDatabase("postgres://x@localhost:5432/helpful_test")).not.toThrow();
  });
});
