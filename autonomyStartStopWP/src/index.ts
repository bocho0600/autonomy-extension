import { ExtensionContext } from "@foxglove/extension";

import { initAutonomyStartStopWPsPanel } from "./AutonomyStartStopPanel";

export function activate(extensionContext: ExtensionContext): void {
  extensionContext.registerPanel({ name: "Autonomy Start/Stop WPs", initPanel: initAutonomyStartStopWPsPanel });
}
