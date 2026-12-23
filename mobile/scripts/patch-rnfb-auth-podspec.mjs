#!/usr/bin/env node
/**
 * RNFBAuth uses FirebaseApp (FIRApp) but its podspec links only FirebaseAuth. With the dynamic
 * frameworks v27 requires, Xcode 27 then stops at link time:
 *   Undefined symbols: "_OBJC_CLASS_$_FIRApp", referenced from RNFBAuthHelper.o
 * (invertase/react-native-firebase#9438). The fix is on their main branch but in no release yet,
 * so this makes the same one-line change after install, here and on EAS. Delete it once the
 * installed version declares FirebaseCore itself. An unknown podspec stops the install.
 */
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const RELEASED = "firebase_dependency(s, firebase_sdk_version, ['FirebaseAuth'], 'Firebase/Auth')";
const FIXED =
  "firebase_dependency(s, firebase_sdk_version, ['FirebaseAuth', 'FirebaseCore'], 'Firebase/Auth')";

export function patchPodspec(text) {
  if (/firebase_dependency\([^)]*'FirebaseCore'/.test(text)) return text;
  if (text.split(RELEASED).length !== 2) {
    throw new Error(
      "RNFBAuth.podspec changed: check that it links FirebaseCore (react-native-firebase#9438), then update or delete scripts/patch-rnfb-auth-podspec.mjs.",
    );
  }
  return text.replace(RELEASED, FIXED);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const podspec = fileURLToPath(
    new URL("../node_modules/@react-native-firebase/auth/RNFBAuth.podspec", import.meta.url),
  );
  const before = fs.readFileSync(podspec, "utf8");
  const after = patchPodspec(before);
  if (after !== before) {
    fs.writeFileSync(podspec, after);
    console.log("[patch-rnfb-auth] RNFBAuth now links FirebaseCore.");
  }
}
