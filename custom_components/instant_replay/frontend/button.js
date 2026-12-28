// The button in the toolbar of a dashboard.

import { dashboardOnScreen, isBeingEdited } from "./dashboard.js";

const REWIND_ICON = "M11.5,12L20,18V6M11,18V6L2.5,12L11,18Z";
const CLASS_NAME = "instant-replay-button";

/** Call this often: Home Assistant builds the toolbar again when somebody opens another dashboard. */
export function keepButtonInToolbar(label, open) {
  const toolbar = dashboardOnScreen()?.shadowRoot?.querySelector(".action-items");
  if (!toolbar) return;
  const present = toolbar.querySelector(`:scope > .${CLASS_NAME}`);
  if (isBeingEdited()) {
    present?.remove();
    return;
  }
  if (present) return;
  const button = Object.assign(document.createElement("ha-icon-button"), { path: REWIND_ICON, label, className: CLASS_NAME });
  button.title = label;
  button.addEventListener("click", open);
  toolbar.prepend(button);
}
