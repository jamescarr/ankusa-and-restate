# Ankusa and Restate

A reply to the Ankusa launch post said "I just use Restate, lol". This document runs that claim as an experiment: one webhook workload on four stacks, eight failure drills on each, and every sentence below tied to a row of [`claims.md`](claims.md), written `[C7]`. The drill tables are in [`results.md`](results.md).

Ankusa is 0.x [C25]; the stacks run `jamescarr/ankusa:0.7.0` as a black box, with its own YAML and its npm SDK [C87]. Restate is 1.8.1, self-hosted, single node [C87]. Nothing here was run against Restate Cloud.

## 1. Answer

Ankusa and Restate overlap on who faces the provider and not on who runs the handler: Ankusa takes the hook, stores it and hands it on, and says "Ankusa never knows your job system" [C18], while Restate runs the handler as a durable function whose steps are stored in an execution log [C53]. At the edge, Ankusa verified before it stored, so 20 forged hooks left no dead letter, no quarantine entry and no stored hook [C63], while Restate recorded the call first and verified in the handler, so 20 forged `send`s were answered `202` and left 20 failed invocations [C64]; at the handler, a crash between two steps repeated the first step behind a plain worker and did not behind Restate [C67]. Used together, with Ankusa at the edge and a Restate handler behind it, every drill passed, and the two outages that matter landed in two different places: a down handler paused a Restate invocation and left Ankusa's dead-letter queue empty, a down Restate sent the hook to Ankusa's dead-letter queue, from which a replay charged it [C73] [C74].

## 2. The 2×2

|  | plain worker | Restate handler |
| --- | --- | --- |
| **Ankusa at the edge** | `ankusa-only` | `together` |
| **Restate at the edge** | `restate-port`: "Ankusa written in Restate" | `restate-only`: "I just use Restate" |

All four run the same order event, the same fake provider and the same ledger, which counts how often each side effect was executed [C89]. The worker behind `ankusa-only` and `restate-port` is the same code, because the port's `Delivery` emits Ankusa's delivery contract [C90].

```mermaid
flowchart LR
  subgraph S1["ankusa-only"]
    p1([provider]) --> a1["Ankusa"] --> w1["worker"] --> l1[("ledger")]
  end
  subgraph S2["together"]
    p2([provider]) --> a2["Ankusa"] -->|"send"| i2["Restate: AnkusaInbox"] --> o2["Restate: Order"] --> l2[("ledger")]
  end
  subgraph S3["restate-port"]
    p3([provider]) --> r3["Restate: Webhooks"] --> d3["Restate: Delivery"] --> w3["worker"] --> l3[("ledger")]
  end
  subgraph S4["restate-only"]
    p4([provider]) --> r4["Restate: Webhooks"] --> o4["Restate: Order"] --> l4[("ledger")]
  end
```

## 3. Ankusa written in Restate

**What the port is.** `restate-port` replaces Ankusa's edge and HTTP sink with two Restate services, `Webhooks` and `Delivery`. The port is five files and 182 lines of code (`webhooks`, `signatures`, `sources`, `hook`, `delivery`), against 32 lines of Ankusa config for the same edge, and the stack has 5 services where `ankusa-only` has 3 [C78] [C79]. The retry policy and the retention are set to mirror the Ankusa stacks: 6 attempts from 1 s to 4 s, and a 3-day window [C86].

**What Restate supplied.**

- The call is recorded before the handler runs. Restate documents that "HTTP headers that reach the ingress port are persisted in Restate's invocation journal" [C39], and with the handler down a `send` was still answered `202` and the hook was charged after the handler came back [C70].
- Retries, and a stop at the end of them. Restate "retries failed invocations according to a retry policy" and on exhaustion can pause the invocation until it is resumed by hand [C47]; the paused `Delivery` invocation, once resumed, delivered the hook [C69].
- Idempotent sends. Restate keeps an idempotent request's response for 24 hours by default and "doesn't re-execute the request" for a repeat key [C41]; the port forwards under a key derived from the provider's delivery id [C83], and three sends of one event in sequence and five of another at once executed each effect once [C62].
- Pause and resume, and SQL over invocations [C49] [C51]. The port lists paused deliveries with one SQL query and resumes each with a `PATCH` [C82].

