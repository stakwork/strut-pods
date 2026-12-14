/**
 * A workspace's JOURNEYS (the `Workspace User Journeys` page; strut's
 * docs/apps.md "Web journeys"): `/workspaces/.pod/journeys/`, beside the
 * stack. One YAML file a journey (`<name>.yaml`, a one-line `claim` and the
 * steps a person takes), `personas.yaml`, `fixtures/`, and `links.json`,
 * which names the port of each link the journeys open (`{ "pod": 3000 }`,
 * the main one, and any other by its name).
 *
 * Strut plays them (`ctx.services.journeys.web`, stakwork/strut#1061) and
 * knows nothing of pods: this package hands it the pod — the files as the
 * pod has them (a job's pending edits included), a fresh link for each
 * browser session, and a shell in the pod for `check.run`, `seed.run` and
 * `{{ env.* }}`. Played on a fresh pod (the `journeys` workflow), they are
 * the workspace's CLAIMS: strut records each journey as a claim about the
 * `Workspace` node and each play as its evidence (`node`, strut's
 * plans/workspace-journey-claims.md). A job's own pod holds its unmerged
 * edits, so its plays are recorded nowhere.
 *
 * Strut keeps them with the rest of `.pod/` on the Workspace node, but
 * saved on their own (`save`), never by a bake: a save makes a version in
 * which only `journeys/` differs from the stored one.
 */
import {
  changedPaths,
  JOURNEYS,
  joinStack,
  link,
  readFolder,
  readStack,
  run,
  sameStack,
  splitStack,
  STACK,
  storedStack,
  workspaceOf,
  type Ctx,
  type Held,
} from "./_pods.js";

/** Where they are, from /workspaces. */
export const JOURNEYS_DIR = `.pod/${JOURNEYS}`;
const WHERE = `${STACK}/${JOURNEYS}`;
/** The file naming each link's port. */
export const LINKS = "links.json";
/** The main link, `open: /path`'s: strut's name for a job's main address. */
const MAIN = "pod";
/** A link's name, as `url` names one. */
const LINK_NAME = /^[a-z][a-z0-9-]{0,31}$/;

export type Mode = "free" | "full";

/** The graph type whose node a workspace is: what its journeys are claims about. */
const WORKSPACE_TYPE = "Workspace";

/** A journey's result, as strut gives it (src/journeys/result.ts). */
export interface Result {
  journey: string;
  claim: string;
  layer: string;
  pass: boolean;
  flaky?: true;
  failed?: { step: number; verb: string; expected: string; seen: string };
  notJudged: number[];
  /** Its recording, a frame per step: a served path in the job's files. */
  walkthrough?: string;
  cost: number;
}

/** A journey's claim as strut keeps it (src/journeys/claims.ts `JourneyClaimRow`). */
export interface ClaimRow {
  journey: string;
  claim: string;
  status: "supported" | "refuted" | "stale" | "unknown";
  verdict?: string;
  walkthrough?: string;
  at?: string;
  played?: true;
  notPlayed?: string;
}

/** One run's journeys, played: what strut's web runner answers. */
interface Run {
  app: string;
  target?: "web";
  commits?: Record<string, string>;
  results: Result[];
  /** With `node`: the workspace's claims after this play, or why they were not recorded. */
  claims?: ClaimRow[];
  notRecorded?: string;
}

/** `ctx.services.journeys`, as this package calls it (contract C3). */
interface Journeys {
  web(call: {
    what: string;
    files: Record<string, Uint8Array>;
    journeys?: string[];
    links: Record<string, string | (() => Promise<string>)>;
    shell?: (command: string) => Promise<{ output: string; exit: number | null }>;
    mode: Mode;
    commits?: Record<string, string>;
    step: unknown;
    model?: string;
    node?: { type: string; name: string };
  }): Promise<Run>;
  check(files: Record<string, Uint8Array>): Promise<{ ok: boolean; journeys: string[]; errors: string[]; warnings: string[] }>;
}

/** What a play answers: the counts, each result, the pod's minutes, and,
 *  played on a fresh pod, the workspace's claims as strut keeps them. */
export interface Played {
  passed: number;
  failed: number;
  flaky: number;
  cost: number;
  podMinutes: number;
  results: Result[];
  /** The workspace whose claims they are (`Workspace/<name>`), and each claim. */
  node?: string;
  claims?: ClaimRow[];
  /** Why the play was not recorded, when it should have been. */
  notRecorded?: string;
}

function journeysOf(c: Ctx): Journeys {
  const j = (c.services as { journeys?: Partial<Journeys> }).journeys;
  if (!j?.web || !j.check) throw new Error("this strut can't play a workspace's journeys: it has no ctx.services.journeys.web and check (stakwork/strut#1061)");
  return j as Journeys;
}

/** A journey's file: `<name>.yaml` at the folder's top, not personas'. */
const isJourney = (path: string) => /^[^/]+\.ya?ml$/.test(path) && !/^personas\.ya?ml$/.test(path);

