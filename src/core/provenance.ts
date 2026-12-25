/**
 * Provenance records.
 *
 * Lives in its own module so that the generated data bundle can be typed
 * without importing the loader, and so that the honest-status vocabulary is
 * stated in one place rather than inside the loader that happens to read it.
 */

/**
 * The honest state of a claim.
 *
 * `verified` means someone read the cited source and checked the number
 * against it in this repository's history. It does not mean the number
 * looks right, and it does not mean a secondary source agrees.
 *
 * `needs-verification` means a document exists and nobody here has read
 * it yet. It is a debt, and the reading list tracks it.
 *
 * `open-question` means the literature itself does not settle the
 * matter, and the discrepancy is described.
 *
 * `convention` is the fourth, and it was added because the other three
 * could not say what was true of the pipetting floor. That figure is
 * not a measurement anybody published, so no reading will ever verify
 * it, and leaving it as a debt implied for years that somebody should
 * go and settle it. It is a choice this project made. A `convention`
 * record states the choice, the reasoning behind it, and what would
 * displace it, and the audit counts it apart from the debts rather than
 * among them. Calling a choice a choice is not a weaker claim than
 * calling it unverified. It is a truer one.
 */
export type SourceStatus =
  | 'verified'
  | 'needs-verification'
  | 'open-question'
  | 'convention';

/**
 * How a claim was verified.
 *
 * The project has three routes and they are not interchangeable. Only the
 * first needs something to link to, which is why the audit asks.
 *
 *   source      someone read the cited document and checked the number.
 *   derivation  the result was rederived here, in a test, from first
 *               principles or from a stated convention. Stronger than a
 *               citation, because nothing is taken on trust.
 *   example     the implementation reproduces figures computed elsewhere
 *               -- a published table, a worked protocol -- which checks
 *               the arithmetic without settling the attribution.
 */
export type VerificationRoute = 'source' | 'derivation' | 'example';

export interface SourceRecord {
  readonly id: string;
  readonly status: SourceStatus;
  /** Required when status is `verified`: how. */
  readonly verifiedBy?: VerificationRoute;
  readonly citation: string;
  readonly url?: string;
  readonly doi?: string;
  /**
   * For a source that is a book.
   *
   * A textbook is a legitimate source for a standard constant, and for
   * some constants it is the right level: the Debye-Huckel A is not in
   * a paper anybody cites, it is in every physical chemistry text. But
   * a book has no DOI, and the audit rule that a verified source must
   * offer something to read was refusing them. An ISBN is that
   * something.
   */
  readonly isbn?: string;
  /** What in this repository rests on the source. */
  readonly covers?: readonly string[];
  /** What was checked, for a `verified` record. */
  readonly note?: string;
  /** What is unresolved, for anything not `verified`. */
  readonly issue?: string;
}