**What had to be written.**

- Signature verification. Restate's documentation puts it in the handler: "Verify the sender's signature before processing the request." [C37] The port hand-writes Standard Webhooks and GitHub verification so the timestamp can be judged against a journaled clock [C81].
- The dedupe key and the forward under it [C40] [C83].
- The delivery contract and the status map: the port sends Ankusa's headers and copies its list of permanent statuses [C11] [C12] [C82].
- Listing and resuming dead letters, as above [C82].

**What was not ported.** Quarantine [C10], rate limits and admission [C8] [C9], the claim check [C19], broker sinks [C21], the archive and rate-limited replay jobs [C15] [C91], tenant routing [C22], the header storage policy and forwarded provider headers [C23]. None is in `src/restate/` [C80].

## 4. Drill results

The tables are in [`results.md`](results.md); each drill ran on all four stacks.

- **01 happy path.** A signed hook from each of two sources was accepted and charged once on every stack, `201` from Ankusa and `200` from a Restate `call` [C61]. The difference is Ankusa's contract: `201` is its only committed response [C2].
- **02 provider retries.** Three sends of one event in sequence, and five of another at once, executed each effect once on every stack [C62]. Ankusa flagged the repeat as a duplicate; the Restate edges returned the same id without a flag [C62] [C7].
- **03 forged hooks.** Twenty hooks signed with the wrong secret: Ankusa answered `401` and kept nothing [C63] [C5]; Restate answered `401` to a `call`, `202` to a `send`, and kept a failed invocation for each [C64]. No forged order reached the worker or the ledger on any stack [C63] [C64].
- **04 attack surface.** A request for Ankusa's admin API on the ingest port got `404` [C65]. On the Restate edges a private handler answered `400` [C65], and in `together` the Restate ingress was not reachable from the host [C65]; Restate's ingress has no authentication of its own and expects a reverse proxy [C43], and a service can be made private to it [C44].
- **05 oversize.** A 2 MiB hook went through everywhere; a 9 MiB hook was refused `413` by Ankusa and accepted and charged by Restate [C66]. Ankusa's default cap is 8,000,000 bytes [C20]; the run does not establish where Restate's limit is.
- **06 crash between steps.** The worker dies after `reserve` and before `charge`. Behind a plain worker `reserve` was executed twice; behind Restate, once [C67]. This is the stored execution log doing its job [C53], for a crash between two steps that had completed [C67].
- **07 downstream down.** With the worker down, Ankusa answered `201`, dead-lettered the hook and a replay delivered it [C68]; the port's `Delivery` paused and resumed [C69]. With the Restate handler down, `send` was answered `202` and `call` timed out at the provider's 5 s, and both paused and charged once resumed [C70]. Two details of the pause: the paused row had no failure message [C71], and resuming the moment the container started paused it again, while resuming once the service was listening worked [C72].
- **08 edge killed under load.** 200 hooks, 8 at a time, with the edge killed with `SIGKILL` after 50 acks (Ankusa in `ankusa-only` and `together`, the Restate server in the other two): every order was charged on every stack, so no acked hook was lost [C75]. The providers resent 72 to 96 hooks [C77]. In the recorded run some orders had an effect executed twice on `ankusa-only` (19), `restate-port` (2) and `restate-only` (2), and none on `together`; the drill does not isolate why, and the counts are from one run, not a rate [C76].

## 5. Capabilities

Each cell is one of `built in`, `config`, `your code`, `absent`.

