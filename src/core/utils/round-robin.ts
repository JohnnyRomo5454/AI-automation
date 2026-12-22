import { MemoryStore, type StateStore } from "./store.js";

/**
 * Takes turns between candidates. It remembers who was last, not a position, so
 * adding or pausing people does not skip or repeat anyone.
 */
export class RoundRobin {
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: StateStore = new MemoryStore(), private readonly key = "round-robin") {}

  /** `candidates` must always come in the same order. Returns undefined when it is empty. */
  next(candidates: readonly string[]): Promise<string | undefined> {
    // One at a time: two leads arriving together must not get the same person.
    const turn = this.last.then(() => this.take(candidates));
    this.last = turn.catch(() => undefined);
    return turn;
  }

  private async take(candidates: readonly string[]): Promise<string | undefined> {
    const order = (await this.store.get<string[]>(this.key)) ?? [];
    // Whoever has waited the longest goes first; people who never had a turn go before everyone.
    const chosen = [...candidates].sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
    if (chosen !== undefined) await this.store.set(this.key, [...order.filter((id) => id !== chosen), chosen]);
    return chosen;
  }
}
