import { z } from 'zod';
import type { components, operations } from './generated/types';
import type { AxiosRequestConfig } from 'axios';
import { del, get, patch, post, put } from './client';

export type DirectoryEntityType = components['schemas']['DirectoryEntityType'];
export type DirectorySearchItem = components['schemas']['DirectorySearchItem'];
export type DirectorySearchResponse = components['schemas']['DirectorySearchResponse'];
export type DirectoryTaxonomies = components['schemas']['DirectoryTaxonomies'];
export type ManagedDirectoryProfile = components['schemas']['ManagedDirectoryProfile'];
export type DirectoryProfileUpsert = components['schemas']['DirectoryProfileUpsert'];
export type DirectoryPortfolioItem = components['schemas']['DirectoryPortfolioItem'];
export type DirectoryProfileLink = components['schemas']['DirectoryProfileLink'];
export type ManagedClassified = components['schemas']['ManagedClassified'];
export type ApplicationCreate = components['schemas']['ApplicationCreate'];
export type DirectoryContact = components['schemas']['DirectoryContact'];
export type DirectoryInvitation = components['schemas']['DirectoryInvitation'];
export type DirectoryReviewPage = components['schemas']['DirectoryReviewPage'];
export type DirectoryReviewEligibility = components['schemas']['DirectoryReviewEligibility'];
export type DirectoryReview = components['schemas']['DirectoryReview'];
export type DirectoryFavorite = components['schemas']['DirectoryFavorite'];

export interface DirectorySearchQuery {
  q?: string;
  entityType?: DirectoryEntityType;
  cityId?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  professionId?: string;
  serviceId?: string;
  instrumentId?: string;
  genreId?: string;
  remote?: boolean;
  available?: boolean;
  dateFrom?: string;
  dateTo?: string;
  cursor?: string;
  limit?: number;
  /** TAX-FILTER-001: repeatable taxonomy filters (`cityIds=a&cityIds=b`). */
  countryIds?: string[];
  regionIds?: string[];
  cityIds?: string[];
  genreIds?: string[];
}

type QueryValue = string | number | boolean | null | undefined | ReadonlyArray<string>;

const queryString = (query: Record<string, QueryValue>): string => {
  const entries = Object.entries(query).flatMap(([key, value]) => {
    const values = Array.isArray(value) ? value : [value];
    return values.flatMap((item) => (
      item === undefined || item === null || item === ''
        ? []
        : [`${encodeURIComponent(key)}=${encodeURIComponent(String(item))}`]
    ));
  });
  return entries.length ? `?${entries.join('&')}` : '';
};