| Row | Ankusa 0.7.0 | Restate 1.8.1, self-hosted |
| --- | --- | --- |
| Provider endpoint | `config`: `/webhooks/:source` [C1] | `built in`: any public handler at `/restate/call` or `/restate/send` [C33]; the dedicated webhook URLs are Restate Cloud only, in preview, 1 MiB and 100 requests per second [C35] [C36] |
| Signature verification | `config`: presets and schemes, `401` and nothing stored on failure [C6] [C5] | `your code`: the handler verifies, after the call is recorded [C37] [C38]; headers reaching the ingress are persisted [C39]; drill 03 [C64] |
| What the ack means | `built in`: `201` after the store's synced commit [C2] [C3] | `built in`: `send` answers `Accepted` [C34]; `call` answers the handler's result [C33]; a single node "fsyncs committed data to disk before acknowledging network messages" [C45] |
| Ack while the handler is down | `built in`: `201`, then the dead-letter queue [C68] | `built in`: `send` `202`; `call` ran past the provider's 5 s and still completed [C70] |
| Provider retries | `config`: `dedupe:` per source, 72 h by default [C7] | `your code`: an idempotency key from the sender or from the handler's send [C40]; 24 h retention by default [C41]; drill 02 [C62] |
| Admission and rate limits | `config`: per client address, node, source and tenant [C8] [C9] | `absent` at the ingress: concurrency limits; "Planned follow-ups include throttling and rate limits" [C46] |
| Ingress surface | `built in`: catch URLs; admin API on its own port [C1] [C28]; drill 04 [C65] | `config`: `ingressPrivate` for a service [C44]; no authentication of its own, "by design" [C43] |
| Body size | `config`: `http.max_body_bytes` 8,000,000; a 9 MiB hook got `413` [C20] [C66] | a 9 MiB hook was accepted and charged; the limit is not established here [C66] |
| Delivery to brokers | `built in`: Kafka, RabbitMQ, NATS JetStream, SQS, Pub/Sub, Redis, HTTP [C21] | `your code`: a handler, as `Delivery` in this repo [C82] |
| Retries | `config`: per-source policy, 24 h by default, a circuit breaker [C13] [C14] | `config`: invocation policy, default 70 attempts then pause [C47]; a per-`ctx.run` policy [C48] |
| Dead letters and replay | `built in`: `GET /v1/dlq`, durable rate-limited replay jobs that keep the hook's keys [C15] [C16] | `built in`: paused invocations resumed by hand, completed ones restarted as new, found with SQL [C49] [C50] [C51]; no rate-limited job in the port [C80] |
| Per-key order | `config`: opt-in ordering lanes [C17] | `built in`: a Virtual Object runs one key's calls "serially" [C52] [C58] |
| Durable multi-step handlers | `absent`: "Ankusa never knows your job system" [C18] | `built in`: `ctx.run` steps in an execution log [C53]; drill 06 [C67] |
| Claim check for large bodies | `built in` for queue sinks [C19] | `absent` from the documentation index [C60] |
| Quarantine | `config`: `on_verify_failure: quarantine` [C10] | `your code`, and not in the port [C80] |
| Tenants | `config`: a catch URL and a quota per customer [C22] | `your code`, and not in the port [C80] |
| Host loss | `config`: `wal.type: dual`, or backups [C4] [C27] | `config`: a cluster whose log is replicated across nodes [C54]; not drilled |

Facts that are not capabilities:

| Row | Ankusa 0.7.0 | Restate 1.8.1, self-hosted |
| --- | --- | --- |
| Footprint | 3 services in `ankusa-only` [C79] | 4 services in `restate-only` [C79] |
| License | Apache-2.0 [C24] | server BSL 1.1, with a "Public Restate Platform Service" restriction, Apache-2.0 four years after release [C55]; the TypeScript SDK is MIT [C56] |
| Maturity | 0.x [C25] | 1.8, with a managed cloud [C57] |

## 6. Pros and cons

**Where Ankusa is stronger**

- It verifies before it stores: forged hooks leave nothing behind [C63], where Restate keeps a failed invocation for each [C64].
- Admission control and tenant quotas sit at the edge, charged after verification [C8] [C9]; Restate's ingress has concurrency limits and plans rate limits [C46].
- A provider-facing contract: one committed status, a flagged duplicate, a documented dedupe window [C2] [C7] [C62].
- Broker sinks and the claim check are built in [C19] [C21]; Restate's documentation index lists no claim check [C60].
- Durable, rate-limited replay jobs, and quarantine for a hook that fails verification [C15] [C10].
- A smaller surface by default: catch URLs only, with the admin API on its own port [C28] [C65]; Restate's ingress has no authentication of its own [C43].

**Where Ankusa is weaker**

