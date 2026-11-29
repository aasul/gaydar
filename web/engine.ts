export type Question = { id: string; prompt: string; detail: string; options: string[];
  kind: 'graded' | 'nominal' | 'aside' };
export type Bank = { version: string; dimensions: string[]; questions: Question[] };
export type Marginal = { mean: number; low: number; high: number; bins: number[] };
export type Candidate = { question: number; gain: number; utility: number };
export type History = Candidate & { reply: 'skip' | 'unsure' | { answer: number };
  predictive: number | null; entropy: number; information: number; ess: number; points: number; drift: number };
export type Likelihood = { axis: number; x: number[]; curves: number[][]; labels: string[] };
export type Stop = 'converged' | 'budget' | 'pool' | 'manual';
export type Snapshot = {
  question: number | null; order: number[]; answered: number; limit: number; min_result: number;
  stop: Stop | null; entropy: number; information: number; prior_entropy: number; ess: number; points: number;
  initial_points: number; min_ess: number; refinements: number; dimensions: Marginal[]; index: Marginal | null;
  candidates: Candidate[]; history: History[]; likelihood: Likelihood | null; bytes: number;
  evaluations: number; updates: number;
};
type Calls = {
  item_bank: { args: []; data: Bank };
  reset: { args: [seed: number, points: number]; data: Snapshot };
  answer: { args: [question: number, reply: number]; data: Snapshot };
  finish: { args: []; data: Snapshot };
  likelihood: { args: [question: number]; data: Likelihood | null };
};
type Op = keyof Calls;
export type Request = { id: number; op: Op; args: number[] };
export type Response<T = unknown> = { id: number; data: T; ms: number; memory: number };
export type WorkerResponse = Response | { id: number; error: string };

type Job = { resolve: (r: Response) => void; reject: (e: Error) => void };

export class Engine {
  private worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  private jobs = new Map<number, Job>();
  private id = 0;
  private error?: Error;

  constructor() {
    this.worker.addEventListener('message', ({ data }: MessageEvent<WorkerResponse>) => {
      const job = this.jobs.get(data.id);
      if (!job) return;
      this.jobs.delete(data.id);
      if ('error' in data) job.reject(new Error(data.error));
      else job.resolve(data);
    });
    this.worker.addEventListener('error', () => {
      this.error = new Error('The inference worker could not start.');
      for (const job of this.jobs.values()) job.reject(this.error);
      this.jobs.clear();
    });
  }

  call<K extends Op>(op: K, ...args: Calls[K]['args']): Promise<Response<Calls[K]['data']>> {
    if (this.error) return Promise.reject(this.error);
    const id = ++this.id;
    return new Promise<Response>((resolve, reject) => {
      this.jobs.set(id, { resolve, reject });
      this.worker.postMessage({ id, op, args } satisfies Request);
    }) as Promise<Response<Calls[K]['data']>>;
  }
}
