import { platform } from "../platform";
import { getSettings } from "../shared/settings";
import { PLAYER_PORT_NAME } from "../shared/types";
import { isFromPopup, parsePlayerCommand } from "../shared/validate";
import { setLookEverywhere } from "./icon-state";
import { cancelPendingPopupTranslation, handleCommand, stopIfReading, togglePlayback } from "./orchestrator";
import { addPort, broadcast, hasPortForTab, removePort } from "./player-state";

const TOGGLE_PLAYBACK_COMMAND = "toggle-playback";

async function showMasterLook(): Promise<void> {
  const { masterEnabled } = await getSettings();
  await setLookEverywhere(masterEnabled);
}

platform.runtime.onInstalled(() => void showMasterLook());
platform.runtime.onStartup(() => void showMasterLook());

// The popup player connects, names its tab, and sends commands; state comes back on the same port.
// Only our own popup may connect, and only valid commands are acted on.
platform.runtime.onConnect((port) => {
  if (port.name !== PLAYER_PORT_NAME) return;
  if (!isFromPopup(port.sender)) {
    port.disconnect();
    return;
  }
  port.onMessage(async (raw: unknown) => {
    const command = parsePlayerCommand(raw);
    if (!command) return;
    addPort(port, command.tabId);
    await handleCommand(command);
    await broadcast();
  });
  port.onDisconnect(() => {
    const tabId = removePort(port);
    if (tabId !== undefined && !hasPortForTab(tabId)) cancelPendingPopupTranslation(tabId);
  });
});

platform.commands.onCommand((command, tab) => {
  if (command === TOGGLE_PLAYBACK_COMMAND && tab?.id !== undefined) void togglePlayback(tab.id);
});

// Stop when the reading tab loads a new page or closes. status needs no "tabs" permission.
platform.tabs.onUpdated((tabId, changeInfo) => {
  if (changeInfo.status === "loading") void stopIfReading(tabId);
});
platform.tabs.onRemoved((tabId) => void stopIfReading(tabId));
