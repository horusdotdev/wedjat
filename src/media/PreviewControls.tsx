import { ChevronDown, Moon, Sun } from "lucide-react";
import { useCallback, useState } from "react";

type Theme = "light" | "dark";
interface Options {
  screens: Map<string, string>;
  themed: boolean;
}

// Template contents are inert. Never attach export nodes to the review document,
// even temporarily, or parse them in a document that can fetch resources.
export function readOptions(html: string): Options {
  const template = document.createElement("template");
  template.innerHTML = html;
  const screens = new Map<string, string>();
  let themed = false;
  for (const meta of template.content.querySelectorAll("meta[name][content]")) {
    const value = meta.getAttribute("content")!.trim();
    if (meta.getAttribute("name") === "wedjat-screen" && value && !screens.has(value)) {
      screens.set(value, meta.getAttribute("data-label")?.trim() || value);
    }
    if (meta.getAttribute("name") === "wedjat-theme") {
      const themes = value.split(/\s+/);
      if (themes.includes("light") && themes.includes("dark")) themed = true;
    }
  }
  return { screens, themed };
}

export interface PrototypeSettings {
  register: (id: string, options: Options) => void;
  recentScreens: string[];
  theme: Theme;
}

// Alternatives can expose overlapping sets of screens. Keep each on its last
// supported choice, including when a slower alternative finishes loading.
export function currentScreen(options: Options, recentScreens: string[]) {
  return recentScreens.find((id) => options.screens.has(id)) ?? options.screens.keys().next().value;
}

export function usePreviewControls(defaultTheme?: string) {
  const [optionsByAsset, setOptionsByAsset] = useState(new Map<string, Options>());
  const [recentScreens, setRecentScreens] = useState<string[]>([]);
  const [theme, setTheme] = useState<Theme>(defaultTheme === "dark" ? "dark" : "light");
  const register = useCallback((id: string, options: Options) => {
    setOptionsByAsset((prev) => (prev.has(id) ? prev : new Map(prev).set(id, options)));
  }, []);

  function controls(ids: string[], selectedScreens = recentScreens) {
    const options: Options = { screens: new Map(), themed: false };
    for (const id of ids) {
      const item = optionsByAsset.get(id);
      if (!item) continue;
      options.themed ||= item.themed;
      if (item.screens.size > 1)
        for (const [id, label] of item.screens)
          if (!options.screens.has(id)) options.screens.set(id, label);
    }
    if (!options.screens.size && !options.themed) return null;
    return (
      <div className="media-options" role="group" aria-label="Prototype controls">
        {options.screens.size > 1 && (
          <label className="media-screen">
            <select
              aria-label="Prototype screen"
              value={currentScreen(options, selectedScreens)}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setRecentScreens([value, ...recentScreens.filter((id) => id !== value)]);
              }}
            >
              {Array.from(options.screens, ([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
        )}
        {options.themed && (
          <div className="media-theme" role="group" aria-label="Prototype theme">
            {(["light", "dark"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-label={value === "light" ? "Light prototype" : "Dark prototype"}
                title={value === "light" ? "Light prototype" : "Dark prototype"}
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
              >
                {value === "light" ? <Sun /> : <Moon />}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  return { controls, register, recentScreens, theme };
}
