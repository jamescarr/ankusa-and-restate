# The four setups

One webhook workload, four ways to run it. A fake provider signs `order.paid` webhooks; the handler reserves stock and then charges the order; a ledger service counts how many times each of those two effects was executed [C89]. The setups differ in who faces the provider and who runs the handler.

|  | plain worker | Restate handler |
| --- | --- | --- |
| **Ankusa at the edge** | [`ankusa-only`](#ankusa-only) | [`together`](#together) |
| **Restate at the edge** | [`restate-port`](#restate-port) | [`restate-only`](#restate-only) |

Every claim here carries an id from [`claims.md`](claims.md); the drill values are in [`results.md`](results.md), and the longer argument is in [`comparison.md`](comparison.md). Every number comes from one run on one laptop, so read them as counts, not rates [C92].

## How to read the diagrams

The diagrams use Enterprise Integration Patterns notation, drawn with the `excalidraw-architecture` skill.

- **Lanes** say who owns a box: the provider, Ankusa's image, the Restate server, your own code, the effects.
- **Pipes** are where a hook or invocation is held durably. A pipe is a modelling choice: Restate's ingress and invocations are drawn as channels so that the failure path is visible.
- **Red pipe, red arrow** is where work waits when the next step is failing. For Ankusa that is its dead-letter queue, drained by a replay job [C15]. Restate does not call it a dead-letter queue: it pauses the invocation, and an operator resumes it [C47] [C49]. The diagrams draw the two the same way so they can be compared.
- **Numbers on arrows** follow one hook from the provider to the ledger.

Each diagram is `docs/architecture/<stack>.png`, with the `.excalidraw` scene you can open and edit at excalidraw.com, an `.svg` preview, and the `.spec.json` it is generated from. The spec is the source of truth: a rebuild overwrites hand edits to the scene.

```sh
node <skill-dir>/scripts/eip_excalidraw.mjs build docs/architecture/<stack>.spec.json --png --strict
```

## `ankusa-only`

![ankusa-only: Ankusa at the edge, a plain worker behind it](architecture/ankusa-only.png)

Ankusa verifies the hook before it stores it, commits it in one synced batch and answers `201` [C2] [C3] [C5]. Its dispatcher then posts a signed delivery to the worker, which checks the signature with Ankusa's npm SDK [C11] [C30]. A source with `dedupe:` answers a repeat with the original id and `"duplicate": true` [C7]. The worker keeps no idempotency table, so a redelivery re-executes [C76].

Run it: `mise run up ankusa-only`. It is 3 services and 32 lines of Ankusa config [C78] [C79].

What the drills showed:

- 20 forged hooks got `401` and left nothing: no dead letter, no quarantine entry [C63].
- A 9 MiB hook was refused with `413`; Ankusa's default cap is 8,000,000 bytes [C66] [C20].
- A crash between `reserve` and `charge` executed `reserve` twice [C67].
- With the worker down the provider still got `201`, the hook was dead-lettered, and a replay delivered it [C68].
- Killing Ankusa under load lost no acked hook; 19 of 200 orders had an effect executed twice in the recorded run [C75] [C76].

## `restate-port`

![restate-port: Ankusa written in Restate, a plain worker behind it](architecture/restate-port.png)

The provider posts straight to Restate. `Webhooks.orders` verifies the signature and derives the dedupe key after the call has been recorded [C37] [C39] [C83]. It sends to `Delivery.deliver`, a port of Ankusa's HTTP sink that emits Ankusa's headers and status map, so the same worker runs behind either edge [C82] [C90]. Restate supplies the retries, the pause when they run out, and idempotent sends [C47] [C41].

Run it: `mise run up restate-port`. It is 5 services; the port is 182 lines of TypeScript [C78] [C79]. Quarantine, rate limits and admission, the claim check, broker sinks, the archive, rate-limited replay jobs, tenant routing and the header storage policy are not ported [C80].

What the drills showed:

- 20 forged `call`s got `401`, 20 forged `send`s got `202`, and each left a failed invocation [C64].
- A 9 MiB hook was accepted and charged [C66].
- A crash between steps executed `reserve` twice, because the worker is the plain one [C67].
- With the worker down the `Delivery` invocation paused; resuming it the moment the container started paused it again, and resuming once the service was listening delivered the hook [C69] [C72]. The paused row had no failure message [C71].
- Killing the Restate server under load lost no acked hook; 2 orders had an effect executed twice in the recorded run [C75] [C76].

## `restate-only`

![restate-only: Restate at the edge and as the handler](architecture/restate-only.png)

The provider posts to Restate; `Webhooks.orders` forwards to an `Order` virtual object keyed by order id, which runs `reserve` and `charge` as two `ctx.run` steps in the execution log [C53] [C58]. One key's calls run serially, in arrival order [C52]. There is no worker and no Ankusa.

Run it: `mise run up restate-only`. It is 4 services [C79]. The ingress has no authentication of its own and expects a reverse proxy [C43].

What the drills showed:

- 20 forged `call`s got `401`, 20 forged `send`s got `202`, and each left a failed invocation [C64].
- A crash between steps executed `reserve` once, because completed steps are journaled [C67].
- With the handler down, a `send` was answered `202` and a `call` timed out at the provider's 5 s. Both invocations paused and charged once resumed, with no provider resend [C70].
- Killing the Restate server under load lost no acked hook; 2 orders had an effect executed twice in the recorded run [C75] [C76].

## `together`

![together: Ankusa at the edge, Restate as the handler](architecture/together.png)

Ankusa is a black box here: the published image, one YAML file and its npm SDK [C87]. Its HTTP sink posts to Restate's `send` endpoint for `AnkusaInbox/receive` [C85]. The inbox checks the sink's signature with Ankusa's SDK and forwards to the `Order` object under the key Ankusa put in `x-ankusa-idempotency-key` [C84] [C32]. The seam widens the SDK's 300 s timestamp tolerance to the idempotency retention, because Restate may run the handler long after Ankusa signed the delivery [C93] [C84]. The Restate ingress is not published to the host.

Run it: `mise run up together`. It is 5 services and a seam of 44 lines [C78] [C79].

What the drills showed:

- The forged-hook, oversize and surface results match `ankusa-only`: `401` and nothing kept, `413` for 9 MiB, the Restate ingress unreachable from the host [C63] [C65] [C66].
- A crash between steps executed `reserve` once [C67].
- With only the Restate handler down, Ankusa still answered `201`, nothing reached its dead-letter queue, and the `AnkusaInbox` invocation paused and charged once resumed [C73].
- With Restate itself down, Ankusa dead-lettered the hook; a replay charged it with `reserve` executed once [C74].
- Killing Ankusa under load lost no acked hook and, in the recorded run, no order had an effect executed twice. That is one run's count, not a property [C75] [C76].

## The drills side by side

| Drill | `ankusa-only` | `restate-port` | `restate-only` | `together` |
| --- | --- | --- | --- | --- |
| 01 happy path: status [C61] | `201` | `200` | `200` | `201` |
| 02 repeated event: flagged as duplicate [C62] | yes | no | no | yes |
| 03 forged hooks: kept afterwards [C63] [C64] | nothing | 20 failed invocations per mode | 20 failed invocations per mode | nothing |
| 04 ingress surface [C65] | admin path `404` | private handler `400` | private handler `400` | admin path `404`; Restate ingress refused |
| 05 9 MiB hook [C66] | `413` | accepted, charged | accepted, charged | `413` |
| 06 crash between steps: `reserve` executions [C67] | 2 | 2 | 1 | 1 |
| 07 downstream down [C68] [C69] [C70] [C73] [C74] | `201`, dead-lettered, replayed | `200`, paused, resumed | `send` `202`, `call` timed out; paused, resumed | `201`; handler down: paused; Restate down: dead-lettered, replayed |
| 08 edge killed under load: orders charged [C75] | 200 of 200 | 200 of 200 | 200 of 200 | 200 of 200 |
| 08 orders with an effect executed twice (one run) [C76] | 19 | 2 | 2 | 0 |

## Not shown

Restate clusters and host loss, power loss, throughput and latency, a Kafka handoff, Restate Cloud, and Ankusa's `wal.type: dual`. See [`comparison.md`](comparison.md#10-not-shown).
