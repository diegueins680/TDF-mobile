import type { components } from '../api/generated/types';

export type ID = string | number;

export type Party = {
  id: ID;
  name: string;
  instagram?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
};

export type Booking = {
  id: ID;
  title: string;
  start: string; // ISO
  end: string;   // ISO
  status?: string | null;
  room?: string | null;
  teacherId?: ID | null;
};

export type PipelineStage = {
  id: string;
  code: string;
  nameEs: string;
  nameEn: string;
  sortOrder: number;
  terminal: boolean;
};
export type PipelineServiceOffering = {
  id: string;
  code: string;
  nameEs: string;
  nameEn: string;
};
export type PipelineDefinition = {
  workflowId: string;
  code: string;
  nameEs: string;
  nameEn: string;
  revision: number;
  serviceOfferings: PipelineServiceOffering[];
  stages: PipelineStage[];
};
export type PipelineCard = {
  id: ID;
  title: string;
  artist?: string | null;
  serviceOfferingId: string;
  serviceOfferingCode: string;
  workflowId: string;
  workflowStateId: string;
  workflowStateCode: string;
  workflowStateNameEs: string;
  workflowStateNameEn: string;
  sortOrder: number;
};

export type Asset = {
  assetId: ID;
  name: string;
  category: string;
  status: string;
  condition?: string | null;
  brand?: string | null;
  model?: string | null;
  location?: string | null;
  qrToken?: string | null;
  photoUrl?: string | null;
};

export type AssetCreate = {
  cName: string;
  cCategory: string;
  cPhotoUrl?: string | null;
};

export type AssetUpdate = {
  uName?: string;
  uCategory?: string;
  uStatus?: string;
  uLocationId?: string | null;
  uNotes?: string | null;
  uPhotoUrl?: string | null;
};

export type AssetCheckout = {
  checkoutId: string;
  assetId: string;
  targetKind: string;
  targetSessionId?: string | null;
  targetPartyRef?: string | null;
  targetRoomId?: string | null;
  checkedOutBy: string;
  checkedOutAt: string;
  dueAt?: string | null;
  conditionOut?: string | null;
  conditionIn?: string | null;
  returnedAt?: string | null;
  notes?: string | null;
};

export type AssetCheckoutRequest = {
  coTargetKind?: 'party' | 'session' | 'room';
  coTargetSession?: string | null;
  coTargetParty?: string | null;
  coTargetRoom?: string | null;
  coDueAt?: string | null;
  coConditionOut?: string | null;
  coNotes?: string | null;
};

export type AssetCheckinRequest = {
  ciConditionIn?: string | null;
  ciNotes?: string | null;
};

// Social Event Calendar Types
export type ArtistProfile = {
  id: ID;
  partyId: ID;
  name: string;
  bio?: string | null;
  imageUrl?: string | null;
  genres?: string[];
  genreIds?: string[];
  instagramHandle?: string | null;
  spotifyUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  socialLinks?: ArtistSocialLinks;
};

export type ArtistProfileCreate = {
  partyId: ID;
  name: string;
  bio?: string;
  imageUrl?: string;
  genreIds?: string[];
  instagramHandle?: string;
  spotifyUrl?: string;
  socialLinks?: ArtistSocialLinks;
};

export type ArtistProfileUpdate = {
  partyId?: ID;
  name?: string;
  bio?: string | null;
  imageUrl?: string | null;
  genreIds?: string[];
  instagramHandle?: string | null;
  spotifyUrl?: string | null;
  socialLinks?: ArtistSocialLinks | null;
};

export type ArtistSocialLinks = {
  spotify?: string | null;
  instagram?: string | null;
  twitter?: string | null;
  youtube?: string | null;
  soundcloud?: string | null;
};

