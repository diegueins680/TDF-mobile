import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

/**
 * Opens a TDF page (privacy policy, terms, support) inside the app, in a
 * Custom Tab on Android and an SFSafariViewController on iOS, so reading it
 * does not send the person out to another app. Falls back to the system
 * browser when no in-app browser is available.
 */
export async function openInAppPage(url: string): Promise<void> {
  try {
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      showTitle: true,
      enableBarCollapsing: true,
    });
  } catch {
    await Linking.openURL(url);
  }
}
