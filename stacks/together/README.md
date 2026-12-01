# `together`: Ankusa at the edge, Restate as the handler

Ankusa faces the provider and is used as a black box: the published image, one
YAML file (`ankusa.yml`) and its npm SDK. Its HTTP sink targets Restate's
`send` endpoint, so a `202` means "recorded" and Restate owns the retries from
there. `AnkusaInbox.receive` (`src/restate/inbox.ts`) checks the sink's
signature with Ankusa's SDK and forwards to the `Order` virtual object under the
idempotency key Ankusa put in `x-ankusa-idempotency-key`.

```mermaid
flowchart LR
  P[provider] -->|"POST /webhooks/orders"| A["Ankusa: verify, dedupe, fsync"]
  A -->|"201"| P
  A -->|"HTTP sink to /restate/send/AnkusaInbox/receive"| I["AnkusaInbox.receive: check sink signature"]
  I -->|"send, idempotency key"| O["Order[order_id].onPaid"]
  O -->|"ctx.run reserve, ctx.run charge"| L[(ledger)]
  A -.->|"after 6 failed attempts"| D[(Ankusa DLQ)]
```

Start it, send one signed hook, look at the effects:

```sh
mise run up together
node harness/cli.ts send --stack together --event evt_demo --order ord_demo
curl -s '127.0.0.1:13000/effects?orderId=ord_demo'
```

Send the same command again: Ankusa answers `201` with `"duplicate":true` and the
effects do not change. Where to look: the Ankusa DLQ is
`curl -s 127.0.0.1:14002/v1/dlq`, the Restate admin API and UI are on
`127.0.0.1:19070`. The Restate ingress is not published: only Ankusa reaches it,
on the compose network. Stop it with `mise run down together`.
