import { getDocFromServer, runTransaction, serverTimestamp, updateDoc } from "firebase/firestore";
import type { DocumentReference } from "firebase/firestore";
import { closeAll, openClients } from "./lib/client.ts";
import type { BenchClient } from "./lib/client.ts";
import { parseArgs, readNumber, readTarget } from "./lib/env.ts";
import { describeEnvironment, writeResult } from "./lib/results.ts";
import { summarize, timed } from "./lib/stats.ts";
import type { Summary } from "./lib/stats.ts";
import { firstTasks, groupIdFor, loadDatasets, sameDoc } from "./lib/tasks.ts";

interface StrategyResult {
  strategy: "blind-write" | "read-modify-write" | "transaction";
  description: string;
  rounds: number;
  clients: number;
  latency: Summary;
  survivingEditsPerRound: number[];
  lostEditsTotal: number;
  attemptsPerRound: number[];
}

export interface ConcurrencyFile {
  environment: ReturnType<typeof describeEnvironment>;
  clients: number;
  rounds: number;
  totalWrites: number;
  results: StrategyResult[];
}

function tagsIn(description: string, round: number): number {
  return description.split("|").filter((part) => part.startsWith(`r${round}c`)).length;
}

async function finalDescription(ref: DocumentReference): Promise<string> {
  return String((await getDocFromServer(ref)).data()?.description ?? "");
}

export async function runConcurrency(argv?: readonly string[]): Promise<ConcurrencyFile> {
  const args = parseArgs(argv);
  const target = readTarget(args);
  const clientCount = readNumber(args, "clients", 5);
  const rounds = readNumber(args, "rounds", target === "live" ? 5 : 15);
  const datasets = loadDatasets(target);
  const groupId = groupIdFor(datasets, 100);
  const clients = await openClients(target, clientCount);
  let totalWrites = 0;

  try {
    const [, taskRef] = await firstTasks(clients[0].db, groupId, 2);
    const refs = clients.map((client) => sameDoc(client.db, taskRef));
    const reset = async (round: number) => {
      await updateDoc(refs[0], { description: `start r${round}`, updatedAt: serverTimestamp() });
      totalWrites += 1;
    };

    const strategies: StrategyResult[] = [];

    const run = async (
      strategy: StrategyResult["strategy"],
      description: string,
      edit: (client: BenchClient, ref: DocumentReference, tag: string, round: number) => Promise<number>,
      countSurvivors: (final: string, round: number) => number,
    ) => {
      const latency: number[] = [];
      const surviving: number[] = [];
      const attempts: number[] = [];
      for (let round = 0; round < rounds; round += 1) {
        await reset(round);
        const outcomes = await Promise.all(
          clients.map((client, index) =>
            timed(() => edit(client, refs[index], `r${round}c${index}`, round)),
          ),
        );
        for (const outcome of outcomes) latency.push(outcome.ms);
        attempts.push(outcomes.reduce((total, outcome) => total + outcome.value, 0));
        totalWrites += clientCount;
        surviving.push(countSurvivors(await finalDescription(refs[0]), round));
      }
      const lost = surviving.reduce((total, kept) => total + (clientCount - kept), 0);
      strategies.push({
        strategy, description, rounds, clients: clientCount,
        latency: summarize(latency), survivingEditsPerRound: surviving,
        lostEditsTotal: lost, attemptsPerRound: attempts,
      });
      console.log(
        `[concurrency] ${strategy.padEnd(18)} median=${summarize(latency).median} ms p95=${summarize(latency).p95} ms lost=${lost}/${rounds * clientCount} attempts/round=${attempts.join(",")}`,
      );
    };

    await run(
      "blind-write",
      "Every client overwrites the same field with its own value (updateDoc). Last write wins by design.",
      async (_client, ref, tag) => {
        await updateDoc(ref, { description: tag, updatedAt: serverTimestamp() });
        return 1;
      },
      (final, round) => (final.startsWith(`r${round}c`) ? 1 : 0),
    );

    await run(
      "read-modify-write",
      "Every client reads the field, appends its tag and writes it back without a transaction.",
      async (_client, ref, tag) => {
        const current = String((await getDocFromServer(ref)).data()?.description ?? "");
        await updateDoc(ref, { description: `${current}|${tag}`, updatedAt: serverTimestamp() });
        return 1;
      },
      tagsIn,
    );

    await run(
      "transaction",
      "Every client appends its tag inside runTransaction, which retries on contention.",
      async (client, ref, tag) => {
        let calls = 0;
        await runTransaction(client.db, async (transaction) => {
          calls += 1;
          const current = String((await transaction.get(ref)).data()?.description ?? "");
          transaction.update(ref, { description: `${current}|${tag}`, updatedAt: serverTimestamp() });
        });
        return calls;
      },
      tagsIn,
    );

    const result: ConcurrencyFile = {
      environment: describeEnvironment(target),
      clients: clientCount, rounds, totalWrites, results: strategies,
    };
    writeResult(target, "concurrency", result);
    return result;
  } finally {
    await closeAll(clients);
  }
}

if (import.meta.main) {
  runConcurrency().then(
    () => process.exit(0),
    (error: unknown) => {
      console.error(error);
      process.exit(1);
    },
  );
}
