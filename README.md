# Ankusa and Restate

A reply to [Introducing Ankusa](https://james-carr.org/posts/2026-11-28-introducing-ankusa-the-webhook-ingestion-framework-i-always-wanted-to-build/)
said: "I just use Restate, lol." This repo takes that seriously. It runs one
webhook workload four ways, breaks each of them the same eight ways, and writes
down what happened.

The workload: a fake provider signs `order.paid` webhooks; a handler reserves
stock and charges the order, two side effects recorded in a small ledger service
that counts how often each one was applied.

|  | plain worker | Restate handler |
| --- | --- | --- |
| **Ankusa at the edge** | [`ankusa-only`](stacks/ankusa-only) | [`together`](stacks/together) |
| **Restate at the edge** | [`restate-port`](stacks/restate-port): "Ankusa written in Restate" | [`restate-only`](stacks/restate-only): "I just use Restate" |

Ankusa is a black box here: the published image `jamescarr/ankusa:0.7.0`, one
YAML file per stack, and its npm worker SDK. Nothing in this repo builds it or
depends on its source.

## Run it

Prerequisites: Docker, [mise](https://mise.jdx.dev) (`mise install`), and `npm ci`.

```sh
mise run up together
node harness/cli.ts send --stack together --event evt_demo --order ord_demo
# 201 {"id":"...","status":"accepted"}
curl -s '127.0.0.1:13000/effects?orderId=ord_demo'   # reserve and charge, attempts: 1
mise run down together
```

Run the failure drills, one stack or all four (about ten minutes for all):

```sh
mise run drill together      # or: mise run drill          (all four)
mise run report              # regenerate docs/results.md from results/
mise run check               # typecheck and the signature unit tests
```

The drills use host ports `14000`, `14002`, `18080`, `19070` and `13000`, all on
`127.0.0.1`. If the Docker VM's clock is stale (it can be after the host sleeps),
every signed hook fails its timestamp check; `mise run up` stops with the command
that resyncs it.

## Read it

- [`docs/setups.md`](docs/setups.md): each of the four setups with an Excalidraw diagram, what it is and what the drills showed. The diagrams and their specs are in [`docs/architecture/`](docs/architecture).
- [`docs/comparison.md`](docs/comparison.md): the comparison, with every claim sourced.
- [`docs/results.md`](docs/results.md): the drill results, generated from `results/`.
- [`docs/claims.md`](docs/claims.md): the register behind each sentence of the comparison.
