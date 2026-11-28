import dns from "node:dns";
import { Resolver } from "node:dns/promises";

const RETRYABLE_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "EREFUSED", "ENODATA"]);
const PUBLIC_RESOLVERS = ["1.1.1.1", "8.8.8.8"];

export function isNeonHostname(hostname) {
  return typeof hostname === "string" && /\.neon\.tech$/i.test(hostname);
}

export function isRetryableDnsError(error) {
  return Boolean(error?.code && RETRYABLE_CODES.has(error.code));
}

const defaultPublicResolver = new Resolver();
defaultPublicResolver.setServers(PUBLIC_RESOLVERS);

async function resolveWithPublicDns(hostname, options = {}, resolve4, resolve6) {
  const family = options.family ?? 0;
  const addresses = [];

  if (family !== 6) {
    try {
      const ipv4 = await resolve4(hostname);
      addresses.push(...ipv4.map((address) => ({ address, family: 4 })));
    } catch {
      // IPv6-only query or IPv4 miss can still succeed below.
    }
  }

  if (family !== 4 && addresses.length === 0) {
    const ipv6 = await resolve6(hostname);
    addresses.push(...ipv6.map((address) => ({ address, family: 6 })));
  }

  if (addresses.length === 0) {
    throw Object.assign(new Error(`query ENODATA ${hostname}`), { code: "ENODATA" });
  }

  return addresses;
}

export function createNeonLookup({
  lookup = dns.lookup,
  resolve4 = (hostname) => defaultPublicResolver.resolve4(hostname),
  resolve6 = (hostname) => defaultPublicResolver.resolve6(hostname),
  onFallback,
} = {}) {
  return function neonAwareLookup(hostname, options, callback) {
    if (typeof options === "function") {
      callback = options;
      options = {};
    }

    const opts = options ?? {};
    lookup(hostname, opts, (err, address, family) => {
      if (!err || !isNeonHostname(hostname) || !isRetryableDnsError(err)) {
        callback(err, address, family);
        return;
      }

      resolveWithPublicDns(hostname, opts, resolve4, resolve6)
        .then((addresses) => {
          onFallback?.(hostname);
          if (opts.all) {
            callback(null, addresses);
            return;
          }
          callback(null, addresses[0].address, addresses[0].family);
        })
        .catch(() => callback(err, address, family));
    });
  };
}

export function installNeonDnsFallback() {
  if (globalThis.__paceeNeonDnsFallbackInstalled) {
    return;
  }

  const originalLookup = dns.lookup;
  let warned = false;
  const patched = createNeonLookup({
    lookup: originalLookup,
    onFallback(hostname) {
      if (warned) return;
      warned = true;
      console.warn(
        `[db] System DNS could not resolve ${hostname}; retrying Neon hosts via 1.1.1.1/8.8.8.8`,
      );
    },
  });
  patched.native = originalLookup.native;
  dns.lookup = patched;
  globalThis.__paceeNeonDnsFallbackInstalled = true;
}

installNeonDnsFallback();
