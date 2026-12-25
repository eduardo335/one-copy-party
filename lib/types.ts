export type InviteMode =
  | 'FREE_TO_PLAY'
  | 'REMOTE_PLAY_TOGETHER'
  | 'FRIENDS_PASS'
  | 'GIFT_COPY_BUNDLE'
  | 'EACH_MUST_OWN';

export interface CatalogGameSpec {
  key: string;
  genrankEntityIds: string[];
  genrankPrimarySlug: string;
  displayNameKo: string;
  displayNameEn: string;
  aliases: string[];
  steamAppId: number;
  maxPlayers: number;
  /** Maximum players sharing a single copy via Remote Play Together / split-screen. */
  maxRemotePlayPlayers?: number;
  inviteMode: InviteMode;
  requiresControllerForGuests: boolean;
  inviteNoteKo: string;
  officialRuleUrl: string;
  /** Baseline low-spec note if not present in gaming-pc-best-general-5. */
  lowSpecTier: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface SteamStoreSnapshot {
  appId: number;
  name: string;
  isFree: boolean;
  priceKrw: number;
  initialPriceKrw: number;
  discountPercent: number;
  headerImageUrl: string;
  steamHasRemotePlay: boolean;
  steamHasOnlineCoop: boolean;
  steamHasSharedSplitCoop: boolean;
  steamControllerSupport: 'FULL' | 'PARTIAL' | 'NONE';
  fetchedAt: string;
}

export interface EnrichedGameRecord extends CatalogGameSpec {
  genrankUrl: string;
  steamStoreUrl: string;
  weeksMentioned: number;
  totalMentions8w: number;
  latestWeekMentions: number;
  latestWeekModels: string[];
  matrixRank4w: number | null;
  matrixMentions4w: number | null;
  matrixTrials4w: number | null;
  isLowSpecRecommended: boolean;
  steam: SteamStoreSnapshot;
}

export interface OmissionEvidenceSample {
  weekStart: string;
  modelId: string;
  modelName: string;
  gameKeys: string[];
  gameNames: string[];
  excerpt: string;
  genrankQuestionUrl: string;
}

export interface ModelOmissionStat {
  modelId: string;
  modelName: string;
  eligibleResponses: number;
  omittedResponses: number;
  omittedRate: number;
}

export interface GameOmissionStat {
  gameKey: string;
  gameNameKo: string;
  mentions: number;
  omitted: number;
  omittedRate: number;
}

export interface OmissionAxisReport {
  eligibleResponses: number;
  omittedResponses: number;
  omittedRate: number;
  totalMentions: number;
  omittedMentions: number;
  mentionOmittedRate: number;
  unmatchedSkipped: number;
  byModel: ModelOmissionStat[];
  byGame: GameOmissionStat[];
  samples: OmissionEvidenceSample[];
}

export interface OmissionReport8w {
  weeksCount: number;
  weekRange: {
    from: string;
    to: string;
  };
  totalOkResponses: number;
  twoPlayerLimit: OmissionAxisReport;
  freeInviteOption: OmissionAxisReport;
}

export interface WeeklyRawResponse {
  weekStart: string;
  modelId: string;
  modelName: string;
  status: string;
  responseText: string;
  entityIds: string[];
  citations: Array<{
    url: string;
    domain: string;
    title: string;
  }>;
}

export interface WeeklyQuestionArchive {
  weekStart: string;
  responses: WeeklyRawResponse[];
}

export interface PartyEditionBundle {
  schemaVersion: '1.0.0';
  editionRev: string;
  categoryKey: string;
  categoryNameKo: string;
  primaryQuestionSlug: string;
  primaryQuestionText: string;
  primaryQuestionUrl: string;
  lowSpecQuestionSlug: string;
  lowSpecQuestionText: string;
  lowSpecQuestionUrl: string;
  genrankCategoryUrl: string;
  latestWeekStart: string;
  methodologyVersion: string;
  publishedAt: string;
  matrixWindow: {
    fromWeek: string;
    toWeek: string;
  };
  games: EnrichedGameRecord[];
  omissionReport: OmissionReport8w;
  latestWeekResponses: WeeklyRawResponse[];
  lowSpecSummary: {
    weekStart: string;
    totalOkResponses: number;
    matchedGameKeys: string[];
  };
}

export interface LatestPointer {
  editionRev: string;
  categoryKey: string;
  publishedAt: string;
  latestWeekStart: string;
}

export interface PartySeatInput {
  id: string;
  name: string;
  ownsGame: boolean;
  source: 'preset' | 'manual' | 'steam';
}

export type SeatRole =
  | 'HOST_OWNER'
  | 'HOST_TO_BUY'
  | 'FREE_GUEST'
  | 'FREE_PLAYER'
  | 'BUY_HOST'
  | 'GIFT_RECIPIENT'
  | 'OWNER'
  | 'MUST_BUY'
  | 'OVER_CAPACITY';

export interface SeatAssignment {
  seatId: string;
  name: string;
  ownsGame: boolean;
  role: SeatRole;
  roleLabelKo: string;
  additionalCostKrw: number;
  noteKo: string;
}

export interface SeatAllocationResult {
  gameKey: string;
  gameNameKo: string;
  inviteMode: InviteMode;
  effectiveModeUsed: InviteMode;
  canEveryonePlay: boolean;
  activeSeatCount: number;
  overflowCount: number;
  ownerCount: number;
  copiesToBuy: number;
  unitPriceKrw: number;
  naiveAdditionalCostKrw: number;
  smartAdditionalCostKrw: number;
  savedKrw: number;
  totalIfEachBuysKrw: number;
  perPersonIfEachBuysKrw: number;
  perPersonDutchPayKrw: number;
  dutchPaySavingsPercent: number;
  dutchPaySplit: {
    basePerPersonKrw: number;
    remainderKrw: number;
    perSeatKrw: number[];
    summaryKo: string;
  };
  lowSpecWarning: boolean;
  controllerCaveatKo: string | null;
  verdictBadgeKo: string;
  verdictSummaryKo: string;
  seatAssignments: SeatAssignment[];
  discordInviteText: string;
}

export interface GameOverpaymentRow {
  gameKey: string;
  gameNameKo: string;
  inviteMode: InviteMode;
  targetPlayers: number;
  priceKrw: number;
  discountPercent: number;
  omittedMentions: number;
  totalMentions: number;
  extraCopiesPerParty: number;
  overpayPerPartyKrw: number;
  cumulativeOverpayKrw: number;
  perPersonOneCopyKrw: number;
  genrankUrl: string;
}

export interface OneCopyDeal {
  gameKey: string;
  gameNameKo: string;
  inviteMode: InviteMode;
  priceKrw: number;
  discountPercent: number;
  targetPlayers: number;
  perPersonKrw: number;
  genrankUrl: string;
}

export interface OverpaymentReport8w {
  totalOmittedMentions: number;
  averageOverpayPerOmissionKrw: number;
  cumulativeOverpayKrw: number;
  byGame: GameOverpaymentRow[];
  cheapestOneCopyDeals: OneCopyDeal[];
}

export interface PartySizeCoverageRow {
  partySize: number;
  oneCopyGameCount: number;
  freeGameCount: number;
  oneCopyMentions8w: number;
  totalMentions8w: number;
  sharePercent: number;
}

export interface AiFirstMentionTicket {
  modelId: string;
  modelName: string;
  weekStart: string;
  firstGameKey: string;
  firstGameNameKo: string;
  firstGameMaxPlayers: number;
  firstGameInviteMode: InviteMode;
  firstGameFits: boolean;
  firstGameOverflow: number;
  firstGameCopiesToBuy: number;
  firstGamePriceKrw: number;
  firstGameExcerpt: string;
  alternativeGameKey: string | null;
  alternativeGameNameKo: string | null;
  alternativeInviteMode: InviteMode | null;
  alternativeCopiesToBuy: number | null;
  alternativePriceKrw: number | null;
  alternativeExcerpt: string | null;
  alternativeCandidates: Array<{ key: string; nameKo: string }>;
  paidFallbackGameKey: string | null;
  paidFallbackGameNameKo: string | null;
  genrankQuestionUrl: string;
  firstGameGenrankUrl: string;
  alternativeGenrankUrl: string | null;
}

export interface AiSeatingStageResult {
  weekStart: string;
  partySize: number;
  totalModels: number;
  firstMentionFitCount: number;
  reassignedOneCopyCount: number;
  recommendedGameKey: string;
  tickets: AiFirstMentionTicket[];
}

export type LivePadStatus = 'unknown' | 'detected' | 'manual_yes' | 'manual_no';

export interface LiveRoomSeat {
  seatIndex: number;
  nickname: string;
  joined: boolean;
  ownsGame: boolean;
  padStatus: LivePadStatus;
  detectedPadCount: number;
  updatedAt: string;
}

export interface LivePartyRoom {
  code: string;
  version?: number;
  editionRev: string;
  gameKey: string;
  partySize: number;
  lowSpecRequired: boolean;
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
  seats: LiveRoomSeat[];
}

export interface GenRankRun {
  id: string;
  week_start: string;
  scope: string;
  language: string;
  status: string;
  questions_completed: number;
  completed_at?: string;
}

export interface GenRankRunsResponse {
  runs: GenRankRun[];
}

export interface GenRankMatrixRow {
  id: string;
  slug: string;
  name: string;
  rank: number | null;
  pinned?: boolean;
  cells: Array<{ model_id: string; trials: number; mentions: number }>;
  total: { trials: number; mentions: number };
}

export interface GenRankMatrixResponse {
  category: { key: string; name_ko: string; name_en: string; level: number };
  window: { from_week: string; to_week: string };
  surfaces: Array<{ model_id: string; name: string; role: string; weight: number }>;
  rows: GenRankMatrixRow[];
}

export interface GenRankQuestionResultsResponse {
  question: { id: string; slug: string; text: string; status: string; categories: string[] };
  week_start: string;
  methodology_version: string;
  models: Array<{ model_id: string; name: string; weight: number }>;
  responses: Array<{
    model_id: string;
    measured_at: string;
    week_start: string;
    response_text: string;
    entities: Array<{ id: string; slug: string; name: string; rank: number | null; role: string }>;
    citations: Array<{ url: string; domain: string; title: string; type?: string }>;
    status: string;
  }>;
}
