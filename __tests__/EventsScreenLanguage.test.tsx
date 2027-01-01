import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import EventsScreen from '../app/(tabs)/events';
import { Events } from '../src/api/events';
import { Taxonomy } from '../src/api/taxonomy';
import { resetSharedTaxonomyStateForTests } from '../src/features/taxonomyFilters/taxonomyFilterStore';

let mockLocale = 'es';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));
jest.mock('react-native-calendars', () => ({ Calendar: () => null }));
jest.mock('../src/api/events', () => ({
  Events: {
    list: jest.fn(),
    getById: jest.fn(),
    getCitySubscriptions: jest.fn(),
    replaceCitySubscriptions: jest.fn(),
  },
}));
jest.mock('../src/api/taxonomy', () => ({ Taxonomy: { filterOptions: jest.fn(), eventFacets: jest.fn() } }));
jest.mock('../src/analytics/AnalyticsProvider', () => ({ useAnalytics: () => ({ capture: jest.fn() }) }));
jest.mock('../src/providers/AuthProvider', () => ({ useAuth: () => ({ token: null, partyId: null }) }));
jest.mock('../src/hooks/usePartyOwnership', () => ({ usePartyOwnership: () => () => false }));
jest.mock('../src/providers/UserSettingsProvider', () => ({
  useUserSettings: () => ({ locale: mockLocale, timezone: 'America/Guayaquil', countryCode: 'EC' }),
}));

const renderScreen = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <EventsScreen />
    </QueryClientProvider>,
  );
};

describe('Events screen language', () => {
  beforeEach(async () => {
    mockLocale = 'es';
    await AsyncStorage.clear();
    resetSharedTaxonomyStateForTests();
    (Events.list as jest.Mock).mockReset().mockResolvedValue([]);
    (Events.getCitySubscriptions as jest.Mock).mockReset().mockResolvedValue([
      { name: 'Quito', countryCode: 'EC', timeZone: 'America/Guayaquil' },
    ]);
    (Taxonomy.filterOptions as jest.Mock).mockResolvedValue({ countries: [], regions: [], cities: [], genres: [] });
  });

  it('keeps the Spanish copy by default', async () => {
    renderScreen();
    expect(await screen.findByText('Añade ciudades para ver los eventos que ocurren cerca de ti')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Eventos' })).toBeTruthy();
    expect(screen.getByLabelText('Ver en lista')).toBeTruthy();
    expect(screen.getByPlaceholderText('Buscar eventos, artistas o ciudades')).toBeTruthy();
  });

  it('shows the events tab in English when English is selected', async () => {
    mockLocale = 'en';
    renderScreen();
    expect(await screen.findByText('Add cities to see the events happening near you')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Events' })).toBeTruthy();
    expect(screen.getByLabelText('View as list')).toBeTruthy();
    expect(screen.getByLabelText('View as calendar')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search events, artists or cities')).toBeTruthy();
    expect(screen.getByText('My cities')).toBeTruthy();
    expect(screen.getByText('Saved (0)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose cities to follow events' })).toBeTruthy();
    expect(screen.queryByText('Ver en lista')).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: 'Manage followed cities' }));
    expect(await screen.findByText('Your cities')).toBeTruthy();
    expect(screen.getByText('We’ll import events from these cities every six hours.')).toBeTruthy();
    expect(screen.getByLabelText('Remove Quito')).toBeTruthy();
    expect(screen.getByPlaceholderText('City')).toBeTruthy();
    expect(screen.getByText('Save cities')).toBeTruthy();
  });

  it('shows a load failure in English', async () => {
    mockLocale = 'en';
    (Events.list as jest.Mock).mockRejectedValue(new Error('offline'));
    renderScreen();
    expect(await screen.findByText('Events could not be loaded')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry loading events' })).toBeTruthy();
  });
});
