import "@fontsource/sora/400.css";
import "@fontsource/sora/600.css";
import "@fontsource/sora/700.css";
import "./styles.css";
import { banner, setupChrome } from "./kit/native";
import { currentScreen, go, onScreenChange } from "./kit/ui";
import { titleScreen } from "./screens";
import { installTestHooks } from "./testhooks";

onScreenChange((s) => void banner(s.banner, "#16233D"));
history.pushState({ g: 1 }, "");
window.addEventListener("popstate", () => {
  if (currentScreen()?.back?.()) history.pushState({ g: 1 }, "");
});
installTestHooks();
setupChrome("#16233D", true)
  .catch((e) => console.warn("chrome", e))
  .finally(() => go(titleScreen()));
