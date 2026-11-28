import type { TextLang } from "./textLanguage";
import { MAX_SOURCE_CHARS, planTranslation, type TranslationJob } from "./translationPlan";

export interface WorkerDeps {
  claimJobs(limit: number): Promise<TranslationJob[]>;
  reserveBudget(chars: number): Promise<boolean>;
  translate(text: string, sourceLang: TextLang, targetLang: TextLang): Promise<string>;
  saveTranslation(input: {
    entityType: string;
    entityId: string;
    field: string;
    targetLang: TextLang;
    sourceLang: TextLang;
    sourceHash: string;
    text: string;
  }): Promise<void>;
  finishJob(input: {
    entityType: string;
    entityId: string;
    field: string;
    version: number | string;
    ok: boolean;
    error: string | null;
    keepLangs: TextLang[];
  }): Promise<void>;
  errorLabel(error: unknown): string;
  /** Stop starting new work after this many ms (serverless time limit). */
  deadlineMs?: number;
  now?: () => number;
}

export interface WorkerResult {
  jobs: number;
  translated: number;
  skipped: number;
  failed: number;
  budgetExhausted: boolean;
}

/** Translate due jobs. Each job ends either done (job removed) or retried later. */
export async function runTranslationWorker(deps: WorkerDeps, limit = 20): Promise<WorkerResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  const deadline = deps.deadlineMs ?? 45_000;
  const result: WorkerResult = {
    jobs: 0,
    translated: 0,
    skipped: 0,
    failed: 0,
    budgetExhausted: false,
  };

  const jobs = await deps.claimJobs(limit);
  result.jobs = jobs.length;

  for (const job of jobs) {
    const key = { entityType: job.entity_type, entityId: job.entity_id, field: job.field };
    const plan = await planTranslation(job);
    let error: string | null = null;

    if (result.budgetExhausted || now() - started > deadline) {
      error = result.budgetExhausted ? "budget_exhausted" : "deadline";
    } else {
      for (const task of plan.tasks) {
        if (task.sourceText.length > MAX_SOURCE_CHARS) {
          error = "too_long";
          break;
        }
        if (!(await deps.reserveBudget(task.sourceText.length))) {
          result.budgetExhausted = true;
          error = "budget_exhausted";
          break;
        }
        try {
          const text = await deps.translate(task.sourceText, task.sourceLang, task.targetLang);
          await deps.saveTranslation({
            ...key,
            targetLang: task.targetLang,
            sourceLang: task.sourceLang,
            sourceHash: task.sourceHash,
            text,
          });
          result.translated += 1;
        } catch (e) {
          error = deps.errorLabel(e);
          break;
        }
      }
    }

    if (error) result.failed += 1;
    else if (plan.tasks.length === 0) result.skipped += 1;

    await deps.finishJob({
      ...key,
      version: job.version,
      ok: error === null,
      error,
      keepLangs: plan.keepLangs,
    });
  }

  return result;
}
