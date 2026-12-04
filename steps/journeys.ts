import { z, defineStep } from "strut";
import { pod, type Ctx } from "./_pods.js";
import { asCheck, play, save } from "./_journeys.js";

export default defineStep({
  type: "stadeum/pods/journeys",
  description:
    "Play the workspace's JOURNEYS in the job's pod: the YAML files in /workspaces/.pod/journeys/ (a one-line `claim` and the steps a person takes in the app; `personas.yaml`; `fixtures/`; `links.json`, the port of each link they open), as the pod has them, " +
    "each in fresh sessions of strut's browser through a fresh link to the pod, with a walkthrough (a frame per step) each, and strut's report, journeys-report/index.html in the job's directory. " +
    "A journey that fails is played once more: passing then, it is `flaky`. `mode`: `full` (default) judges `judge` steps with a model, a few cents a journey; `free` leaves them unjudged. " +
    "Answers { passed, failed, flaky, cost, podMinutes, report, url, results: [{ journey, claim, pass, flaky?, failed?: { step, verb, expected, seen }, choices, walkthrough, frames }] }. " +
    "`save: true` plays nothing: it saves the pod's journeys/ to strut, without a bake, so every pod of the workspace starts with them; refused when anything else in .pod/ changed (bake that), or a file doesn't read. " +
    "A Code Change job never saves: its journey edits go in its pull request's description and are saved once it merges. " +
    "`check: true` answers as a claim's check, { supports, content, locator }: the job's claim that its journeys pass. Claim the pod first; the Workspace Journeys page says how to write one.",
  input: z
    .object({
      journeys: z.array(z.string()).optional().describe("Only these journeys, by file name; all of them when left out"),
      mode: z.enum(["free", "full"]).default("full").describe("`full` judges `judge` steps with a model; `free` leaves them unjudged"),
      save: z.boolean().optional().describe("Save the pod's .pod/journeys/ to strut instead of playing them"),
      check: z.boolean().optional().describe("Answer as a claim's check: { supports, content, locator }"),
    })
    .refine((q) => !(q.save && q.check), { message: "journeys takes `save` or `check`, not both" }),
  output: z.any(),
  async run(cfg, ctx) {
    let c = ctx as unknown as Ctx;
    // A check on a job's claim runs under the job; one that strut hands
    // the job as its input's `job` is read there.
    const given = (c.input as { job?: unknown } | undefined)?.job;
    if (cfg.check && !c.job && typeof given === "string" && given) c = { ...c, job: given };
    const h = await pod(c);
    if (cfg.save) return save(c, h);
    const played = await play(c, h, { ...(cfg.journeys?.length ? { journeys: cfg.journeys } : {}), mode: cfg.mode });
    return cfg.check ? asCheck(h.workspace, played) : played;
  },
});
