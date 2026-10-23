import { createHash } from "node:crypto";
import { assertVenueWriteTarget } from "./venue-db-safety.js";

const PROTECTED_FIREBASE_PROJECT_IDS = new Set(["pacee-23c4e"]);
const PROTECTED_API_HOSTS = new Set(["pacee-backend.onrender.com"]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const NON_PRODUCTION_PROJECT_PATTERN =
  /(^|[-_])(demo|dev|development|emulator|local|staging|test|testing)([-_]|$)/i;
const PRODUCTION_PROJECT_PATTERN = /(^|[-_])(prod|production)([-_]|$)/i;
const RUN_ID_PATTERN = /^venueos-it-[a-z0-9]+(?:-[a-z0-9]+)+$/;

export const assertIntegrationCheck = (condition, message) => {
  if (!condition) {
    throw new Error(`VenueOS integration assertion failed: ${message}`);
  }
};

export const selectRunCreatedIds = (baselineIds, currentIds) => {
  const baseline = new Set(baselineIds.map(String));
  return currentIds.map(String).filter((id) => !baseline.has(id));
};

export const runIntegrationCleanupSteps = async (steps, initialFailures = []) => {
  const failures = [...initialFailures];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `VenueOS integration cleanup failed for ${failures.length} scoped operation(s)`,
    );
  }
};

const requireRunId = (env) => {
  const runId = String(env.VENUEOS_IT_RUN_ID || "")
    .trim()
    .toLowerCase();
  if (runId.length > 64 || !RUN_ID_PATTERN.test(runId)) {
    throw new Error(
      "VenueOS integration refused: VENUEOS_IT_RUN_ID must be a unique venueos-it-* identifier",
    );
  }
  return runId;
};

const requireRecoveryReference = (env) => {
  const reference = String(env.VENUEOS_IT_RECOVERY_REF || "").trim();
  if (
    reference.length < 8 ||
    reference.length > 200 ||
    /^(none|unknown|n\/?a|not[- ]?available)$/i.test(reference)
  ) {
    throw new Error(
      "VenueOS integration refused: VENUEOS_IT_RECOVERY_REF must identify the verified recovery procedure or restore point",
    );
  }
};

const requireIsolatedTarget = (env) => {
  if (env.VENUEOS_IT_ISOLATED !== "true") {
    throw new Error(
      "VenueOS integration refused: VENUEOS_IT_ISOLATED=true is required after independently verifying target isolation",
    );
  }
};

const parseHostPort = (value, label) => {
  if (!value || value.includes("://")) {
    throw new Error(`${label} must use host:port format`);
  }
  let parsed;
  try {
    parsed = new URL(`http://${value}`);
  } catch {
    throw new Error(`${label} must use host:port format`);
  }
  if (!parsed.hostname || !parsed.port || parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error(`${label} must use host:port format`);
  }
  return { host: parsed.hostname.toLowerCase(), port: parsed.port };
};

const assertAuthenticationTarget = (env) => {
  const projectId = String(env.FIREBASE_PROJECT_ID || "").trim();
  if (!projectId) {
    throw new Error(
      "VenueOS integration refused: FIREBASE_PROJECT_ID is required and must identify a non-production project",
    );
  }
  if (
    PROTECTED_FIREBASE_PROJECT_IDS.has(projectId.toLowerCase()) ||
    PRODUCTION_PROJECT_PATTERN.test(projectId)
  ) {
    throw new Error("VenueOS integration refused: protected Firebase project");
  }

  const clientEmail = String(env.FIREBASE_CLIENT_EMAIL || "").trim();
  if (!clientEmail.toLowerCase().endsWith(`@${projectId.toLowerCase()}.iam.gserviceaccount.com`)) {
    throw new Error(
      "VenueOS integration refused: FIREBASE_CLIENT_EMAIL must belong to FIREBASE_PROJECT_ID",
    );
  }
  if (!String(env.FIREBASE_PRIVATE_KEY || "").trim()) {
    throw new Error("VenueOS integration refused: FIREBASE_PRIVATE_KEY is required");
  }

  const emulator = String(env.FIREBASE_AUTH_EMULATOR_HOST || "").trim();
  if (emulator) {
    const endpoint = parseHostPort(emulator, "FIREBASE_AUTH_EMULATOR_HOST");
    if (!LOOPBACK_HOSTS.has(endpoint.host)) {
      throw new Error(
        "VenueOS integration refused: Firebase Auth Emulator must use a loopback host",
      );
    }
    if (!NON_PRODUCTION_PROJECT_PATTERN.test(projectId)) {
      throw new Error(
        "VenueOS integration refused: emulator FIREBASE_PROJECT_ID must be visibly non-production",
      );
    }
    return { mode: "emulator", projectId, emulator: endpoint };
  }

  const allowedProjectId = String(env.VENUEOS_ALLOWED_FIREBASE_PROJECT_ID || "").trim();
  if (!allowedProjectId) {
    throw new Error(
      "VenueOS integration refused: VENUEOS_ALLOWED_FIREBASE_PROJECT_ID is required for a separate Firebase project",
    );
  }
  if (allowedProjectId !== projectId) {
    throw new Error(
      "VenueOS integration refused: Firebase project does not match VENUEOS_ALLOWED_FIREBASE_PROJECT_ID",
    );
  }
  if (!NON_PRODUCTION_PROJECT_PATTERN.test(projectId)) {
    throw new Error(
      "VenueOS integration refused: Firebase project identifier must be visibly non-production",
    );
  }
  const allowedClientEmail = String(env.VENUEOS_ALLOWED_FIREBASE_CLIENT_EMAIL || "").trim();
  if (!allowedClientEmail || allowedClientEmail !== clientEmail) {
    throw new Error(
      "VenueOS integration refused: VENUEOS_ALLOWED_FIREBASE_CLIENT_EMAIL must exactly match FIREBASE_CLIENT_EMAIL",
    );
  }
  const webApiKey = String(env.FIREBASE_WEB_API_KEY || "").trim();
  const allowedApiKeyHash = String(
    env.VENUEOS_ALLOWED_FIREBASE_WEB_API_KEY_SHA256 || "",
  ).toLowerCase();
  const actualApiKeyHash = webApiKey ? createHash("sha256").update(webApiKey).digest("hex") : "";
  if (!allowedApiKeyHash || !/^[0-9a-f]{64}$/.test(allowedApiKeyHash)) {
    throw new Error(
      "VenueOS integration refused: VENUEOS_ALLOWED_FIREBASE_WEB_API_KEY_SHA256 is required for a separate Firebase project",
    );
  }
  if (!webApiKey || actualApiKeyHash !== allowedApiKeyHash) {
    throw new Error(
      "VenueOS integration refused: Firebase Web API key does not match its approved fingerprint",
    );
  }
  return { mode: "separate-project", projectId, clientEmail };
};