export type Venue = {
  id: ID;
  name: string;
  address: string;
  city: string;
  country?: string | null;
  state?: string | null;
  zipCode?: string | null;
  latitude: number;
  longitude: number;
  capacity?: number | null;
  imageUrl?: string | null;
  phoneNumber?: string | null;
  website?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type VenueCreate = {
  name: string;
  address: string;
  city: string;
  country?: string;
  state?: string;
  zipCode?: string;
  latitude: number;
  longitude: number;
  capacity?: number;
  imageUrl?: string;
  phoneNumber?: string;
  website?: string;
};

export type VenueUpdate = {
  name?: string;
  address?: string;
  city?: string;
  country?: string | null;
  state?: string | null;
  zipCode?: string | null;
  latitude?: number;
  longitude?: number;
  capacity?: number | null;
  imageUrl?: string | null;
  phoneNumber?: string | null;
  website?: string | null;
};

export type SocialEvent = {
  id: ID;
  eventTypeId: string;
  title: string;
  description?: string | null;
  startTime: string; // ISO 8601
  endTime: string | null; // ISO 8601 when an official end is confirmed
  /** IANA zone the event happens in, when the API provides it. */
  timezone?: string | null;
  venueId: ID;
  venue?: Venue;
  artistIds: ID[];
  // Only the explicit social artist key can address the native follow screen.
  artists?: (ArtistProfile & { lineupProfileId?: string })[];
  createdBy: ID;
  ticketPrice?: number | null;
  currency?: string;
  ticketUrl?: string | null;
  sources?: EventSource[];
  imageUrl?: string | null;
  isPublic: boolean;
  workflowStateId: string;
  workflowStateCode: string;
  workflowStateNameEs: string;
  workflowStateNameEn: string;
  publicListable: boolean;
  rsvpEligible?: boolean;
  ticketPurchaseEnabled: boolean;
  rsvpCount: number;
  rsvpInterestedCount?: number;
  createdAt: string;
  updatedAt: string;
};

export type EventSource = {
  provider: string;
  label: string;
  url?: string | null;
  priceCents?: number | null;
  currency?: string | null;
  status: string;
};

export type EventCity = {
  id: string;
  name: string;
  countryCode: string;
  timeZone?: string | null;
  subscribed: boolean;
};

export type EventCityInput = {
  name: string;
  countryCode: string;
  timeZone?: string | null;
};

export type SocialEventCreate = {
  eventTypeId: string;
  title: string;
  description?: string;
  startTime: string;
  endTime?: string | null;
  venueId: ID;
  artistIds: ID[];
  ticketPrice?: number;
  currency?: string;
  ticketUrl?: string;
  imageUrl?: string;
  isPublic?: boolean;
  workflowStateId?: string;
};

export type SocialEventUpdate = {
  eventTypeId?: string;
  title?: string;
  description?: string | null;
  startTime?: string;
  endTime?: string | null;
  venueId?: ID | null;
  artistIds?: ID[];
  ticketPrice?: number | null;
  currency?: string | null;
  ticketUrl?: string | null;
  imageUrl?: string | null;
  isPublic?: boolean;
  workflowStateId?: string;
};

export type RSVPStatus = 'GOING' | 'INTERESTED' | 'NOT_GOING' | 'NONE';

export type EventRSVP = {
  id: ID;
  eventId: ID;
  userId?: ID;
  status: RSVPStatus;
  showOnProfile: boolean;
  createdAt: string;
  updatedAt: string;
};

export type EventRSVPCreate = {
  eventId: ID;
  status: RSVPStatus;
  showOnProfile: boolean;
};

export type EventRSVPSummary = {
  goingCount: number;
  interestedCount: number;
};

export type EventRSVPFeedItem = {
  type: 'event_rsvp';
  eventId: ID;
  status: Extract<RSVPStatus, 'GOING' | 'INTERESTED'>;
  title: string;
  startTime: string;
  timezone?: string | null;
  imageUrl?: string | null;
  venueName?: string | null;
  city?: string | null;
  workflowStateCode: string;
  actionAt: string;
  canonicalUrl: string;
  canEdit: boolean;
  canShare: boolean;
};

export type EventRSVPFeedPage = {
  items: EventRSVPFeedItem[];
  nextCursor?: string | null;
};

export type EventInvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED';

export type EventInvitation = {
  id: ID;
  eventId: ID;
  fromUserId?: ID | null;
  toUserId: ID;
  status: EventInvitationStatus;
  message?: string | null;
  createdAt: string;
  updatedAt?: string | null;
};

export type EventInvitationCreate = {
  eventId: ID;
  toUserId: ID;
  fromUserId?: ID | null;
  status?: EventInvitationStatus;
  message?: string | null;
};

export type EventTicketTier = {
  id: string;
  eventId: string;
  code: string;
  name: string;
  description?: string | null;
  priceCents: number;
  currency: string;
  quantityTotal: number;
  quantitySold: number;
  salesStart?: string | null;
  salesEnd?: string | null;
  active: boolean;
  position?: number | null;
};

export type EventTicketOrderStatus = 'pending' | 'paid' | 'cancelled' | 'refunded' | string;

export type EventTicket = {
  id: string;
  eventId: string;
  tierId: string;
  orderId: string;
  code: string;
  status: string;
  holderName?: string | null;
  holderEmail?: string | null;
  checkedInAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type EventTicketOrder = {
  id: string;
  eventId: string;
  tierId: string;
  buyerPartyId?: string | null;
  buyerName?: string | null;
  buyerEmail?: string | null;
  quantity: number;
  amountCents: number;
  currency: string;
  status: EventTicketOrderStatus;
  purchasedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  tickets: EventTicket[];
};

export type EventTicketPurchaseInput = {
  eventId: ID;
  tierId: ID;
  quantity: number;
  buyerPartyId?: ID | null;
  buyerName?: string | null;
  buyerEmail?: string | null;
  promoCode?: string | null;
  checkoutKey?: string | null;
  /** Terms version of the event's approved ticket policy that the buyer accepted in the app. */
  acceptedTermsVersion?: string | null;
};

export type EventTicketPaymentSheetParams = {
  customerId: string;
  ephemeralKeySecret: string;
  paymentIntentClientSecret: string;
  publishableKey: string;
};

export type EventTicketPaymentIntent = {
  clientSecret: string;
  orderId: string;
  amountCents: number;
  currency: string;
  /** Null only when the server has already issued a zero-total order. */
  paymentSheet: EventTicketPaymentSheetParams | null;
};

export type EventMomentMediaKind = 'image' | 'video' | 'audio' | 'text';

export type EventMomentReactionOption = {
  id: string;
  code: string;
  label: string;
  nameEs: string;
  nameEn: string;
  emoji: string;
};

export type EventMomentMedia = {
  kind: EventMomentMediaKind;
  uri: string;
  mimeType: string;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
};

export type EventMomentComment = {
  id: string;
  authorName: string;
  authorPartyId?: string | null;
  body: string;
  createdAt: string;
};

export type EventMoment = {
  id: string;
  eventId: string;
  authorName: string;
  authorPartyId?: string | null;
  caption?: string | null;
  media: EventMomentMedia;
  createdAt: string;
  /** Exact server version, including sub-millisecond precision, for edits. */
  updatedAt?: string;
  /** Canonical reaction-type UUID -> actor keys. */
  reactions: Record<string, string[]>;
  comments: EventMomentComment[];
};

export type EventMomentCreateInput = {
  eventId: ID;
  authorName: string;
  authorPartyId?: ID | null;
  caption?: string | null;
  media: EventMomentMedia;
};

export type EventMomentCommentInput = {
  eventId: ID;
  momentId: string;
  authorName: string;
  authorPartyId?: ID | null;
  body: string;
};

export type EventMomentActor = {
  actorKey: string;
  displayName: string;
  partyId?: string | null;
};

export type EventLiveBroadcastStatus = 'live' | 'ended';
export type EventLiveBroadcastQuality = 'auto' | '720p' | '480p';

export type EventLiveBroadcast = {
  id: string;
  eventId: string;
  artistId: string;
  artistName: string;
  broadcasterName: string;
  broadcasterPartyId?: string | null;
  title: string;
  description?: string | null;
  status: EventLiveBroadcastStatus;
  playbackUrl?: string | null;
  ingestUrl?: string | null;
  whipUrl?: string | null;
  streamKey?: string | null;
  viewerCount: number;
  startedAt: string;
  endedAt?: string | null;
  lastHeartbeatAt: string;
};

export type EventLiveBroadcastCreateInput = {
  eventId: ID;
  artistId: ID;
  artistName?: string | null;
  broadcasterName: string;
  broadcasterPartyId?: ID | null;
  title?: string | null;
  description?: string | null;
  quality?: EventLiveBroadcastQuality;
  playbackUrl?: string | null;
  ingestUrl?: string | null;
  whipUrl?: string | null;
  streamKey?: string | null;
};

export type EventLiveBroadcastHeartbeatInput = {
  eventId: ID;
  broadcastId: string;
  viewerDelta?: number;
};

export type PartyFollow = components['schemas']['PartyFollow'];
export type FanProfile = components['schemas']['FanProfile'];
export type FanProfileUpdate = components['schemas']['FanProfileUpdate'];

export type SuggestedFriend = {
  sfPartyId: number;
  sfMutualCount: number;
};

/** FanHub artist identity: the Party ID used by the canonical fan APIs. */
export type FanArtist = {
  apArtistId: number;
  apDisplayName: string;
  apHeroImageUrl?: string | null;
};
export type FanArtistFollow = {
  ffArtistId: number;
  ffArtistName: string;
};
