export type PaymentStatus = 'pending' | 'paid';
export type NumbersStatus = 'not_submitted' | 'submitted';
export type PixMode = 'mercadopago' | 'sandbox';

export interface PoolConfig {
  poolId: number;
  isDefaultPool: boolean;
  title: string;
  editionYear: number;
  participationAmount: number;
  deadlineIso: string;
  betStrategySize: number;
  rulesSummary: string;
  /** Pool setting: participants see who paid / who didn't in the Pix tab */
  showPaymentRoster: boolean;
  drawnNumbers: number[];
  drawnUpdatedAt: string | null;
  mercadoPagoConfigured: boolean;
  adminPasscodeConfigured: boolean;
  adminClaimed: boolean;
  updatedAt: string;
}

export interface ParticipantPrivate {
  phone: string;
  fullName: string;
  displayName: string;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  mpPaymentId: string | null;
  mpPayerName: string | null;
  payerNameMatch: boolean;
  pixQrCode: string | null;
  pixQrCodeBase64: string | null;
  pixExpiresAt: string | null;
  pixMode: PixMode | null;
  numbers: number[];
  numbersStatus: NumbersStatus;
  numbersSubmittedAt: string | null;
  /** Times the numbers were changed after the first submission */
  numbersEditCount: number;
  createdAt: string;
  poolId: number;
  hasPhoto: boolean;
}

export interface ParticipantPublic {
  id: string;
  displayName: string;
  paymentStatus: PaymentStatus;
  numbersStatus: NumbersStatus;
  numbersSubmittedAt: string | null;
  paidAt: string | null;
}

export interface NumberFrequencyItem {
  number: number;
  paidVotes: number;
  totalVotes: number;
}

/** Ranking of the numbers most suggested by paid participants, frozen when the admin publishes it. */
export interface NumberRanking {
  publishedAt: string;
  /** Paid participants who had sent numbers when the ranking was published */
  basedOnParticipants: number;
  items: { number: number; votes: number }[];
}

export interface PaymentRosterEntry {
  displayName: string;
  isYou: boolean;
}

/** Read-only payment list shown in the participant's Pix tab, per pool. */
export interface PaymentRoster {
  unpaid: PaymentRosterEntry[];
  /** Only for participants who already paid; null for those still pending */
  paid: PaymentRosterEntry[] | null;
  paidCount: number;
}

export interface OfficialGame {
  id: number;
  numbers: number[];
  dezenasCount: number;
  ticketCode: string | null;
  receiptImageData: string | null;
  source: 'desdobramento' | 'manual';
  status: 'draft' | 'registered';
  createdAt: string;
}

export interface PoolSummaryResponse {
  config: PoolConfig;
  kpis: {
    paidCount: number;
    totalParticipants: number;
    submittedNumbersCount: number;
    totalCollected: number;
    unitBetCost: number;
    estimatedGamesCount: number;
    officialGamesCount: number;
    remainingBalanceForNextGame: number;
    isPastDeadline: boolean;
  };
  participants: ParticipantPublic[];
  numberFrequencies: NumberFrequencyItem[];
  /** Only in the participant's own summary: the ranking published by the admin (null if hidden or not paid) */
  numberRanking?: NumberRanking | null;
  /** Only in the participant's own summary: payment list of their pool (null if the pool hides it) */
  paymentRoster?: PaymentRoster | null;
  officialGames: OfficialGame[];
}

export interface AdminParticipantRow {
  phone: string;
  poolId: number;
  fullName: string;
  displayName: string;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  mpPaymentId: string | null;
  mpPayerName: string | null;
  payerNameMatch: boolean;
  numbers: number[];
  numbersStatus: NumbersStatus;
  numbersSubmittedAt: string | null;
  /** Times the numbers were changed after the first submission */
  numbersEditCount: number;
  /** The participant uploaded a profile photo (fetched separately, admin only) */
  hasPhoto: boolean;
  /** Questions answered by the "Pergunte ao Bolão" chat (content is never stored) */
  chatQuestionsCount: number;
  chatLastAt: string | null;
  /** Paid with a Pix generated in this pool, before being moved (pool title) */
  paidWithPixFromPoolTitle: string | null;
  /** Last time the admin moved this participant into the current pool */
  lastMove: { fromPoolTitle: string; movedAt: string; hadPendingPix: boolean } | null;
  /** "Meus sonhos" photos of this participation */
  photosCount: number;
  createdAt: string;
}

export interface PaymentEventRow {
  id: number;
  mpPaymentId: string;
  externalReference: string;
  status: string;
  amount: number;
  rawSource: string;
  createdAt: string;
}

/** One pool (bolão) as listed in the admin selector. */
export interface PoolListItem {
  id: number;
  title: string;
  participationAmount: number;
  deadlineIso: string;
  isDefault: boolean;
  /** Code used in the pool's registration link (?b=<code>). */
  inviteCode: string;
  totalParticipants: number;
  paidCount: number;
  totalCollected: number;
  officialGamesCount: number;
  createdAt: string;
}

/** A "O que eu faria se ganhasse?" photo (images are loaded by address: /photos/<id>/thumb|full?v=<version>) */
export interface DreamPhoto {
  id: number;
  caption: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface WallDreamPhoto extends DreamPhoto {
  displayName: string;
  isYou: boolean;
}

export interface PhotoSettings {
  enabled: boolean;
  wallEnabled: boolean;
  maxPerPerson: number;
  totalCap: number;
}

export interface PhotoUsage {
  total: number;
  bytes: number;
}
