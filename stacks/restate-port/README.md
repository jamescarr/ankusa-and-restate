# `restate-port`: Ankusa written in Restate, a plain worker behind it

The provider POSTs straight to Restate's ingress. The `Webhooks` service
verifies the signature, derives the dedupe key and forwards to `Delivery`, a
port of Ankusa's HTTP sink: same headers, same status map, same Standard Webhooks
signature, so the same worker runs behind both edges.

```mermaid
flowchart LR
  P[provider] -->|"POST /restate/call/Webhooks/orders"| R["Restate: journal the call"]
  R --> V["Webhooks.orders: verify, dedupe key"]
  V -->|"200"| P
  V -->|"send, idempotency key"| D["Delivery.deliver: retries, pause"]
  D -->|"HTTP, Ankusa's contract"| W[worker]
  W -->|"reserve, charge"| L[(ledger)]
```

Start it, send one signed hook, look at the effects:

```sh
mise run up restate-port
node harness/cli.ts send --stack restate-port --event evt_demo --order ord_demo
curl -s '127.0.0.1:13000/effects?orderId=ord_demo'
```

Where to look: the Restate admin API and UI are on `127.0.0.1:19070`; a delivery
that ran out of attempts shows up as a paused invocation
(`select * from sys_invocation where status = 'paused'` through `POST /query`).
The ingress is `127.0.0.1:18080`. Stop it with `mise run down restate-port`.
