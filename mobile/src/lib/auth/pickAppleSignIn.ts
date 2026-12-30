/** Which Apple OAuth runner the login screen should pass to the shared OAuth handler. */
export function pickAppleSignIn<T>(useNative: boolean, signInNative: T, signInBrowser: T): T {
  return useNative ? signInNative : signInBrowser;
}
