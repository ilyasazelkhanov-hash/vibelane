import { randomUUID } from 'node:crypto';

export interface Job<T> {
  id: string;
  startedAt: number;
  done: boolean;
  result?: T;
  error?: unknown;
  promise: Promise<void>;
}

const MAX_JOBS = 20;

/** Keeps long-running work in memory so a client can poll it with a job_id. */
export class JobStore<T> {
  private jobs = new Map<string, Job<T>>();

  start(work: () => Promise<T>): Job<T> {
    const id = `job_${randomUUID().slice(0, 8)}`;
    const job: Job<T> = { id, startedAt: Date.now(), done: false, promise: Promise.resolve() };
    job.promise = work().then(
      (r) => {
        job.result = r;
        job.done = true;
      },
      (e: unknown) => {
        job.error = e;
        job.done = true;
      },
    );
    this.jobs.set(id, job);
    while (this.jobs.size > MAX_JOBS) {
      const oldest = this.jobs.keys().next().value;
      if (oldest === undefined) break;
      this.jobs.delete(oldest);
    }
    return job;
  }

  get(id: string): Job<T> | undefined {
    return this.jobs.get(id);
  }

  /** Waits until the job is done or the time is up. Returns true when done. */
  async wait(job: Job<T>, ms: number): Promise<boolean> {
    if (job.done) return true;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((r) => (timer = setTimeout(r, ms)));
    await Promise.race([job.promise, timeout]);
    clearTimeout(timer);
    return job.done;
  }
}
