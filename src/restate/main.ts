import * as restate from "@restatedev/restate-sdk";
import { env } from "../common/env.ts";
import { delivery } from "./delivery.ts";
import { ankusaInbox } from "./inbox.ts";
import { order } from "./order.ts";
import { webhooks } from "./webhooks.ts";

const available = { webhooks, delivery, inbox: ankusaInbox, order };

const services = env("SERVICES")
  .split(",")
  .map((name) => {
    const service = available[name as keyof typeof available];
    if (!service) throw new Error(`unknown service ${name}`);
    return service;
  });

await restate.serve({ services, port: 9080 });
console.log("restate-app listening on 9080:", env("SERVICES"));