- It does not run the handler [C18], so a crash between two steps repeated the first on a plain worker [C67].
- Delivery is at-least-once and the worker has to dedupe [C26]; after the edge kill the plain worker behind Ankusa had 19 orders with an effect executed twice [C76].
- It is 0.x [C25]; Restate is at 1.8 [C57].
- Its default body cap refused a 9 MiB hook [C20] [C66].

**Where Restate is stronger**

- The handler's steps are stored, so a crash between completed steps did not repeat them [C53] [C67].
- One key's calls run serially, in arrival order [C52].
- Pause, resume, restart-as-new and SQL over invocations are part of the system [C49] [C50] [C51].
- With one system for edge and handler, `restate-only` is 4 services against `together`'s 5 [C79].
- A 9 MiB hook was accepted and processed [C66].
- A cluster replicates its log [C54].

**Where Restate is weaker**

- The edge records first and verifies in the handler [C37] [C39], so forged `send`s were answered `202` and kept as failed invocations [C64].
- The ingress has no authentication of its own and persists the headers that reach it [C43] [C39].
- No rate limits at the ingress [C46]; the webhook-specific features are Restate Cloud only, in preview [C35].
- Everything the port needs is yours to write: 182 lines for signatures, dedupe and the delivery contract, and none of quarantine, admission or claim check [C78] [C80].
- A paused invocation's row carried no failure message, and resuming before the endpoint was up paused it again [C71] [C72].
- After the Restate server was killed under load, 2 orders in `restate-only` had an effect executed twice in the recorded run [C76]. That fits a step that was in flight when the server died running again; the drill does not isolate it, and it means a step's side effect still wants its own idempotency key downstream (inference, not tested).
- The server is BSL 1.1 [C55].

## 7. The post's four lessons

| Lesson [C29] | Ankusa | Restate |
| --- | --- | --- |
| A bus outage cannot cost hooks | The hook is committed before the `201` [C2] [C3]; with the worker down the provider still got `201` and the hook reached the dead-letter queue [C68]; no acked hook was lost in the kill drill [C75] | The call is recorded before the handler runs [C39] [C70]; a single node fsyncs before acknowledging [C45]; no acked hook was lost in the kill drill [C75] |
| Large payloads | A queue sink moves a body over `inline_max_bytes` to an object store [C19]; the default cap is 8,000,000 bytes [C20] | A 9 MiB hook was accepted in the drill [C66]; no claim check in the documentation index [C60] |
| Replay during downstream outages | A durable, rate-limited job that keeps the hook's keys [C15] [C16]; it delivered the hook [C68] | A paused invocation resumed by hand, or a completed one restarted as new [C49] [C50]; it delivered the hook [C69] [C70] |
| Throttling a customer | A tenant quota answers `429` with `Retry-After` [C9] [C22] | Concurrency limits per scope; rate limits are "planned" [C46] |

## 8. Together

**The seam.** The only place the two systems touch is `stacks/together/ankusa.yml`, whose sink posts to Restate's `send` endpoint for `AnkusaInbox/receive`, and `inbox.ts`, 44 lines, which checks the sink's signature with Ankusa's SDK and forwards to `Order` [C85] [C84] [C78]. Ankusa's SDK receivers refuse an unsigned delivery [C30], and the sink's egress policy needs `allow_insecure_http` and `allow_hosts` for an `http` target on the compose network [C31].

**Why `send`.** A `send` is answered `Accepted` [C34]. In `restate-only` a provider's 5 s timeout on a `call` did not stop the invocation, which paused and charged once resumed [C70], and Ankusa's sink timeout in this stack is also 5 s [C85]; a `send` gives Ankusa an answer that means "recorded" and leaves the retries to Restate.

**The idempotency key's path.** Ankusa puts `x-ankusa-idempotency-key` on every delivery and keeps it on a replay [C11] [C32] [C16]. `inbox.ts` reads it and sends to the `Order` object under it [C84], and Restate treats a repeat of that key within its retention as the same request [C41]. The `send` into `AnkusaInbox` is different: Restate's ingress gives a call that carries no `Idempotency-Key` a random one, which "does **not** introduce cross-request deduplication" [C42], and the headers Ankusa documents for its sink do not include an `Idempotency-Key` [C11]. A redelivery from Ankusa therefore runs the inbox again, and the dedupe happens at the `Order` send. Three sends of one event in sequence and five of another at once executed each effect once [C62], and a replay after Restate was down executed `reserve` once [C74].

