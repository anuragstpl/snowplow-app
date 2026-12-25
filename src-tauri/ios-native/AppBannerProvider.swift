import AppTrackingTransparency
import GoogleMobileAds
import UIKit

/// AdMob for the iOS app: the bottom banner, one rewarded ad and one full-screen ad.
/// It is compiled into the app target (Google's SDK is a binary xcframework that can
/// only be linked there). The mobilekit plugin finds this class by name and calls it
/// through the Objective-C runtime; results of full-screen ads come back to the plugin
/// as a `MobileKitAdResult` notification.
@objc(AppBannerProvider)
public class AppBannerProvider: NSObject {
  private static var banner: BannerView?
  private static var started = false
  private static var rewarded: RewardedAd?
  private static var interstitial: InterstitialAd?
  private static var rewardedUnit = ""
  private static var interstitialUnit = ""
  private static var loadingRewarded = false
  private static var loadingInterstitial = false
  private static let delegate = FullScreenDelegate()

  private static func start() {
    if !started {
      started = true
      // Apple's tracking prompt comes first, then the ads SDK starts. Ads work either way;
      // without permission they are simply not personalised.
      var ask = true
      #if DEBUG
      // test runs on the simulator pass SKIP_ATT=1 so the prompt doesn't cover the screens
      if ProcessInfo.processInfo.environment["SKIP_ATT"] == "1" { ask = false }
      #endif
      if ask, #available(iOS 14, *), ATTrackingManager.trackingAuthorizationStatus == .notDetermined {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
          ATTrackingManager.requestTrackingAuthorization { _ in
            DispatchQueue.main.async { MobileAds.shared.start(completionHandler: nil) }
          }
        }
      } else {
        MobileAds.shared.start(completionHandler: nil)
      }
    }
  }

  static func post(_ info: [String: Any]) {
    NotificationCenter.default.post(
      name: Notification.Name("MobileKitAdResult"), object: nil, userInfo: info)
  }

  /// options: adUnitId (String), host (UIView), root (UIViewController), background (UIColor)
  /// Returns the banner height in points, or 0 if it could not be shown.
  @objc(show:)
  public static func show(_ options: NSDictionary) -> NSNumber {
    guard let host = options["host"] as? UIView,
      let unitId = options["adUnitId"] as? String
    else { return 0 }
    start()
    if banner == nil {
      let width = host.frame.inset(by: host.safeAreaInsets).width
      let view = BannerView(adSize: currentOrientationAnchoredAdaptiveBanner(width: width))
      view.adUnitID = unitId
      view.rootViewController = options["root"] as? UIViewController
      view.translatesAutoresizingMaskIntoConstraints = false
      host.addSubview(view)
      NSLayoutConstraint.activate([
        view.bottomAnchor.constraint(equalTo: host.safeAreaLayoutGuide.bottomAnchor),
        view.centerXAnchor.constraint(equalTo: host.centerXAnchor),
      ])
      view.load(Request())
      banner = view
    }
    if let color = options["background"] as? UIColor {
      banner?.backgroundColor = color
    }
    banner?.isHidden = false
    host.layoutIfNeeded()
    return NSNumber(value: Double(banner?.adSize.size.height ?? 0))
  }

  @objc(hide)
  public static func hide() {
    banner?.isHidden = true
  }

  /// options: rewarded (String unit ID), interstitial (String unit ID)
  @objc(preload:)
  public static func preload(_ options: NSDictionary) {
    start()
    if let r = options["rewarded"] as? String, !r.isEmpty { rewardedUnit = r }
    if let i = options["interstitial"] as? String, !i.isEmpty { interstitialUnit = i }
    loadRewarded()
    loadInterstitial()
  }

  static func loadRewarded() {
    guard !rewardedUnit.isEmpty, rewarded == nil, !loadingRewarded else { return }
    loadingRewarded = true
    RewardedAd.load(with: rewardedUnit, request: Request()) { ad, _ in
      loadingRewarded = false
      rewarded = ad
      if ad != nil { post(["kind": "ready"]) }
    }
  }

  static func loadInterstitial() {
    guard !interstitialUnit.isEmpty, interstitial == nil, !loadingInterstitial else { return }
    loadingInterstitial = true
    InterstitialAd.load(with: interstitialUnit, request: Request()) { ad, _ in
      loadingInterstitial = false
      interstitial = ad
      if ad != nil { post(["kind": "ready"]) }
    }
  }

  @objc(rewardedReady)
  public static func rewardedReady() -> NSNumber {
    return NSNumber(value: rewarded != nil)
  }

  @objc(interstitialReady)
  public static func interstitialReady() -> NSNumber {
    return NSNumber(value: interstitial != nil)
  }

  @objc(showRewarded:)
  public static func showRewarded(_ options: NSDictionary) {
    guard let ad = rewarded else {
      loadRewarded()
      post(["kind": "rewarded", "ok": false])
      return
    }
    rewarded = nil
    delegate.kind = "rewarded"
    delegate.earned = false
    ad.fullScreenContentDelegate = delegate
    ad.present(from: options["root"] as? UIViewController) {
      delegate.earned = true
    }
  }

  @objc(showInterstitial:)
  public static func showInterstitial(_ options: NSDictionary) {
    guard let ad = interstitial else {
      loadInterstitial()
      post(["kind": "interstitial", "ok": false])
      return
    }
    interstitial = nil
    delegate.kind = "interstitial"
    delegate.earned = false
    ad.fullScreenContentDelegate = delegate
    ad.present(from: options["root"] as? UIViewController)
  }

  static func finished(kind: String, ok: Bool, earned: Bool) {
    post(["kind": kind, "ok": ok, "earned": earned])
    if kind == "rewarded" { loadRewarded() } else { loadInterstitial() }
  }
}

/// Reports when a full-screen ad closes (or fails to open).
class FullScreenDelegate: NSObject, FullScreenContentDelegate {
  var kind = ""
  var earned = false

  func adDidDismissFullScreenContent(_ ad: FullScreenPresentingAd) {
    AppBannerProvider.finished(kind: kind, ok: true, earned: earned)
  }

  func ad(
    _ ad: FullScreenPresentingAd, didFailToPresentFullScreenContentWithError error: Error
  ) {
    AppBannerProvider.finished(kind: kind, ok: false, earned: false)
  }
}
