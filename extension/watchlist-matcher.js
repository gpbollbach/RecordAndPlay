(() => {
  if (globalThis.RecordAndPlayWatchlist) {
    return;
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function normalizeWatchPattern(rawInput) {
    const trimmed = String(rawInput || "").trim();
    if (!trimmed) return "";

    if (/^(javascript|data|vbscript|file|chrome|edge|about):/i.test(trimmed)) {
      return "";
    }

    let candidate = trimmed;
    if (!/^(\*|https?):\/\//i.test(candidate)) {
      candidate = `http://${candidate}`;
    }

    // Ensure bare origin like http://localhost:3000 becomes http://localhost:3000/*
    const withoutScheme = candidate.replace(/^(\*|https?):\/\//i, "");
    if (!withoutScheme || /\s/.test(withoutScheme)) {
      return "";
    }

    if (!withoutScheme.includes("/") && !withoutScheme.endsWith("*")) {
      candidate = `${candidate}/*`;
    } else if (candidate.endsWith("/") && !candidate.endsWith("*")) {
      candidate = `${candidate}*`;
    }

    return candidate;
  }

  function buildPatternRegex(rawPattern) {
    const normalized = normalizeWatchPattern(rawPattern);
    if (!normalized) return null;

    // Separate scheme
    const schemeMatch = normalized.match(/^(\*|https?):\/\/(.*)$/i);
    if (!schemeMatch) return null;

    const schemePart = schemeMatch[1].toLowerCase() === "*" ? "https?" : escapeRegex(schemeMatch[1].toLowerCase());
    let rest = schemeMatch[2];

    // If pattern ends with /*, match either exact base (before /*) OR any subpath/query/hash
    if (rest.endsWith("/*")) {
      const base = rest.slice(0, -2);
      const escapedBase = base.split("*").map(escapeRegex).join(".*");
      return new RegExp(`^${schemePart}:\\/\\/${escapedBase}(?:[\\/?#].*)?$`, "i");
    }

    const escapedRest = rest.split("*").map(escapeRegex).join(".*");
    if (rest.includes("*") || rest.includes("?") || rest.includes("#")) {
      return new RegExp(`^${schemePart}:\\/\\/${escapedRest}$`, "i");
    }

    return new RegExp(`^${schemePart}:\\/\\/${escapedRest}(?:[\\/?#].*)?$`, "i");
  }

  function matchesWatchPattern(targetUrl, rawPattern) {
    if (!targetUrl || !rawPattern) return false;
    let parsed;
    try {
      parsed = new URL(String(targetUrl));
    } catch {
      return false;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }

    const regex = buildPatternRegex(rawPattern);
    if (!regex) return false;
    return regex.test(parsed.href);
  }

  function findMatchingWatchRule(targetUrl, watchConfig) {
    if (!watchConfig || watchConfig.enabled === false) return null;
    const rules = Array.isArray(watchConfig.rules) ? watchConfig.rules : [];
    for (const rule of rules) {
      if (!rule || rule.active === false || rule.enabled === false || !rule.pattern) continue;
      if (matchesWatchPattern(targetUrl, rule.pattern)) {
        return rule;
      }
    }
    return null;
  }

  function suggestPatternsForUrl(targetUrl) {
    try {
      const u = new URL(String(targetUrl));
      if (u.protocol !== "http:" && u.protocol !== "https:") {
        return [];
      }
      const originPattern = `${u.origin}/*`;
      const suggestions = [{ label: `+ Domain (${u.host})`, pattern: originPattern }];
      const pathSegments = u.pathname.split("/").filter(Boolean);
      if (pathSegments.length > 0) {
        const prefix = `/${pathSegments.slice(0, Math.min(2, pathSegments.length)).join("/")}`;
        const pathPattern = `${u.origin}${prefix}/*`;
        if (pathPattern !== originPattern) {
          suggestions.push({ label: `+ Pfad (${prefix})`, pattern: pathPattern });
        }
      }
      return suggestions;
    } catch {
      return [];
    }
  }

  globalThis.RecordAndPlayWatchlist = {
    normalizeWatchPattern,
    matchesWatchPattern,
    findMatchingWatchRule,
    suggestPatternsForUrl,
  };
})();