/** The port of each link, from `links.json`, or what's wrong with it. */
export function portsOf(files: Record<string, Buffer>): Record<string, number> | Error {
  const bytes = files[LINKS];
  const wrong = (why: string) => new Error(`${WHERE}/${LINKS} ${why}: it names the port of each link the journeys open, { "${MAIN}": <the main app's port> } and any other by its name`);
  if (!bytes) return wrong("is missing");
  let v: unknown;
  try {
    v = JSON.parse(bytes.toString("utf8"));
  } catch {
    return wrong("isn't JSON");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return wrong("isn't an object");
  const ports: Record<string, number> = {};
  for (const [name, port] of Object.entries(v)) {
    if (name !== MAIN && !LINK_NAME.test(name)) return wrong(`names a link ${JSON.stringify(name)}: a name is a lowercase word`);
    if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535 || port === 8080) return wrong(`gives ${name} the port ${JSON.stringify(port)}`);
    ports[name] = port as number;
  }
  if (!ports[MAIN]) return wrong(`names no "${MAIN}"`);
  return ports;
}

/** Each repository under /workspaces at its commit: the code a play is of. */
async function commitsOf(c: Ctx, pod: string): Promise<Record<string, string>> {
  const r = await run(c, pod, 'for d in */; do d="${d%/}"; [ -e "$d/.git" ] && printf "%s %s\\n" "$d" "$(git -C "$d" rev-parse HEAD 2>/dev/null)"; done; true');
  const out: Record<string, string> = {};
  for (const line of r.output.split("\n")) {
    const [name, sha] = line.trim().split(" ");
    if (name && sha && /^[0-9a-f]{40}$/.test(sha)) out[name] = sha;
  }
  return out;
}

/** A run as a play answers it: a flaky journey is counted apart, never as passed. */
function answer(run: Run, since: number, node?: string): Played {
  const results = run.results;
  return {
    passed: results.filter((r) => r.pass && !r.flaky).length,
    failed: results.filter((r) => !r.pass).length,
    flaky: results.filter((r) => r.flaky).length,
    cost: Math.round(results.reduce((n, r) => n + r.cost, 0) * 10_000) / 10_000,
    podMinutes: minutesSince(since),
    results,
    ...(node ? { node } : {}),
    ...(run.claims ? { claims: run.claims } : {}),
    ...(node && !run.claims ? { notRecorded: run.notRecorded ?? "this strut keeps no claims about a workspace's journeys (stakwork/strut, plans/workspace-journey-claims.md)" } : {}),
  };
}

export const minutesSince = (t: number) => Math.round((Date.now() - t) / 6_000) / 10;

/**
 * Plays the workspace's journeys in the pod `h`, as the pod has them. With
 * `record` (a fresh pod: the saved journeys, the default branches), strut
 * records them as the workspace's claims and each play as their evidence.
 * Throws when there is nothing to play: no journeys, a `links.json` that
 * doesn't say where they open, a strut that can't play them. A journey that
 * fails is a result.
 */
export async function play(c: Ctx, h: Held, o: { journeys?: string[]; mode: Mode; record?: boolean }, since = Date.now()): Promise<Played> {
  const journeys = journeysOf(c);
  const files = (await readFolder(c, h.pod, JOURNEYS_DIR)) ?? {};
  if (!Object.keys(files).some(isJourney)) throw new Error(`${h.workspace} has no journeys in ${WHERE}: the Workspace User Journeys page says how to write one`);
  const ports = portsOf(files);
  if (ports instanceof Error) throw ports;
  const played = await journeys.web({
    what: h.workspace,
    files,
    ...(o.journeys?.length ? { journeys: o.journeys } : {}),
    // A fresh link for each browser session: a pod's link sets the cookie
    // a new session lacks, and it sets no button on the job's card.
    links: Object.fromEntries(Object.entries(ports).map(([name, port]) => [name, async () => (await link(c, h.pod, { port })).url])),
    shell: async (command) => {
      const r = await run(c, h.pod, command);
      return { output: r.output, exit: r.timed_out || r.cancelled ? null : r.exit_code };
    },
    mode: o.mode,
    commits: await commitsOf(c, h.pod),
    step: c,
    ...(o.record ? { node: { type: WORKSPACE_TYPE, name: h.workspace } } : {}),
  });
  return answer(played, since, o.record ? `${WORKSPACE_TYPE}/${h.workspace}` : undefined);
}

/**
 * The answer when the pod never came up (`pod up` or `pod check` failed):
 * each journey failed at step 0, verb `setup`, with what the pod said. That
 * is the setup's to fix (a Pod job, then a bake), neither the app's nor
 * the test's, and it says nothing about the workspace's claims: none is
 * recorded. Throws when the pod holds no journeys to answer for.
 */
