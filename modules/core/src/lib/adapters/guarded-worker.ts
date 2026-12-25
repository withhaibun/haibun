/**
 * The module a worker thread of a guarded process loads first, through `--import`: each isolate holds its own `net`, `fetch` and HTTP
 * client, so the worker installs the gate in its own isolate, holds the hosts its address states and puts its own connections in the zone.
 * It names the gate by its package, as a worker module does, so a worker that loads this module from source reads the built gate.
 */
import { guardWorker } from "@haibun/core/lib/adapters/egress-gate.js";

guardWorker(import.meta.url);
