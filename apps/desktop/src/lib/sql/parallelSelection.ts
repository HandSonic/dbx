import type { SqlExecutionOutcome } from "./sqlExecutionOutcome";
import type { RawStatement } from "./sqlStatementRanges";

/**
 * The first result may be waiting for restoration from disk. Only fan out
 * once its execution has actually started. Resolving the signal in the
 * callback schedules siblings after queryStore registers the primary run.
 */
export async function runParallelSelection(statements: RawStatement[], run: (statement: RawStatement, onStarted?: () => void) => Promise<SqlExecutionOutcome>, stillCurrent: () => boolean): Promise<SqlExecutionOutcome> {
  let started!: () => void;
  const ready = new Promise<true>((resolve) => {
    started = () => resolve(true);
  });
  const first = run(statements[0]!, started);
  if (!(await Promise.race([ready, first.then(() => false)]))) return first;
  if (!stillCurrent()) return { status: "not-started", reason: "cancelled" };
  const outcomes = await Promise.all([first, ...statements.slice(1).map((statement) => run(statement))]);
  return outcomes.find((outcome) => outcome.status !== "started" || !outcome.ok) ?? outcomes[0]!;
}
