import type { ChannelName, MessageChannel, OutgoingMessage, SendReceipt } from "./types.ts";

export interface MockChannelOptions {
  /** Errors to throw, one per call, before messages start going through. For tests and demos. */
  failures?: readonly Error[];
}

/** Keeps messages in memory. Nothing leaves the computer. */
export class MockChannel implements MessageChannel {
  readonly name: ChannelName;
  readonly sent: OutgoingMessage[] = [];
  readonly #failures: Error[];

  constructor(name: ChannelName, options: MockChannelOptions = {}) {
    this.name = name;
    this.#failures = [...(options.failures ?? [])];
  }

  async send(message: OutgoingMessage): Promise<SendReceipt> {
    const failure = this.#failures.shift();
    if (failure) throw failure;
    this.sent.push(structuredClone(message));
    return { id: `mock_${this.name}_${this.sent.length}` };
  }
}
