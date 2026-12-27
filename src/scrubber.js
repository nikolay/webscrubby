(function exposeScrubber(root, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  root.WebScrubbyScrubber = api;
})(typeof globalThis !== "undefined" ? globalThis : self, function createScrubber() {
  const HTTP_SCHEMES = new Set(["http:", "https:"]);
  const MAX_REDIRECT_DEPTH = 4;

  const compiled = new WeakMap();

  function compileRules(db) {
    if (!db) return compileRules([]);
    if (compiled.has(db)) return compiled.get(db);
    const groups = new Map(Object.entries(db.groups || {}).map(([key, group]) =>
      [key, { hosts: group.hostnames, path: new RegExp(group.pathPattern) }]
    ));
    const exact = new Map();
    const other = [];
    const network = new Set();
    for (const rule of Array.isArray(db) ? db : db.parameters) {
      const name = rule.name.toLowerCase();
      if (!rule.match || rule.match === "exact") {
        if (!exact.has(name)) exact.set(name, []);
        exact.get(name).push(rule);
        if (!rule.removeWhen && !rule.caseSensitive) network.add(rule.name);
      } else {
        const pattern = rule.match === "regex"
          ? new RegExp(rule.pattern || rule.name, rule.caseSensitive ? "" : "i") : null;
        other.push({ ...rule, pattern });
        if (rule.match === "prefix" && !rule.removeWhen && !rule.caseSensitive) {
          for (const suffix of db.networkPrefixes?.[rule.name] || []) network.add(rule.name + suffix);
        }
      }
    }
    const result = {
      groups, exact, other, network: [...network],
      redirects: db.redirects || [],
      paths: (db.pathCleanups || []).map(rule => ({ ...rule, pattern: new RegExp(rule.pattern) })),
      protectedNames: new Set(db.protectedParameters || [])
    };
    compiled.set(db, result);
    return result;
  }

  function normalizeHost(hostname) {
    return String(hostname || "")
      .trim()
      .replace(/\.$/, "")
      .toLowerCase()
      .replace(/^www\./, "");
  }

  function hostnameFromUrl(value) {
    if (!value) {
      return "";
    }

    try {
      return normalizeHost(new URL(value).hostname);
    } catch (_error) {
      return "";
    }
  }

  function hostMatches(hostname, allowedHostnames) {
    const normalizedHost = normalizeHost(hostname);

    if (!normalizedHost || !Array.isArray(allowedHostnames)) {
      return false;
    }

    return allowedHostnames.some(function matchesAllowedHost(allowedHostname) {
      const normalizedAllowed = normalizeHost(allowedHostname);
      return (
        normalizedHost === normalizedAllowed ||
        normalizedHost.endsWith("." + normalizedAllowed)
      );
    });
  }

  function pathMatches(pathname, allowedPathnames) {
    if (!Array.isArray(allowedPathnames) || allowedPathnames.length === 0) {
      return true;
    }

    return allowedPathnames.some(function matchesAllowedPath(allowedPathname) {
      return pathname === allowedPathname;
    });
  }

  function normalizeTargetParams(rule) {
    if (Array.isArray(rule && rule.targetParams)) {
      return rule.targetParams
        .map(function normalizeTargetParam(targetParam) {
          return String(targetParam || "").trim();
        })
        .filter(Boolean);
    }

    if (rule && rule.targetParam) {
      return [String(rule.targetParam).trim()].filter(Boolean);
    }

    return [];
  }

  function parseHttpUrl(value) {
    const rawValue = String(value || "").trim();
    const candidates = [];

    if (!rawValue) {
      return null;
    }

    candidates.push(rawValue);

    try {
      const decodedValue = decodeURIComponent(rawValue);

      if (decodedValue !== rawValue) {
        candidates.push(decodedValue);
      }
    } catch (_error) {
      // Ignore malformed escape sequences and try the original value.
    }

    for (const candidate of candidates) {
      try {
        const parsedUrl = new URL(candidate);

        if (HTTP_SCHEMES.has(parsedUrl.protocol)) {
          return parsedUrl;
        }
      } catch (_error) {
        // Continue trying the remaining candidates.
      }
    }

    return null;
  }

  function redirectRuleMatchesUrl(parsedUrl, rule) {
    return (
      rule &&
      hostMatches(parsedUrl.hostname, rule.hostnames) &&
      pathMatches(parsedUrl.pathname, rule.pathnames)
    );
  }

  function groupMatches(group, context) {
    return !!group && hostMatches(context.urlHostname, group.hosts) && group.path.test(context.pathname);
  }

  function allowed(rule, context) {
    const when = rule.removeWhen;
    if (!when) return true;
    if (when.group && !groupMatches(context.index.groups.get(when.group), context)) return false;
    if (when.hostnames && !hostMatches(context.urlHostname, when.hostnames)) return false;
    if (when.values && !when.values.includes(context.value)) return false;
    if (!when.referrerHostnames && !when.noReferrer) return true;
    return hostMatches(context.referrerHostname, when.referrerHostnames) ||
      (when.noReferrer && context.allowNoReferrer && !context.referrerHostname);
  }

  function matches(name, context) {
    const lower = name.toLowerCase();
    const { exact, other } = context.index;
    if (exact.get(lower)?.some(rule =>
      (!rule.caseSensitive || name === rule.name) && allowed(rule, context))) return true;
    return other.some(rule => {
      const key = rule.caseSensitive ? name : lower;
      const target = rule.caseSensitive ? rule.name : rule.name.toLowerCase();
      const match = rule.match === "prefix" ? key.startsWith(target)
        : rule.match === "suffix" ? key.endsWith(target) : rule.pattern?.test(name);
      return match && allowed(rule, context);
    });
  }

  function shouldRemoveParam(name, rules, options = {}) {
    return matches(name, { ...options, index: compileRules(rules) });
  }

  function scrubUrl(url, options = {}) {
    const index = compileRules(options.rules);
    function scrub(value, depth) {
      let parsed;
      try {
        parsed = new URL(value, options.baseUrl);
      } catch {
        return { changed: false, removed: [], url: value };
      }
      const original = parsed.href;
      const unchanged = { changed: false, removed: [], url: original };
      if (!HTTP_SCHEMES.has(parsed.protocol) || parsed.username || parsed.password ||
          hostMatches(parsed.hostname, options.excludedHosts)) return unchanged;
      for (const name of parsed.searchParams.keys()) {
        if (index.protectedNames.has(name.toLowerCase())) return unchanged;
      }
      if (parsed.search && depth < MAX_REDIRECT_DEPTH) {
        for (const rule of index.redirects) {
          if ((rule.manualOnly && !options.manual) || !redirectRuleMatchesUrl(parsed, rule)) continue;
          for (const key of normalizeTargetParams(rule)) {
            const targets = parsed.searchParams.getAll(key);
            if (targets.length !== 1) continue;
            const target = parseHttpUrl(targets[0]);
            if (!target || target.username || target.password || target.href === original) continue;
            if (hostMatches(target.hostname, options.excludedHosts)) return unchanged;
            const result = scrub(target.href, depth + 1);
            return { ...result, changed: result.url !== original, unwrapped: key };
          }
        }
      }

      const removed = [];
      const context = { ...options, index, urlHostname: parsed.hostname, pathname: parsed.pathname };
      for (const rule of index.paths) {
        if (!groupMatches(index.groups.get(rule.group), context)) continue;
        const path = parsed.pathname.replace(rule.pattern, rule.replacement);
        if (path !== parsed.pathname) {
          parsed.pathname = path;
          removed.push(rule.name);
        }
      }

      // Decode for matching only. Keep every surviving query segment verbatim.
      if (parsed.search) {
        const pairs = parsed.searchParams.entries();
        const kept = parsed.search.slice(1).split("&").filter(segment => {
          if (!segment) return true;
          const [name, value] = pairs.next().value;
          context.value = value;
          if (!matches(name, context)) return true;
          removed.push(name);
          return false;
        });
        if (removed.length) parsed.search = kept.length ? "?" + kept.join("&") : "";
      }
      return removed.length ? { changed: true, removed, url: parsed.href } : unchanged;
    }
    return scrub(url, 0);
  }

  function getUnrestrictedExactParameters(db) {
    return compileRules(db).network;
  }

  return {
    getUnrestrictedExactParameters: getUnrestrictedExactParameters,
    hostnameFromUrl: hostnameFromUrl,
    hostMatches: hostMatches,
    normalizeHost: normalizeHost,
    scrubUrl: scrubUrl,
    shouldRemoveParam: shouldRemoveParam
  };
});