const assertApiTarget = (env, { requireEmbedded = false } = {}) => {
  if (requireEmbedded) {
    if (env.VENUEOS_IT_API_MODE !== "embedded") {
      throw new Error("VenueOS integration refused: VENUEOS_IT_API_MODE=embedded is required");
    }
    if (env.VENUE_API_BASE || env.VENUEOS_VERIFY_API_BASE) {
      throw new Error(
        "VenueOS integration refused: external API base is not allowed in embedded mode",
      );
    }
    return { baseUrl: null, origin: null, local: true, mode: "embedded" };
  }
  const raw = String(
    env.VENUE_API_BASE ||
      env.VENUEOS_VERIFY_API_BASE ||
      "http://127.0.0.1:5011/api/v1/venue-dashboard",
  ).trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("VenueOS integration refused: VENUE_API_BASE must be a valid HTTP URL");
  }
  if (!new Set(["http:", "https:"]).has(parsed.protocol)) {
    throw new Error("VenueOS integration refused: VENUE_API_BASE must be a valid HTTP URL");
  }
  const host = parsed.hostname.toLowerCase();
  if (PROTECTED_API_HOSTS.has(host)) {
    throw new Error("VenueOS integration refused: protected API host");
  }
  if (LOOPBACK_HOSTS.has(host)) {
    return { baseUrl: raw, origin: parsed.origin, local: true, mode: "external" };
  }

  const allowedOrigin = String(env.VENUEOS_ALLOWED_API_ORIGIN || "").trim();
  if (!allowedOrigin || allowedOrigin !== parsed.origin) {
    throw new Error(
      "VenueOS integration refused: VENUEOS_ALLOWED_API_ORIGIN must exactly match the remote API origin",
    );
  }
  return { baseUrl: raw, origin: parsed.origin, local: false, mode: "external" };
};

export const buildSyntheticIntegrationIdentities = (rawRunId) => {
  const runId = requireRunId({ VENUEOS_IT_RUN_ID: rawRunId });
  return {
    owner: `owner.${runId}@example.invalid`,
    manager: `manager.${runId}@example.invalid`,
    staff: `staff.${runId}@example.invalid`,
    endedStaff: `ended-staff.${runId}@example.invalid`,
  };
};

export const assertVenueIntegrationSafety = (
  env = process.env,
  {
    operation = "VenueOS integration verification",
    requireFirebase = true,
    requireFirebaseEmulator = false,
    requireApi = true,
    requireEmbeddedApi = false,
  } = {},
) => {
  const database = assertVenueWriteTarget(env, {
    operation,
    optInEnv: "VENUEOS_IT_OK",
  });
  requireIsolatedTarget(env);
  requireRecoveryReference(env);
  const runId = requireRunId(env);
  const api = requireApi
    ? assertApiTarget(env, { requireEmbedded: requireEmbeddedApi })
    : { baseUrl: null, origin: null, local: true, mode: "not-required" };
  const authentication = requireFirebase
    ? assertAuthenticationTarget(env)
    : { mode: "not-required", projectId: null };
  if (requireFirebaseEmulator && authentication.mode !== "emulator") {
    throw new Error("VenueOS integration refused: Firebase Auth Emulator is required");
  }

  return {
    database,
    authentication,
    api,
    runId,
    identities: buildSyntheticIntegrationIdentities(runId),
  };
};
