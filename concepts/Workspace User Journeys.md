---
name: Workspace User Journeys
description: "A workspace's user journeys, the tests of the app its pod runs: running them on a fresh pod when a person asks (\"run the stadeum tests\") or in a job's own pod, handing over the workspace's claims, each failure's choice between fixing the app and updating the test, writing a good one, and keeping them safe."
parents:
  - Journey Tests
---
A workspace's JOURNEYS test the app its pod runs, the way a person uses
it. Each is a small YAML file in `/workspaces/.pod/journeys/`, beside the
stack: a one-line `claim` (what a person can do) and the steps they take.
They test the workspace, not one repository: a journey crosses whatever
`.pod/` wires together, and leans on what it seeds (the test user, the
dev key, the stubs).

Strut plays them in its own browser against the pod's links, a fresh
link for each browser session, and runs their commands in the pod. A
failure warns. It never blocks a pull request.

## The folder

```
/workspaces/.pod/journeys/
  sign-in.yaml        # one journey a file; its name is the journey's
  links.json          # { "pod": 3000, "admin": 3001 }: each link's port
  personas.yaml       # optional: who the journeys sign in as, and how
  fixtures/           # files a journey uploads
```

- **`links.json`** names the port of each link the journeys open: `pod`,
  the main app (Open pod), always, and any other app by the name its
  `url` button has. `open: /members` opens a path on `pod`;
  `open: { link: admin, path: / }` on another.
- **`personas.yaml`**: `guest` (signed out) is built in. Each other is
  `{ <name>: { sign_in: [steps] } }`, the steps a person takes to sign
  in, or `{ <name>: { link: { name?, path } } }`, a link that lands
  signed in (`path: "/?key=pod-dev-key"`).
- **A journey** is the same file as an app's (the App page's Journeys
  section), read as a WEB journey (strut's docs/apps.md, "Web
  journeys"): `open` takes a path, `expect` takes `url` (a glob) in place
  of `app`, `check: { run: "<command>", expect: { <dot path>: <value>,
  exit: 0 } }` runs a command in the pod and reads its output as JSON,
  `seed: { run: "<command>" }` runs one before the journey, and `upload:
  { label, file: fixtures/x.pdf }` sends a file. There is no `shoot` and
  no `back: host`. `{{ run }}` is unique to each play, and
  `{{ env.NAME }}` reads a variable the pod sets. A journey starts signed
  out, on a desktop, unless it says otherwise.

```yaml
claim: The test user signs in with the Dev toggle and lands on Jamie
steps:
  - open: /
  - expect: { url: "**/signin" }
  - tap: Dev
  - fill: { label: Email, value: test@example.com }
  - press: Enter
  - expect: { text: [Jamie, Calls], no_errors: true }
```

Strut keeps them with the workspace's `.pod/`, but saves them on their
own: `journeys { save: true }`, never a bake. A bake keeps the saved ones
as they are, and a pod from an image starts with the newest saved ones
in place of the image's copy.

## Running them

- **When a person asks** ("run the stadeum tests"): run the workflow,
  in a `Journey Tests` job.

  ```
  meta/run-workflow { name: "stadeum/pods/journeys", input: { workspace, journeys?, mode? } }
  ```

  It claims a fresh pod from the workspace's newest image (the baked seed
  is where every run starts), puts each repository at its default
  branch's head, runs `pod up` and `pod check`, plays the saved journeys,
  and releases the pod whatever happened. Each journey is a claim about
  the workspace, and strut keeps each run as its evidence. A job that
  holds a pod already is refused: release it, or play in it with the
  tool. `mode`: `full` (default) has a model judge `judge` steps, a few
  cents a journey; `free` leaves them unjudged. A run takes 5 to 15
  minutes.
- **In a job's own pod** (a Code Change, a Pod job): the `journeys` tool,
  with the same `journeys?` and `mode?`. It plays the journeys as the pod
  has them, your edits included, and keeps nothing as the workspace's
  claims. Its data builds up from run to run.
- **On a schedule or an event**: only one the person sets up, through
  Jamie or the automations UI, on the `stadeum/pods/journeys` workflow.
  Nothing runs on its own. Run with no job, as an automation runs it, the
  workflow starts a `Journey Tests` job that runs it, and answers that
  job's id.

