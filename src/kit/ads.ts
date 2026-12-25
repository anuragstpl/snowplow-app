// AdMob unit IDs.
//
// Debug/test builds always use Google's official test units, so viewing or tapping ads while
// developing can never count as invalid traffic on the real AdMob account. Release builds use
// the live units for Snowplow Night in AdMob account pub-8720815874378650.
interface Units {
  banner: string;
  rewarded: string;
  interstitial: string;
}

const TEST: Record<"android" | "ios", Units> = {
  android: {
    banner: "ca-app-pub-3940256099942544/9214589741",
    rewarded: "ca-app-pub-3940256099942544/5224354917",
    interstitial: "ca-app-pub-3940256099942544/1033173712",
  },
  ios: {
    banner: "ca-app-pub-3940256099942544/2435281174",
    rewarded: "ca-app-pub-3940256099942544/1712485313",
    interstitial: "ca-app-pub-3940256099942544/4411468910",
  },
};

const LIVE_ANDROID: Units = {
  banner: "ca-app-pub-8720815874378650/6050909468",
  rewarded: "ca-app-pub-8720815874378650/2490938406",
  interstitial: "ca-app-pub-8720815874378650/8361057232",
};

const LIVE_IOS: Units = {
  banner: "ca-app-pub-8720815874378650/3937229518",
  rewarded: "ca-app-pub-8720815874378650/1986174399",
  interstitial: "ca-app-pub-8720815874378650/2077352936",
};

// Tauri sets TAURI_ENV_DEBUG=true for `tauri dev` and `tauri build --debug`.
const debugBuild = import.meta.env.DEV || import.meta.env.TAURI_ENV_DEBUG === "true";

export function adUnits(platform: "android" | "ios"): Units {
  if (platform === "ios") return debugBuild ? TEST.ios : LIVE_IOS;
  if (debugBuild || LIVE_ANDROID.banner.startsWith("__")) return TEST.android;
  return LIVE_ANDROID;
}
