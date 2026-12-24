import StoreKit
import SwiftRs
import Tauri
import UIKit
import WebKit

class BannerArgs: Decodable {
  let adUnitId: String
  let background: String?
}

class BarsArgs: Decodable {
  let dark: Bool
}

class AwakeArgs: Decodable {
  let on: Bool
}

class ShareArgs: Decodable {
  let paths: [String]
  let uris: [String]?
  let mime: String?
  let title: String?
}

class PreloadArgs: Decodable {
  let rewarded: String?
  let interstitial: String?
}

struct AdsReady: Encodable {
  let rewarded: Bool
  let interstitial: Bool
}

struct RewardResult: Encodable {
  let earned: Bool
}

struct ShownResult: Encodable {
  let shown: Bool
}

struct DeviceInfo: Encodable {
  let sdk: Int
  let model: String
}

struct Layout: Encodable {
  let top: Double
  let bottom: Double
  let banner: Double
}

/// Native helpers for the app's web screens: AdMob bottom banner, safe-area layout,
/// keep-awake, the rating prompt and the share sheet.
///
/// Google's ads SDK ships as a binary xcframework, which only the app target can
/// link, so the banner itself lives in the app (`src-tauri/ios-native`, class
/// `AppBannerProvider`) and this plugin calls it through the Objective-C runtime.
class MobileKitPlugin: Plugin {
  weak var webView: WKWebView?
  var bannerHeight: Double = 0
  var bannerShown = false
  var pendingRewarded: Invoke?
  var pendingInterstitial: Invoke?
  var observingAds = false

  @objc public override func load(webview: WKWebView) {
    self.webView = webview
  }

  func layout() -> Layout {
    let insets = webView?.window?.safeAreaInsets ?? .zero
    return Layout(
      top: Double(insets.top),
      bottom: Double(insets.bottom),
      banner: bannerShown ? bannerHeight : 0)
  }

  func sendLayout() {
    try? trigger("layout", data: layout())
  }

  private func bannerProvider() -> AnyObject? {
    return NSClassFromString("AppBannerProvider")
  }

  @objc public func getLayout(_ invoke: Invoke) {
    DispatchQueue.main.async { invoke.resolve(self.layout()) }
  }

  @objc public func showBanner(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(BannerArgs.self)
    DispatchQueue.main.async {
      guard let webView = self.webView, let host = webView.superview else {
        invoke.reject("The app view is not ready yet")
        return
      }
      guard let provider = self.bannerProvider() else {
        invoke.reject("Ads are not set up in this build (run scripts/ios-add-admob.rb)")
        return
      }
      let options = NSMutableDictionary()
      options["adUnitId"] = args.adUnitId
      options["host"] = host
      if let vc = self.manager.viewController { options["root"] = vc }
      if let hex = args.background, let color = UIColor(hex: hex) { options["background"] = color }
      let result = provider.perform(NSSelectorFromString("show:"), with: options)
      let height = (result?.takeUnretainedValue() as? NSNumber)?.doubleValue ?? 0
      self.bannerHeight = height
      self.bannerShown = height > 0
      self.sendLayout()
      invoke.resolve(self.layout())
    }
  }

  @objc public func hideBanner(_ invoke: Invoke) {
    DispatchQueue.main.async {
      _ = self.bannerProvider()?.perform(NSSelectorFromString("hide"))
      self.bannerShown = false
      self.sendLayout()
      invoke.resolve(self.layout())
    }
  }


  // MARK: Rewarded and full-screen ads (shown by AppBannerProvider in the app target,
  // which reports back through a notification once an ad is closed)

  private func observeAds() {
    if observingAds { return }
    observingAds = true
    NotificationCenter.default.addObserver(
      forName: Notification.Name("MobileKitAdResult"), object: nil, queue: .main
    ) { [weak self] note in
      guard let self = self else { return }
      let info = note.userInfo ?? [:]
      let kind = info["kind"] as? String ?? ""
      let ok = info["ok"] as? Bool ?? false
      if kind == "rewarded", let inv = self.pendingRewarded {
        self.pendingRewarded = nil
        if ok {
          inv.resolve(RewardResult(earned: info["earned"] as? Bool ?? false))
        } else {
          inv.reject("No ad is ready yet")
        }
      } else if kind == "interstitial", let inv = self.pendingInterstitial {
        self.pendingInterstitial = nil
        inv.resolve(ShownResult(shown: ok))
      } else if kind == "ready" {
        try? self.trigger("ads", data: self.adsReady())
      }
    }
  }