Both answer `{ passed, failed, flaky, cost, podMinutes, results }`; each
result's `walkthrough` is its recording, a frame per step, in the job's
files (`/jobs/<job>/files/<path>`). The workflow's answer also has
`claims`: each journey's claim with its status.

## Handing them over

After the workflow, hand over the workspace's claims, `{ kind: "claims",
node: "Workspace/<workspace>", title }`: each claim, whether it holds, and
its newest recording. After the tool, hand over each failure's recording,
`{ path: "<path>", title }`.

Say the count first ("4 passed, 1 failed, 1 flaky"), what it cost and
the pod's minutes. Then, for each failure, its step, what was expected
and what was seen (`failed: { step, verb, expected, seen }`).

- **Stale** (a claim's status): a later run was on newer code, and this
  journey wasn't in it. Run it to know.
- **Flaky**: it failed, then passed when played again from the start.
  Never count it as passed. Say which step failed the first time.
- **Step 0, verb `setup`, in the workflow's run**: the pod didn't come
  up. `pod up` or `pod check` failed, and `seen` holds what `pod logs`
  said. That is neither the app's nor the test's: it is the setup's. The
  fix is a `Pod` job on the workspace that fixes `.pod/` until
  `pod check` passes, then a bake.
- **Step 0, other verbs**: `shell`, `env` (a variable the journey reads
  isn't set in the pod), `seed` (`seed.run` failed), `as` (a persona's
  sign-in failed), and `setup` in a job's pod (the browser or a link
  failed). Each says what it saw.

## Each failure: fix the app, or update the test

Offer both, and say which you would pick and why:

- **Fix the app**: the app broke the journey's promise. Start a Code
  Change job on the repository whose code broke it; which one is the
  job's to find, from the workspace's page and the failed step. Its brief
  names the journey file, its claim, the step that failed, what was seen,
  and the frame.
- **Update the test**: the screen changed on purpose. A job claims the
  workspace's pod, edits `.pod/journeys/<name>.yaml`, plays that journey
  with `journeys { journeys: [<name>] }` until it passes, and saves it
  with `journeys { save: true }`. No bake.

Pick by what changed. Wording or layout that a recent merge changed on
purpose (its pull request's "Journeys" section says so, with the edit to
save) points to updating the test: that edit is the update. A promise
the app no longer keeps (an error on screen, a record not saved) points
to fixing the app. When you can't tell, say so and recommend fixing the
app. Wait for the person's choice before starting either.

## In a code change

The saved journeys describe the code on the default branches. A job that
changes a promise on purpose ("Sign in" becomes "Log in"), or adds a
feature a person would click through:

1. edits or writes the journey in its own pod, and plays it until it
   passes there;
2. never saves it: saved now, it would fail every other run until the
   pull request merges;
3. puts it in the pull request's description, under a **Journeys**
   heading: the count, and each journey it changed or added as a YAML
   diff, to be saved once the pull request merges.

## Writing a good one

- **One promise a file**, its `claim` a line a person would say. A few
  journeys that matter beat a suite: signing in, and the pages a person
  uses most.
- **Steps by what a person sees**: `tap: Invite`, `fill: { label: Email,
  value: … }`, `expect: { text: [...] }`. Use a selector only when there
  are no words.
- **Safe to play twice**: a job's pod keeps its data between runs. Use
  `{{ run }}` for anything unique (`new-{{ run }}@example.com`) and
  `seed.run` for a reset, as `check.sh` does.
- **What the backend did**, through a stub the pod runs:
  `check: { run: "curl -s localhost:8025/api/v1/search?query=to:new-{{ run }}@example.com", expect: { messages_count: 1 } }`.
- **Only dev values in a file**: the test user, the dev key. Read a
  value the pod sets with `{{ env.NAME }}`; never write it down. No
  journey needs a real secret: `.pod/` has none.
- A save refuses a folder that doesn't read: a journey with an unknown
  verb, a persona nobody defined, a fixture that isn't there, or no
  `links.json`.

## Safe

The pod is the boundary: a journey reaches only what the pod runs, and
`Pod`'s "stubs first" keeps outside services out of it. Never write a
journey that would reach a real outside service: a payment, mail or a
message to a real address, a post to a real account. Point it at the
stub instead, or leave that step out.
