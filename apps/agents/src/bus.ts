// Reads the four topics from the mirror node (about once a second each), checks every message's schema and who paid
// for it, stores it, and wakes the agents. Payer checks: requests from the buyer's agent, quotes from the insurer they
// name, decisions from the seller they name, evidence from the buyer, seller or recovery agent. The topics' submit
// key (set by scripts/setup-testnet.ts) already limits writers to the agents; this checks each message's role too.

import { TOPICS, type Config, type TopicName } from './config.js';
import { dateToTs, tsToDate, type Mirror } from './hedera.js';
import { SCHEMAS, type DecisionMsg, type EvidenceMsg, type QuoteMsg, type RequestMsg } from './messages.js';
import type { Store } from './store.js';

export interface Meta {
  topic: TopicName;
  seq: number;
  payer: string;
  consensusTs: string;
  consensusAt: Date;
}

interface ByTopic {
  requests: RequestMsg;
  quotes: QuoteMsg;
  decisions: DecisionMsg;
  evidence: EvidenceMsg;
}

type Handler<K extends TopicName> = (msg: ByTopic[K], meta: Meta) => unknown;

/** Why a message is not accepted from `payer`, or undefined when it is. */
export function payerProblem(cfg: Pick<Config, 'accounts'>, topic: TopicName, msg: ByTopic[TopicName], payer: string): string | undefined {
  const a = cfg.accounts;
  switch (topic) {
    case 'requests':
      return payer === a.buyer.id ? undefined : `request paid by ${payer}, not the buyer's agent`;
    case 'quotes': {
      const q = msg as QuoteMsg;
      const insurers = [a.sentinel.id, a.vanguard.id, a.alpha.id];
      if (!insurers.includes(q.insurer)) return `quote names an unregistered insurer ${q.insurer}`;
      return payer === q.insurer ? undefined : `quote for ${q.insurer} paid by ${payer}`;
    }
    case 'decisions': {
      const d = msg as DecisionMsg;
      if (d.seller !== a.seller.id) return `decision names an unknown seller ${d.seller}`;
      return payer === d.seller ? undefined : `decision for ${d.seller} paid by ${payer}`;
    }
    case 'evidence':
      return [a.buyer.id, a.seller.id, a.recovery.id].includes(payer) ? undefined : `evidence paid by ${payer}`;
  }
}

export class Bus {
  private readonly handlers: { [K in TopicName]: Handler<K>[] } = { requests: [], quotes: [], decisions: [], evidence: [] };
  private running = false;
  private readonly inFlight = new Set<Promise<unknown>>();

  constructor(
    private readonly cfg: Config,
    private readonly mirror: Mirror,
    private readonly store: Store,
    private readonly log: (line: string) => void,
  ) {}

  on<K extends TopicName>(topic: K, handler: Handler<K>) {
    this.handlers[topic].push(handler);
  }

  /** Starts polling. On the very first run each topic starts `backfillSeconds` back; after that it resumes. */
  start(pollMs = 1000, backfillSeconds = 120) {
    this.running = true;
    for (const topic of TOPICS) {
      if (!this.store.cursor(topic)) this.store.setCursor(topic, dateToTs(new Date(Date.now() - backfillSeconds * 1000)));
      void this.loop(topic, pollMs);
    }
  }

  async stop() {
    this.running = false;
    await Promise.allSettled([...this.inFlight]);
  }

  private async loop(topic: TopicName, pollMs: number) {
    while (this.running) {
      try {
        const got = await this.pollOnce(topic);
        if (got === 100) continue; // A full page: more is waiting.
      } catch (err) {
        this.log(`[bus] ${topic}: ${(err as Error).message}`);
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  /** Fetches and handles one page of new messages. Returns how many arrived. */
  async pollOnce(topic: TopicName): Promise<number> {
    const cursor = this.store.cursor(topic)!;
    const page = await this.mirror.topicMessages(this.cfg.topics[topic], cursor);
    for (const m of page) {
      this.accept(topic, m.contents, { topic, seq: m.sequence, payer: m.payer, consensusTs: m.consensusTimestamp, consensusAt: tsToDate(m.consensusTimestamp) });
      this.store.setCursor(topic, m.consensusTimestamp);
    }
    return page.length;
  }

  /** Validates and dispatches one message. Exposed for tests. */
  accept(topic: TopicName, contents: string, meta: Meta) {
    let json: unknown;
    try {
      json = JSON.parse(contents);
    } catch {
      return this.log(`[bus] ${topic} #${meta.seq}: not JSON, skipped`);
    }
    const parsed = SCHEMAS[topic].safeParse(json);
    if (!parsed.success) return this.log(`[bus] ${topic} #${meta.seq}: not a v1 ${topic} message, skipped`);
    const msg = parsed.data as ByTopic[typeof topic];
    const problem = payerProblem(this.cfg, topic, msg, meta.payer);
    if (problem) return this.log(`[bus] ${topic} #${meta.seq}: ${problem}; skipped`);
    this.store.saveMessage({ topic, seq: meta.seq, tradeId: msg.tradeId, payer: meta.payer, consensusTs: meta.consensusTs, body: msg });
    for (const h of this.handlers[topic] as Handler<typeof topic>[]) {
      const p = Promise.resolve()
        .then(() => h(msg as never, meta))
        .catch((err: Error) => this.log(`[bus] ${topic} #${meta.seq} handler failed: ${err.stack ?? err.message}`))
        .finally(() => this.inFlight.delete(p));
      this.inFlight.add(p);
    }
  }
}