  private func flag(_ selector: String) -> Bool {
    guard let p = bannerProvider() else { return false }
    let r = p.perform(NSSelectorFromString(selector))
    return (r?.takeUnretainedValue() as? NSNumber)?.boolValue ?? false
  }

  private func adsReady() -> AdsReady {
    return AdsReady(rewarded: flag("rewardedReady"), interstitial: flag("interstitialReady"))
  }

  @objc public func preloadAds(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PreloadArgs.self)
    DispatchQueue.main.async {
      self.observeAds()
      guard let provider = self.bannerProvider() else {
        invoke.reject("Ads are not set up in this build")
        return
      }
      let options = NSMutableDictionary()
      options["rewarded"] = args.rewarded ?? ""
      options["interstitial"] = args.interstitial ?? ""
      _ = provider.perform(NSSelectorFromString("preload:"), with: options)
      invoke.resolve(self.adsReady())
    }
  }

  @objc public func adsStatus(_ invoke: Invoke) {
    DispatchQueue.main.async { invoke.resolve(self.adsReady()) }
  }

  @objc public func showRewarded(_ invoke: Invoke) {
    DispatchQueue.main.async {
      self.observeAds()
      guard let provider = self.bannerProvider() else {
        invoke.reject("Ads are not set up in this build")
        return
      }
      self.pendingRewarded = invoke
      let options = NSMutableDictionary()
      if let vc = self.manager.viewController { options["root"] = vc }
      _ = provider.perform(NSSelectorFromString("showRewarded:"), with: options)
    }
  }

  @objc public func showInterstitial(_ invoke: Invoke) {
    DispatchQueue.main.async {
      self.observeAds()
      guard let provider = self.bannerProvider() else {
        invoke.resolve(ShownResult(shown: false))
        return
      }
      self.pendingInterstitial = invoke
      let options = NSMutableDictionary()
      if let vc = self.manager.viewController { options["root"] = vc }
      _ = provider.perform(NSSelectorFromString("showInterstitial:"), with: options)
    }
  }

  /// Status bar text colour follows the view controller; dark screens want light text.
  @objc public func setSystemBars(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(BarsArgs.self)
    DispatchQueue.main.async {
      self.manager.viewController?.overrideUserInterfaceStyle = args.dark ? .dark : .light
      self.manager.viewController?.setNeedsStatusBarAppearanceUpdate()
      invoke.resolve()
    }
  }

  /// The App Store's rating prompt. Apple decides whether it appears (at most three
  /// times a year per person), so this always resolves, shown or not.
  @objc public func requestReview(_ invoke: Invoke) throws {
    DispatchQueue.main.async {
      if let scene = UIApplication.shared.connectedScenes
        .first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene
      {
        if #available(iOS 16.0, *) {
          AppStore.requestReview(in: scene)
        } else {
          SKStoreReviewController.requestReview(in: scene)
        }
      }
      invoke.resolve()
    }
  }

  @objc public func keepAwake(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(AwakeArgs.self)
    DispatchQueue.main.async {
      UIApplication.shared.isIdleTimerDisabled = args.on
      invoke.resolve()
    }
  }

  @objc public func deviceInfo(_ invoke: Invoke) {
    invoke.resolve(DeviceInfo(sdk: 0, model: UIDevice.current.model))
  }

  @objc public func shareFiles(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ShareArgs.self)
    DispatchQueue.main.async {
      let items: [Any] = args.paths.map { URL(fileURLWithPath: $0) }
      guard !items.isEmpty, let vc = self.manager.viewController else {
        invoke.reject("Nothing to share")
        return
      }
      let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
      sheet.popoverPresentationController?.sourceView = vc.view
      sheet.popoverPresentationController?.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.maxY - 80, width: 1, height: 1)
      vc.present(sheet, animated: true)
      invoke.resolve()
    }
  }

  @objc public func openSettings(_ invoke: Invoke) {
    DispatchQueue.main.async {
      if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
      invoke.resolve()
    }
  }
}

extension UIColor {
  convenience init?(hex: String) {
    var s = hex.trimmingCharacters(in: .whitespaces)
    if s.hasPrefix("#") { s.removeFirst() }
    guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
    self.init(
      red: CGFloat((v >> 16) & 0xFF) / 255,
      green: CGFloat((v >> 8) & 0xFF) / 255,
      blue: CGFloat(v & 0xFF) / 255,
      alpha: 1)
  }
}

@_cdecl("init_plugin_mobilekit")
func initPlugin() -> Plugin {
  return MobileKitPlugin()
}