const idempotencyConfig = (key?: string) => ({
  headers: {
    'Idempotency-Key': key ?? `mobile-directory-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  },
});

type VenueAgenda = operations['listPublicVenueUpcomingEvents']['responses'][200]['content']['application/json'];
const venueAgendaSchema = z.array(z.object({
  id: z.string(),
  title: z.string(),
  startTime: z.string().datetime({ offset: true }),
  timezone: z.string().nullish(),
}).transform(({ id, title, startTime, timezone }) => ({ id, title, startTime, timezone })));

export const Directory = {
  search: (query: DirectorySearchQuery = {}) =>
    get<DirectorySearchResponse>(`/directory/search${queryString({ ...query })}`),
  taxonomies: (locale = 'es') =>
    get<DirectoryTaxonomies>(`/directory/taxonomies?locale=${encodeURIComponent(locale)}`),
  profile: (slug: string) =>
    get<components['schemas']['PublicDirectoryProfile']>(`/directory/profiles/${encodeURIComponent(slug)}`),
  profileReviews: (slug: string, cursor?: string, limit = 20) =>
    get<DirectoryReviewPage>(`/directory/profiles/${encodeURIComponent(slug)}/reviews${queryString({ cursor, limit })}`),
  classified: (slug: string) =>
    get<components['schemas']['PublicClassified']>(`/directory/classifieds/${encodeURIComponent(slug)}`),
  event: (id: string) =>
    get<components['schemas']['PublicDirectoryEvent']>(`/directory/events/${encodeURIComponent(id)}`),
  venue: (id: string) =>
    get<components['schemas']['PublicDirectoryVenue']>(`/directory/venues/${encodeURIComponent(id)}`),
  venueUpcomingEvents: async (id: string, signal?: AbortSignal): Promise<VenueAgenda> => {
    const response = await get<unknown>(`/directory/venues/${encodeURIComponent(id)}/upcoming-events`, { signal });
    return venueAgendaSchema.parse(response);
  },
  managedProfiles: () => get<ManagedDirectoryProfile[]>('/directory/profiles'),
  managedClassifieds: () => get<ManagedClassified[]>('/directory/classifieds'),
  setAgeAssurance: (body: components['schemas']['AgeAssuranceRequest']) =>
    put<Record<string, unknown>>('/directory/age-assurance', body),
  createProfile: (body: components['schemas']['DirectoryProfileUpsert'], idempotencyKey?: string) =>
    post<ManagedDirectoryProfile>('/directory/profiles', body, idempotencyConfig(idempotencyKey)),
  updateProfile: (profileId: string, body: components['schemas']['DirectoryProfileUpsert']) =>
    put<ManagedDirectoryProfile>(`/directory/profiles/${encodeURIComponent(profileId)}`, body),
  transitionProfile: (profileId: string, status: string) =>
    patch<ManagedDirectoryProfile>(`/directory/profiles/${encodeURIComponent(profileId)}/status`, { status }),
  createClassified: (body: components['schemas']['ClassifiedCreate'], idempotencyKey?: string) =>
    post<ManagedClassified>('/directory/classifieds', body, idempotencyConfig(idempotencyKey)),
  transitionClassified: (classifiedId: string, status: string) =>
    patch<ManagedClassified>(`/directory/classifieds/${encodeURIComponent(classifiedId)}/status`, { status }),
  apply: (classifiedId: string, body: ApplicationCreate, idempotencyKey?: string) =>
    post<components['schemas']['ClassifiedApplication']>(
      `/directory/classifieds/${encodeURIComponent(classifiedId)}/applications`,
      body,
      idempotencyConfig(idempotencyKey),
    ),
  contact: (body: DirectoryContact, idempotencyKey?: string) =>
    post<Record<string, unknown>>('/directory/contact', body, idempotencyConfig(idempotencyKey)),
  reviewEligibility: (authorProfileId?: string) =>
    get<DirectoryReviewEligibility[]>(`/directory/review-eligibility${authorProfileId ? `?authorProfileId=${encodeURIComponent(authorProfileId)}` : ''}`),
  createReview: (body: components['schemas']['DirectoryReviewCreate'], idempotencyKey?: string) =>
    post<DirectoryReview>('/directory/reviews', body, idempotencyConfig(idempotencyKey)),
  invitations: () => get<DirectoryInvitation[]>('/directory/invitations'),
  invite: (body: components['schemas']['InvitationCreate'], idempotencyKey?: string) =>
    post<DirectoryInvitation>('/directory/invitations', body, idempotencyConfig(idempotencyKey)),
  transitionInvitation: (invitationId: string, status: string) =>
    patch<DirectoryInvitation>(`/directory/invitations/${encodeURIComponent(invitationId)}/status`, { status }),
  favorites: (targetKind?: DirectoryEntityType, config?: AxiosRequestConfig) =>
    get<DirectoryFavorite[]>(`/directory/favorites${targetKind ? `?targetKind=${encodeURIComponent(targetKind)}` : ''}`, config),
  addFavorite: (targetKind: DirectoryEntityType, targetId: string, config?: AxiosRequestConfig) =>
    put<void>(`/directory/favorites/${encodeURIComponent(targetKind)}/${encodeURIComponent(targetId)}`, {}, config),
  removeFavorite: (targetKind: DirectoryEntityType, targetId: string, config?: AxiosRequestConfig) =>
    del<void>(`/directory/favorites/${encodeURIComponent(targetKind)}/${encodeURIComponent(targetId)}`, config),
  saveSearch: (body: components['schemas']['SavedSearchCreate'], idempotencyKey?: string) =>
    post<components['schemas']['SavedDirectorySearch']>(
      '/directory/saved-searches',
      body,
      idempotencyConfig(idempotencyKey),
    ),
  report: (body: components['schemas']['ReportCreate'], idempotencyKey?: string) =>
    post<Record<string, unknown>>('/directory/reports', body, idempotencyConfig(idempotencyKey)),
};
