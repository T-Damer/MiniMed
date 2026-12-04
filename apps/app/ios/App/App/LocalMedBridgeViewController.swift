import Capacitor
import UIKit

@objc(LocalMedBridgeViewController)
final class LocalMedBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LocalMedDatabasePlugin())
        bridge?.registerPluginInstance(LocalMedPowerPlugin())
        bridge?.registerPluginInstance(LocalMedPatientVaultPlugin())
        bridge?.registerPluginInstance(LocalMedHealthTelemetryPlugin())
        if #available(iOS 16.2, *) {
            bridge?.registerPluginInstance(LocalMedRecordingActivityPlugin())
            bridge?.registerPluginInstance(LocalMedSignumWidgetPlugin())
        }
    }
}

@objc(LocalMedPowerPlugin)
final class LocalMedPowerPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "LocalMedPowerPlugin"
    let jsName = "LocalMedSystemUi"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "getPowerState", returnType: CAPPluginReturnPromise)]

    override func load() {
        UIDevice.current.isBatteryMonitoringEnabled = true
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(powerChanged(_:)), name: .NSProcessInfoPowerStateDidChange, object: nil)
        center.addObserver(self, selector: #selector(powerChanged(_:)), name: UIDevice.batteryLevelDidChangeNotification, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    private func powerState() -> [String: Any] {
        var state: [String: Any] = ["powerSave": ProcessInfo.processInfo.isLowPowerModeEnabled]
        let level = UIDevice.current.batteryLevel
        if level >= 0 { state["batteryLevel"] = level }
        return state
    }

    @objc private func powerChanged(_ notification: Notification) {
        DispatchQueue.main.async { self.notifyListeners("powerStateChanged", data: self.powerState()) }
    }

    @objc func getPowerState(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.powerState()) }
    }
}