**Who retries, and where a dead letter lands.**

| Outage | Ankusa | Restate |
| --- | --- | --- |
| Handler down | answered `201`, dead-lettered nothing [C73] | retried under its policy [C47], then the `AnkusaInbox` invocation paused; resumed once the service was listening, it charged [C73] [C72] |
| Restate down | retried, then dead-lettered the hook; a replay charged it with `reserve` executed once [C74] | nothing to retry |

The sink's retry policy is 6 attempts from 1 s to 4 s [C85]; that is the demo setting, and Ankusa's default is 24 hours [C13].

One gap between the two columns: a terminal failure in the inbox after Restate has answered `202` (a `401` or a `422`) would show only among Restate's failed invocations, not in Ankusa's dead-letter queue. The Restate `send` answered `202` while 20 forged invocations failed [C64], and Ankusa dead-letters on the sink's answer [C12]. This is an inference from those two rows; it was not drilled in `together`.

**The one setting to align.** Restate's `idempotencyRetention` has to cover every way the same hook can reach `Order.onPaid` again. Automatic redelivery is bounded by Ankusa's retry horizon, 24 hours by default [C13]; the 72 h `dedupe:` window only governs provider repeats at ingest [C7]. A replay is run by an operator, can be of any age, and keeps the hook's `idempotency_key` [C16] [C91]; Ankusa signs each delivery when it sends it, so a replayed one is signed afresh and the inbox's signature window does not stop an old one [C94]. Restate's default retention is 24 h [C41] and the option is per service [C59]; the stacks set 3 days [C86]. Past the retention Restate no longer holds the key, so a replay older than it would arrive as a new request and run its effects again; that was not drilled, and replays older than the retention need a dedupe in the handler. The seam widens a second window to the same number: the SDK's timestamp tolerance defaults to 300 s [C93], but the delivery was signed when Ankusa sent it and Restate may run the handler much later, so `inbox.ts` sets it to the retention [C84]. In the Restate edge, the provider's timestamp is judged at the handler's first execution, not on arrival [C88].

## 9. Which one, when

- **Ankusa alone**, when the handler is somebody else's job system and the problem is the edge: forged hooks, quotas, brokers, large bodies, replay [C63] [C8] [C21] [C19] [C15]. Plan for at-least-once: the worker has to dedupe [C26] [C76]. It is 0.x [C25].
- **Restate alone**, when the edge is thin and the work behind it has steps, state or per-key order [C53] [C52] [C67]. You write the verification and the dedupe, you put a proxy in front of the ingress, and you accept that an unverified hook is recorded first [C37] [C43] [C64].
- **Both**, when you want Ankusa's edge and Restate's handler: Ankusa verifies, dedupes and absorbs an outage of Restate [C74], Restate runs the steps and absorbs an outage of the handler [C73]. In the recorded kill run it was the one stack with no effect executed twice; that is one run's count, not a property [C76]. The price is a seam of 44 lines and one more service [C78] [C79].

## 10. Not shown

Restate clusters and host loss [C54]; power loss; Restate Cloud's incoming webhooks, covered from their documentation only [C35]; throughput and latency; a Kafka handoff, with Ankusa's Kafka sink into a Restate Kafka subscription; Ankusa `wal.type: dual` [C4]. The Restate ingress limit on body size. What a Restate edge does with a hook recorded during a handler outage longer than its 300 s timestamp tolerance, given that the timestamp is judged at the first execution [C88].

## 11. Versions

- Images: `jamescarr/ankusa:0.7.0`, `docker.restate.dev/restatedev/restate:1.8.1`, `curlimages/curl:8.23.0`, with the digests in the Images table of [`results.md`](results.md) [C87].
- Packages: `@restatedev/restate-sdk` 1.18.4, `ankusa` 0.6.0, `standardwebhooks` 1.3.0 [C87].
- Run: 2026-12-01, on one Apple M4 Pro laptop, macOS 26.6.2, OrbStack 2.2.4, Docker 29.8.2 [C92]. Functional observations, not performance claims.
