---
name: Pod Setup
description: Set up a workspace in a pod, the app a person clicks through first and then whatever else can run beside it, and bake it, so every later job starts in seconds. Once a workspace has an image, work in it is Pod's.
parents:
  - Pod
claims:
  - text: The work leaves a ready image of the workspace, baked by this work.
    checks:
      - { type: stadeum/pods/baked, name: a ready image from this job's pod }
  - text: From that image, a signed-out browser gets into each app a person opens from the job's link to it (Open pod, and one for each other app), signs in as the test user and opens the pages a person would use, with no error page.
  - text: It asked the person for no secret and wrote none into a file.
  - text: The workspace's page draws each system and each connection between them, says how they fit together and how to run them, and says which repositories run in the pod and which are only source.
  - text: The workspace has saved journeys that pass on a pod from its image, or its page says why nothing in it runs in a browser.
---
A workspace with no image yet: a bare pod, its repositories cloned, and
nothing running. Set it up until a person can use it, then bake it. What
a pod is, its tools and how its addresses work are on `Pod`, the page
above this one: open it first if it isn't in front of you.

Done means: an image this work baked; from it, a person opens the app
from a button on their job card, signs in as the test user and clicks
through the pages they would use; the workspace has journeys, and they
pass on a pod from its image; no real secret asked for or written down;
and the workspace's page written, saying what runs and what is only
source. The bake saves `/workspaces/.pod` to strut, so it needs no pull
request.

## What runs

The app a person clicks through comes first: get it running end to end,
signed in and through the pages they would use. Then run every other
repository that can run beside it, wired to it. A change often spans
several (a frontend and its backend), and a job sees the whole of it
only where they all run.

Not every repository can run in a pod: a phone app, or one for a
platform the pod lacks. It stays as source, to read and change in pull
requests. That's fine, not a failure; the workspace's page says so.

How you get there is yours to judge. Nothing needs the person's
go-ahead first.

## The setup is in the connections

Each repository on its own is the easy part. What makes a workspace run
is how its repositories reach each other: the address one calls, the
queue or database they share, the webhook, and the setting in each that
points at the other. Find each one and wire it in `/workspaces/.pod`. Every
connection you wire is an arrow on the workspace's page.

## Working

- The workspace's repositories are the ones `claim` listed. `pod survey`
  reads them. Write the stack in
  `/workspaces/.pod`, beside them: it is the workspace's, not one
  repository's. A bare pod has the one strut keeps there already, when
  an earlier bake saved one: start from it. A workspace deleted and made
  again has none.
- `pod up`, then `pod status`. When something fails, read
  `pod logs <name> -n 100`, fix the config, and try again. Each try
  takes seconds.
- When a repository's own code is what fails in a pod (a build that
  removes a folder it could only empty, a tool it assumes is installed),
  work around it in `.pod/` so the setup goes on, and open a pull request
  on that repository with the lasting fix, saying which workaround it
  lets you remove.
- Stub what the workspace calls out to, and ask the person only for what
  nothing can stand in for (`Pod`'s rules of thumb).
- Look at it as a person would: from the links the person gets
  (`Pod`'s "The person's links"), signed out, in strut's browser
  (`browser/verify`, `browser/walkthrough`). Sign in as the test user and
  open the pages that matter. A page that answers isn't proof that it
  works.
- Write `.pod/check.sh` from what you saw, so `pod check` proves it at
  every bake. What it leaves behind is baked: make it safe to run twice,
  and leave the app as a person would find it.
- Write the first journeys while you click through, in
  `.pod/journeys/` (`Workspace User Journeys` says how): a few, not a suite.
  The test user signs in, and the pages a person would use open with
  their main text. `links.json` names each link's port. Play them with
  `journeys` until they pass. A workspace where nothing runs in a browser
  (a phone app alone) has none, and its page says why.
- Bake once `pod check` passes and it looks right. A bake starts again
  on a fresh machine, from the base image and `/workspaces` alone: it
  runs `pod up` and `pod check` there and keeps what they leave.
  Whatever you did by hand that isn't in `.pod/` (a global tool such as
  `yarn`, a system package, a database seeded, a variable set) won't be
  in the image: `setup.sh` or the `Dockerfile` installs it.
- The pod runs the runtime versions its repositories declare (`.nvmrc`,
  `.node-version`, `.tool-versions`, `engines`, `.python-version`, or
  the one their CI pins), not the base image's own, so their tests run
  as they do in their CI. `setup.sh` or the `Dockerfile` installs them.
- `setup.sh` runs in two places, and must work in both. In a bake, the
  git-ignored folders (`node_modules`, a build's output) aren't there:
  setup makes them. In a pod from an image, they may be mount points
  (kept in memory): empty one, never remove it. Try it from scratch
  before you bake.
- Starting a bake ends your turn, as its answer says: don't sleep or
  poll. Strut gives the job a turn once the image is ready or failed,
  having saved `/workspaces/.pod` to strut as the workspace's next
  version, so every later bare pod starts from it. `.pod/` goes in no
  repository and no pull request. A failed image's reason is the error
  the bake's own `pod up` hit: fix that in `.pod/` and bake again.
- Once the image is ready, save the journeys: `journeys { save: true }`.
  A bake never saves them. Last, with the page written, `release` the pod
  and run the `stadeum/pods/journeys` workflow on the workspace: it plays
  them on a fresh pod from the image, and they pass there before the work
  is done. One that fails there is fixed in a pod claimed again.

## The workspace's page

`<workspace> workspace` (`hive workspace`) is what the next job or a
person most needs: how the workspace's systems fit together, and what to
set up to run them. The bake writes it, because that is when it's proven:
in the turn strut gives the job once the image is ready, pass it to `bake`
with `status: true`, its whole text as `page`. It holds, in this order:

- a diagram of the systems, in a `mermaid` block. Each arrow is a real
  connection (an HTTP route, a queue, a webhook, a shared database),
  labelled with the setting that points it;
- the system in words: how the parts fit together;
- how to run it: the services and ports, the apps a person opens and
  where each one's link lands, the test user, and what broke and how it
  was fixed;
- what runs in the pod and what is only source, and why.

It sits under `Pod`, and under `Codebase` when the box has one. A pod
released without a bake leaves no page. The workspace holds its
repositories; for one the box doesn't know, list them on the page too. An old `<workspace> pod` page goes once the page is
written: read it first and fold in what still holds.
