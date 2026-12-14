import { z, defineStep } from "strut";
import { held, pod, quote, run, strutStep, workspaceOf, WORKSPACE, type Ctx } from "./_pods.js";
import { play, setupFailed, type Mode } from "./_journeys.js";
import claim from "./claim.js";
import release from "./release.js";

/** Seconds `pod up` may take on a pod from an image (its repositories moved on since the bake). */
const UP_SECONDS = 1800;
/** Seconds `pod check` may take. */
const CHECK_SECONDS = 600;

const Ask = z.object({
  workspace: z.string().regex(WORKSPACE, "a workspace is lowercase letters, digits, '.', '_' and '-'"),
  journeys: z.array(z.string()).optional(),
  mode: z.enum(["free", "full"]).default("full"),
});
type Ask = z.infer<typeof Ask>;

/** The brief of the `Journey Tests` job a run with no job starts. */
const brief = (a: Ask) => {
  const input = JSON.stringify({ workspace: a.workspace, ...(a.journeys?.length ? { journeys: a.journeys } : {}), mode: a.mode });
  return (
    `Run the journeys of the workspace ${a.workspace} on a fresh pod, as the Workspace User Journeys page (under Journey Tests) says: ` +
    `meta/run-workflow { name: "stadeum/pods/journeys", input: ${input} }. ` +
    `Hand over the workspace's claims ({ kind: "claims", node: "Workspace/${a.workspace}" }), and say the count, the cost and each failure with its recording, its two choices (fix the app, update the test) and the one you would pick; a failure at step 0 (setup) is the setup's. ` +
    "An automation started this: nobody is waiting in a chat."
  );
};

/**
 * Run by the `journeys` workflow, never an agent's tool: a workspace's
 * journeys on a FRESH pod — from the workspace's newest image (its baked
 * seed is the starting state), each repository at its default branch's
 * head, `pod up`, `pod check` — recorded by strut as the workspace's claims
 * (each journey a claim about the `Workspace` node, each play its
 * evidence), and the pod released whatever happened. A pod that doesn't
 * come up fails every journey at step 0 (`setup`), with what `pod logs`
 * said, and records nothing.
 *
 * A pod is held by a job, and an automation's run has none: run with no
 * job, it starts a `Journey Tests` job (strut's `job/start`) that runs this
 * workflow again under it, and answers `{ job, runId }`.
 */
export default defineStep({
  type: "stadeum/pods/run-journeys",
  description:
    "Run by the `journeys` workflow, NOT an agent's tool: a workspace's journeys on a fresh pod from its newest image, each repository at its default branch's head, `pod up` and `pod check`, recorded by strut as the workspace's claims, the pod released whatever happened. " +
    "With no job (an automation's run), it starts a Journey Tests job that runs the workflow and answers { job, runId }. Its input is the workflow's ({ workspace, journeys?, mode? }).",
  input: z.object({
    workspace: z.string().optional().describe("The workspace. Default: the run's input"),
    journeys: z.array(z.string()).optional().describe("Only these journeys, by file name. Default: the run's input, else all"),
    mode: z.enum(["free", "full"]).optional().describe("full (default) or free. Default: the run's input"),
  }),
  output: z.any(),
  async run(cfg, ctx) {
    const c = ctx as unknown as Ctx;
    const given = (c.input ?? {}) as Record<string, unknown>;
    const ask = Ask.parse({ ...given, ...Object.fromEntries(Object.entries(cfg).filter(([, v]) => v !== undefined)) });
    if (!c.job) return startJob(c, ask);
    return fresh(c, ask);
  },
});

/** Hands the run to a `Journey Tests` job of its own. */
async function startJob(c: Ctx, ask: Ask) {
  if (c.trial) return { started: false, note: `A strut trial starts no job: one would run ${ask.workspace}'s journeys.` };
  const started = await strutStep<{ job: string; runId?: string }>(c, "job/start", { title: `${ask.workspace} journeys`, prompt: brief(ask), kind: "Journey Tests" });
  if (!started) throw new Error("journeys: a pod is held by a job, this run has none, and this strut has no job/start to start one with");
  return { job: started.job, ...(started.runId ? { runId: started.runId } : {}), note: `Job ${started.job} runs ${ask.workspace}'s journeys on a fresh pod, and records them as ${ask.workspace}'s claims.` };
}

/** Claim, bring to the default branches, bring up, play, release. */
async function fresh(c: Ctx, ask: Ask) {
  const since = Date.now();
  const mine = await held(c);
  if (mine) {
    throw new Error(
      `journeys: this job holds the pod ${mine.pod} already, and the journeys workflow plays on a fresh pod of its own. Play in the job's pod with the journeys tool, or release it first`,
    );
  }
  const o: { journeys?: string[]; mode: Mode; record: true } = { ...(ask.journeys?.length ? { journeys: ask.journeys } : {}), mode: ask.mode, record: true };
  try {
    const claimed = (await claim.run(claim.input.parse({ workspace: ask.workspace }), c)) as { image: number | null };
    const h = await pod(c);
    if (claimed.image === null) {
      return await setupFailed(c, h, o, `an image of ${ask.workspace} to start from`, `${ask.workspace} has none yet: set it up first (Pod Setup)`, since);
    }
    const space = await workspaceOf(c, ask.workspace);
    for (const repo of space?.repositories ?? []) {
      const r = await run(c, h.pod, resetTo(repo.name, repo.branch));
      if (r.exit_code !== 0) return await setupFailed(c, h, o, `${repo.name} at its default branch's head`, tail(r.output), since);
    }
    for (const [cmd, seconds] of [["pod up", UP_SECONDS], ["pod check", CHECK_SECONDS]] as const) {
      const r = await run(c, h.pod, cmd, { timeoutSeconds: seconds });
      if (r.exit_code !== 0) {
        const logs = await run(c, h.pod, "pod logs -n 60").catch(() => undefined);
        const seen = `${r.timed_out ? `it took over ${seconds}s` : tail(r.output)}${logs?.output.trim() ? `\npod logs: ${tail(logs.output)}` : ""}`;
        return await setupFailed(c, h, o, `\`${cmd}\` passes`, seen, since);
      }
    }
    return await play(c, h, o, since);
  } finally {
    // Whatever happened, the pod goes: it is this run's alone (the job
    // held none before), a claim that failed halfway included.
    if (await held(c).catch(() => undefined)) await release.run(release.input.parse({}), c);
  }
}

/** One repository at its default branch's head: the branch stadeum/code
 *  read, else the remote's HEAD. `claim` fetched it. */
function resetTo(name: string, branch: string | undefined): string {
  const dir = quote(name);
  const b = branch ? quote(branch) : `"$(git -C ${dir} symbolic-ref --short refs/remotes/origin/HEAD | sed 's|^origin/||')"`;
  return `b=${b}; test -n "$b" && git -C ${dir} checkout -q -f -B "$b" "origin/$b" && git -C ${dir} log -1 --format='%h %s'`;
}

/** The end of what a command said. */
const tail = (s: string) => {
  const t = s.trim();
  return t.length > 1_500 ? `…${t.slice(-1_500)}` : t || "(no output)";
};
