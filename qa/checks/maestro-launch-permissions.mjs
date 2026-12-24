/**
 * Lines (1-based) of every launchApp in a Maestro flow, at any depth, that does not name its
 * permissions. Maestro then grants them all, so the app could never ask. Reads indentation
 * only: this check also runs in a workflow job without node_modules.
 * @param {string} raw
 * @returns {number[]}
 */
export function launchesWithoutPermissions(raw) {
  const lines = raw.split("\n").map((line) => line.replace(/(^|\s)#.*$/, ""));
  const missing = [];
  lines.forEach((line, i) => {
    const launch = line.match(/^(\s*(?:-\s+)*)launchApp\s*(?::|$)/);
    if (!launch) return;
    const own = [line];
    for (const next of lines.slice(i + 1)) {
      if (next.trim() && next.search(/\S/) <= launch[1].length) break;
      own.push(next);
    }
    if (!/(^|[\s{,])permissions\s*:/.test(own.join("\n"))) missing.push(i + 1);
  });
  return missing;
}
