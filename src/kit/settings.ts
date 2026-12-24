// A settings screen shared by the games: sound, start over, about and privacy.
import { isMuted, setMuted, sfx } from "./sound";
import { h, sheet, toast, type Screen } from "./ui";

export interface SettingsOpts {
  about: string;
  privacy: string;
  onReset: () => Promise<void>;
  back: () => void;
  backIcon: string;
}

export function settingsScreen(o: SettingsOpts): Screen {
  let root: HTMLElement;
  const draw = () => {
    root.replaceChildren(
      h("div", { class: "row", style: { marginBottom: "12px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: o.backIcon, onclick: o.back }), h("h2", { class: "grow" }, "Settings")),
      h("div", { class: "switch" }, h("span", {}, "Sound effects"), h("button", { class: `toggle ${isMuted() ? "" : "on"}`, "aria-label": "Sound", onclick: () => (setMuted(!isMuted()), draw(), sfx.tap()) })),
      h(
        "div",
        { class: "switch" },
        h("span", {}, "Start over"),
        h(
          "button",
          {
            class: "btn",
            style: { minHeight: "40px" },
            onclick: async () => {
              const v = await sheet(h("div", { class: "col" }, h("h2", {}, "Start over?"), h("p", {}, "All your progress will be cleared. This can't be undone.")), [
                { label: "Start over", value: "yes", kind: "primary" },
                { label: "Keep my progress", value: "no" },
              ]);
              if (v === "yes") {
                await o.onReset();
                toast("Progress cleared");
              }
            },
          },
          "Start over",
        ),
      ),
      h(
        "div",
        { class: "card sand", style: { marginTop: "16px" } },
        h("h3", {}, "About"),
        h("p", { class: "muted", style: { marginTop: "6px", fontSize: "14.5px" } }, o.about),
        h("p", { class: "muted", style: { marginTop: "8px", fontSize: "14.5px" } }, `Privacy policy: ${o.privacy}`),
      ),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted: draw,
    back: () => (o.back(), true),
  };
}
