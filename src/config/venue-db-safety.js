const POSTGRES_PROTOCOLS = new Set(["postgres:", "postgresql:"]);
const PROTECTED_HOST_PATTERNS = ["patient-lake", "late-heart", "lucky-leaf"];

const parseDatabaseUrl = (value, label) => {
  if (!value) return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid PostgreSQL URL`);
  }
  if (!POSTGRES_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`${label} must use the postgres or postgresql protocol`);
  }
  const database = parsed.pathname.replace(/^\//, "").split("?")[0];
  if (!parsed.hostname || !database) {
    throw new Error(`${label} must include a host and database name`);
  }
  return parsed;
};

const fingerprint = (parsed) => {
  if (!parsed) return null;
  const port = parsed.port || "5432";
  const database = parsed.pathname.replace(/^\//, "").split("?")[0];
  return `${parsed.hostname.toLowerCase()}|${port}|${database}`;
};

export const describeDatabaseIdentity = (value) => {
  const parsed = parseDatabaseUrl(value, "database URL");
  const host = parsed.hostname.toLowerCase();
  const database = parsed.pathname.replace(/^\//, "").split("?")[0];
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const protectedTarget = PROTECTED_HOST_PATTERNS.some((pattern) => host.includes(pattern));
  return { host, database, port: parsed.port || "5432", local, protectedTarget };
};

export const resolveVenueDatabaseUrl = (env = process.env) => {
  const value = env.NEW_VENUE_DB_URL;
  if (!value) {
    throw new Error("NEW_VENUE_DB_URL is required for VenueOS database access");
  }

  const target = parseDatabaseUrl(value, "NEW_VENUE_DB_URL");
  const targetFingerprint = fingerprint(target);
  const consumer = parseDatabaseUrl(env.DATABASE_URL, "DATABASE_URL");
  const legacy = parseDatabaseUrl(env.VENUE_DATABASE_URL, "VENUE_DATABASE_URL");

  if (env.NODE_ENV !== "test") {
    if (consumer && targetFingerprint === fingerprint(consumer)) {
      throw new Error("NEW_VENUE_DB_URL must not target the same database as DATABASE_URL");
    }
    if (legacy && targetFingerprint === fingerprint(legacy)) {
      throw new Error("NEW_VENUE_DB_URL must not target the same database as VENUE_DATABASE_URL");
    }
  }

  return value;
};

export const assertVenueWriteTarget = (
  env = process.env,
  { operation = "VenueOS write operation", optInEnv = "VENUEOS_WRITE_OK" } = {},
) => {
  const value = resolveVenueDatabaseUrl(env);
  const identity = describeDatabaseIdentity(value);

  if (identity.protectedTarget) {
    throw new Error(`${operation} refused: protected database host`);
  }

  if (env[optInEnv] !== "true") {
    throw new Error(`${operation} refused: ${optInEnv}=true is required`);
  }

  if (identity.local) {
    return { url: value, identity };
  }

  const allowedHost = String(env.VENUEOS_ALLOWED_DB_HOST || "").toLowerCase();
  const allowedDatabase = String(env.VENUEOS_ALLOWED_DB_NAME || "");
  if (!allowedHost || !allowedDatabase) {
    throw new Error(
      `${operation} refused: VENUEOS_ALLOWED_DB_HOST and VENUEOS_ALLOWED_DB_NAME are required`,
    );
  }
  if (identity.host !== allowedHost || identity.database !== allowedDatabase) {
    throw new Error(`${operation} refused: database identity does not match the approved target`);
  }

  return { url: value, identity };
};
