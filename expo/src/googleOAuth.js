/** Web OAuth client (Firebase / Google Cloud). Public. */
export const GOOGLE_WEB_CLIENT_ID = '37588438028-du0vj0shhbf7vj0tu393gt6lo12opf3k.apps.googleusercontent.com';
/** iOS OAuth client for bundle com.greatta1998.zenmessage. Public — committed so OTAs cannot wipe it. */
export const GOOGLE_IOS_CLIENT_ID = '37588438028-6j05327766lh6pjcdmb5aauktcjr9na7.apps.googleusercontent.com';

export function googleIosUrlScheme(iosClientId = GOOGLE_IOS_CLIENT_ID) {
  const match = iosClientId.match(/^(\d+)-([^.]+)\.apps\.googleusercontent\.com$/);
  return match ? `com.googleusercontent.apps.${match[1]}-${match[2]}` : null;
}

export function assertGoogleIosClientId(iosClientId = GOOGLE_IOS_CLIENT_ID) {
  if (!iosClientId || !googleIosUrlScheme(iosClientId)) {
    throw new Error('googleIosClientId missing — refusing to publish an OTA without a baked iOS Google client id');
  }
  return iosClientId;
}
