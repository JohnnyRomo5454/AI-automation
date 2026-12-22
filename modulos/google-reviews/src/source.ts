/**
 * Where reviews come from and where answers go. A real one would use the Google Business Profile API
 * (reviews list and reply) [VERIFICAR access, endpoints and limits in Google's documentation].
 */
export interface Review {
  id: string;
  author: string;
  /** 1 to 5. */
  stars: number;
  text?: string;
  createdAt: string;
  /** Already answered. */
  reply?: string;
}

export interface ReviewSource {
  list(): Promise<Review[]>;
  reply(reviewId: string, text: string): Promise<void>;
}

/** Invented reviews in memory, for tests and demos. */
export class MockReviewSource implements ReviewSource {
  readonly reviews: Review[];

  constructor(reviews: readonly Review[] = []) {
    this.reviews = structuredClone([...reviews]);
  }

  async list(): Promise<Review[]> {
    return structuredClone(this.reviews);
  }

  async reply(reviewId: string, text: string): Promise<void> {
    const review = this.reviews.find((item) => item.id === reviewId);
    if (!review) throw new Error(`No review ${reviewId}`);
    review.reply = text;
  }
}
