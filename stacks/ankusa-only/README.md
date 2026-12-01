# `ankusa-only`: Ankusa at the edge, a plain worker behind it

Ankusa takes the provider's POST, verifies it, writes it to disk, answers `201`,
then delivers it to an HTTP worker with its own retries and dead-letter queue.
The worker is a 40-line `node:http` server (`src/worker/main.ts`) that checks
Ankusa's delivery signature with the `ankusa` npm SDK and calls the ledger.

```mermaid
flowchart LR
  P[provider] -->|"POST /webhooks/orders"| A["Ankusa: verify, dedupe, fsync"]
  A -->|"201"| P
  A -->|"HTTP sink, retries, DLQ"| W[worker]
  W -->|"reserve, charge"| L[(ledger)]
```

Start it, send one signed hook, look at the effects:

```sh
mise run up ankusa-only
node harness/cli.ts send --stack ankusa-only --event evt_demo --order ord_demo
curl -s '127.0.0.1:13000/effects?orderId=ord_demo'
```

Where to look: the dead-letter queue is `curl -s 127.0.0.1:14002/v1/dlq`, metrics
are `127.0.0.1:14002/metrics`, the ingest port is `127.0.0.1:14000`.
Stop it with `mise run down ankusa-only`.
