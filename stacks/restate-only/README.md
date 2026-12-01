# `restate-only`: Restate at the edge and as the handler

The provider POSTs to Restate's ingress; `Webhooks` verifies and forwards to a
`Order` virtual object keyed by order id. Its `onPaid` handler runs reserve and
charge as two journaled `ctx.run` steps. There is no worker and no Ankusa.

```mermaid
flowchart LR
  P[provider] -->|"POST /restate/call/Webhooks/orders"| R["Restate: journal the call"]
  R --> V["Webhooks.orders: verify, dedupe key"]
  V -->|"200"| P
  V -->|"send, idempotency key"| O["Order[order_id].onPaid"]
  O -->|"ctx.run reserve, ctx.run charge"| L[(ledger)]
```

Start it, send one signed hook, look at the effects:

```sh
mise run up restate-only
node harness/cli.ts send --stack restate-only --event evt_demo --order ord_demo
curl -s '127.0.0.1:13000/effects?orderId=ord_demo'
```

Where to look: the Restate admin API and UI are on `127.0.0.1:19070`, the ingress
on `127.0.0.1:18080`. `--mode send` makes the provider's call a `send` (answers
`202` once Restate has recorded it). Stop it with `mise run down restate-only`.
