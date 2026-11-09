import type { ReactNode } from "react";

const SECTION_SIGN_COLORS: Record<string, string> = {
  "0": "#000000",
  "1": "#0000AA",
  "2": "#00AA00",
  "3": "#00AAAA",
  "4": "#AA0000",
  "5": "#AA00AA",
  "6": "#FFAA00",
  "7": "#AAAAAA",
  "8": "#555555",
  "9": "#5555FF",
  a: "#55FF55",
  b: "#55FFFF",
  c: "#FF5555",
  d: "#FF55FF",
  e: "#FFFF55",
  f: "#FFFFFF",
};

interface MinecraftTextStyle {
  color?: string;
  fontWeight?: "bold";
  fontStyle?: "italic";
  textDecorationLine?: string;
}

export function parseMinecraftText(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const segments = text.split(/§([0-9a-fk-or])/i);
  const decorations = new Set<string>();
  let style: MinecraftTextStyle = {};
  let textOffset = 0;

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];

    if (i % 2 === 0) {
      if (segment) {
        const key = `${textOffset}:${segment}`;
        textOffset += segment.length;
        nodes.push(
          <span key={key} style={Object.keys(style).length > 0 ? { ...style } : undefined}>
            {segment}
          </span>
        );
      }
      continue;
    }

    const code = segment.toLowerCase();
    if (code === "r") {
      decorations.clear();
      style = {};
    } else if (SECTION_SIGN_COLORS[code]) {
      decorations.clear();
      style = { color: SECTION_SIGN_COLORS[code] };
    } else if (code === "l") {
      style = { ...style, fontWeight: "bold" };
    } else if (code === "o") {
      style = { ...style, fontStyle: "italic" };
    } else if (code === "n" || code === "m") {
      decorations.add(code === "n" ? "underline" : "line-through");
      style = { ...style, textDecorationLine: Array.from(decorations).join(" ") };
    }
  }

  return nodes;
}
