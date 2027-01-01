import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { openInAppPage } from '../openInAppPage';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(),
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
}));

const openBrowserAsync = WebBrowser.openBrowserAsync as jest.Mock;

describe('openInAppPage', () => {
  beforeEach(() => {
    openBrowserAsync.mockReset();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  });

  it('opens the page inside the app', async () => {
    openBrowserAsync.mockResolvedValue({ type: 'opened' });
    await openInAppPage('https://www.tdfrecords.net/mobile-app/privacy.html');
    expect(openBrowserAsync).toHaveBeenCalledWith(
      'https://www.tdfrecords.net/mobile-app/privacy.html',
      expect.objectContaining({ showTitle: true }),
    );
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('falls back to the system browser when no in-app browser is available', async () => {
    openBrowserAsync.mockRejectedValue(new Error('no browser'));
    await openInAppPage('https://www.tdfrecords.net/mobile-app/terms.html');
    expect(Linking.openURL).toHaveBeenCalledWith('https://www.tdfrecords.net/mobile-app/terms.html');
  });
});
