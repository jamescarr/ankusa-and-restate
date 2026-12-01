/** What the Restate edge stores about one accepted hook. The body travels base64 inside the journal. */
export type Hook = {
  id: string;
  source: string;
  idempotencyKey: string;
  dedupeKey: string | null;
  contentType: string;
  receivedAt: number;
  bodyBase64: string;
};