export async function setupFailed(c: Ctx, h: Held, o: { journeys?: string[]; mode: Mode }, expected: string, seen: string, since: number): Promise<Played> {
  const files = (await readFolder(c, h.pod, JOURNEYS_DIR).catch(() => undefined)) ?? {};
  const names = Object.keys(files)
    .filter(isJourney)
    .map((f) => f.replace(/\.ya?ml$/, ""))
    .filter((n) => !o.journeys?.length || o.journeys.includes(n))
    .sort();
  if (!names.length) throw new Error(`${expected}, and it didn't: ${seen}`);
  const line = (n: string, key: string) => new RegExp(`^${key}:\\s*(.+?)\\s*$`, "m").exec(files[`${n}.yaml`]?.toString("utf8") ?? files[`${n}.yml`]?.toString("utf8") ?? "")?.[1]?.replace(/^(["'])(.*)\1$/, "$2");
  const results: Result[] = names.map((n) => ({
    journey: n,
    claim: line(n, "claim") ?? n,
    layer: line(n, "layer") === "e2e" ? "e2e" : "app",
    pass: false,
    failed: { step: 0, verb: "setup", expected, seen },
    notJudged: [],
    cost: 0,
  }));
  return answer({ app: h.workspace, target: "web", results }, since);
}

/** A play as a claim's check: supports when no journey failed (a flaky
 *  one is named, never counted as passed); its locator is the recording of
 *  the first failure, else of the first journey. */
export function asCheck(workspace: string, p: Played): { supports: boolean; content: string; locator?: { path?: string; url: string } } {
  const total = p.results.length;
  const said = [`${p.passed} of ${total} passed${p.failed ? ` · ${p.failed} failed` : ""}${p.flaky ? ` · ${p.flaky} flaky` : ""} on ${workspace}'s pod.`];
  for (const r of p.results.filter((x) => !x.pass)) said.push(`${r.journey} failed at step ${r.failed?.step} (${r.failed?.verb}): expected ${r.failed?.expected}; saw ${r.failed?.seen}.`);
  for (const r of p.results.filter((x) => x.flaky)) said.push(`${r.journey} is flaky: it failed at step ${r.failed?.step} (${r.failed?.verb}) the first time and passed played again.`);
  const url = (p.results.find((x) => !x.pass && x.walkthrough) ?? p.results.find((x) => x.walkthrough))?.walkthrough;
  // The recording's path in the job's files, as a job check's evidence names a file.
  const path = url ? /^\/jobs\/[^/]+\/files\/([^?#]+)/.exec(url)?.[1] : undefined;
  return { supports: p.failed === 0 && total > 0, content: said.join(" ").slice(0, 2_000), ...(url ? { locator: { url, ...(path ? { path } : {}) } } : {}) };
}

/**
 * Saves the pod's journeys to strut, without a bake (Rule A): a new version
 * of the workspace's `.pod/` in which only `journeys/` differs. Refused when
 * anything else in the pod's `.pod/` changed (that's a bake's), when strut
 * keeps no `.pod/` yet, in a trial, or when a file doesn't read.
 */
export async function save(c: Ctx, h: Held): Promise<{ version: number; note: string }> {
  const nf = c.services.nodeFiles;
  if (!nf) throw new Error("this strut keeps no files on a node, so there is nowhere to save the journeys");
  if (h.own) throw new Error("a strut trial saves no journeys: nothing it does outlasts it");
  const space = await workspaceOf(c, h.workspace);
  if (!space) throw new Error(`the box keeps no workspace named ${h.workspace}, so there is nowhere to save its journeys`);
  const stored = await storedStack(c, space.ref_id);
  if (!stored) throw new Error(`strut keeps no ${STACK} for ${h.workspace} yet: bake first, then save the journeys beside the stack the bake saved`);
  const pod = splitStack((await readStack(c, h.pod)) ?? {});
  const kept = splitStack(stored.files);
  const changed = changedPaths(pod.stack, kept.stack);
  if (changed.length) {
    const named = changed.slice(0, 8).join(", ") + (changed.length > 8 ? `, and ${changed.length - 8} more` : "");
    throw new Error(`only ${WHERE} is saved this way, and the rest of ${STACK} differs from version ${stored.version} too (${named}): bake to save the stack, then save the journeys`);
  }
  if (sameStack(pod.journeys, kept.journeys)) return { version: stored.version, note: `${WHERE} is as strut keeps it, version ${stored.version}: nothing to save.` };
  const problems = await problemsOf(c, pod.journeys);
  if (problems.length) throw new Error(`${WHERE} doesn't read, so nothing is saved:\n${problems.join("\n")}`);
  const { version } = await nf.write(space.ref_id, joinStack(kept.stack, pod.journeys), { note: `journeys saved from ${h.pod}` });
  const count = Object.keys(pod.journeys).filter(isJourney).length;
  return {
    version,
    note: `${WHERE} is saved to strut as version ${version}, ${count} journey${count === 1 ? "" : "s"}: every pod of ${h.workspace} starts with them, one from an image too.`,
  };
}

/** What's wrong with a journeys folder: strut's check, and `links.json`. */
async function problemsOf(c: Ctx, files: Record<string, Buffer>): Promise<string[]> {
  if (!Object.keys(files).some(isJourney)) return [];
  const checked = await journeysOf(c).check(files);
  const ports = portsOf(files);
  return [...checked.errors, ...(ports instanceof Error ? [ports.message] : [])];
}
