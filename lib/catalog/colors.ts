// BrickLink color names (the naming used in the inventory file) with display hex values.
// Hex values are approximate renders of the real plastic, chosen to look right on screen.

export type BrickColor = {
  name: string; // canonical BrickLink name
  hex: string;
  trans?: boolean;
  metallic?: boolean;
};

const COLORS: BrickColor[] = [
  { name: "White", hex: "#F4F4F4" },
  { name: "Black", hex: "#1B2A34" },
  { name: "Red", hex: "#C91A09" },
  { name: "Blue", hex: "#0055BF" },
  { name: "Yellow", hex: "#F2CD37" },
  { name: "Green", hex: "#237841" },
  { name: "Bright Green", hex: "#4B9F4A" },
  { name: "Dark Green", hex: "#184632" },
  { name: "Lime", hex: "#BBE90B" },
  { name: "Yellowish Green", hex: "#DFEEA5" },
  { name: "Olive Green", hex: "#9B9A5A" },
  { name: "Sand Green", hex: "#A0BCAC" },
  { name: "Tan", hex: "#E4CD9E" },
  { name: "Dark Tan", hex: "#958A73" },
  { name: "Brown", hex: "#583927" },
  { name: "Reddish Brown", hex: "#582A12" },
  { name: "Dark Brown", hex: "#352100" },
  { name: "Light Bluish Gray", hex: "#A0A5A9" },
  { name: "Dark Bluish Gray", hex: "#6C6E68" },
  { name: "Light Gray", hex: "#9BA19D" },
  { name: "Dark Gray", hex: "#6D6E5C" },
  { name: "Orange", hex: "#FE8A18" },
  { name: "Bright Light Orange", hex: "#F8BB3D" },
  { name: "Dark Orange", hex: "#A95500" },
  { name: "Reddish Orange", hex: "#CA4C0B" },
  { name: "Nougat", hex: "#D09168" },
  { name: "Medium Nougat", hex: "#AA7D55" },
  { name: "Light Nougat", hex: "#F6D7B3" },
  { name: "Dark Red", hex: "#720E0F" },
  { name: "Magenta", hex: "#923978" },
  { name: "Dark Pink", hex: "#C870A0" },
  { name: "Bright Pink", hex: "#E4ADC8" },
  { name: "Pink", hex: "#FC97AC" },
  { name: "Coral", hex: "#FF698F" },
  { name: "Lavender", hex: "#E1D5ED" },
  { name: "Medium Lavender", hex: "#AC78BA" },
  { name: "Dark Purple", hex: "#3F3691" },
  { name: "Purple", hex: "#81007B" },
  { name: "Medium Blue", hex: "#5A93DB" },
  { name: "Bright Light Blue", hex: "#9FC3E9" },
  { name: "Light Blue", hex: "#B4D2E3" },
  { name: "Dark Blue", hex: "#0A3463" },
  { name: "Dark Azure", hex: "#078BC9" },
  { name: "Medium Azure", hex: "#36AEBF" },
  { name: "Light Aqua", hex: "#ADC3C0" },
  { name: "Dark Turquoise", hex: "#008F9B" },
  { name: "Bright Light Yellow", hex: "#FFF03A" },
  { name: "Light Yellow", hex: "#FBE696" },
  { name: "Pearl Gold", hex: "#AA7F2E", metallic: true },
  { name: "Flat Silver", hex: "#898788", metallic: true },
  { name: "Pearl Dark Gray", hex: "#575857", metallic: true },
  { name: "Metallic Silver", hex: "#A5A9B4", metallic: true },
  { name: "Chrome Gold", hex: "#BBA53D", metallic: true },
  { name: "Trans-Clear", hex: "#FCFCFC", trans: true },
  { name: "Trans-Black", hex: "#635F52", trans: true },
  { name: "Trans-Red", hex: "#C91A09", trans: true },
  { name: "Trans-Orange", hex: "#F08F1C", trans: true },
  { name: "Trans-Yellow", hex: "#F5CD2F", trans: true },
  { name: "Trans-Green", hex: "#84B68D", trans: true },
  { name: "Trans-Bright Green", hex: "#D9E4A7", trans: true },
  { name: "Trans-Dark Blue", hex: "#0020A0", trans: true },
  { name: "Trans-Light Blue", hex: "#AEEFEC", trans: true },
  { name: "Trans-Medium Blue", hex: "#CFE2F7", trans: true },
  { name: "Trans-Purple", hex: "#A5A5CB", trans: true },
  { name: "Trans-Dark Pink", hex: "#DF6695", trans: true },
  { name: "Glow In Dark White", hex: "#D9D9D9" },
];

const norm = (s: string) => s.toLowerCase().replace(/[\s_]+/g, " ").replace(/\s*-\s*/g, "-").trim();

// Other common spellings → BrickLink name
const ALIASES: Record<string, string> = {
  "light grey": "Light Gray",
  "dark grey": "Dark Gray",
  "light bluish grey": "Light Bluish Gray",
  "dark bluish grey": "Dark Bluish Gray",
  "medium stone grey": "Light Bluish Gray",
  "dark stone grey": "Dark Bluish Gray",
  "bright red": "Red",
  "bright blue": "Blue",
  "bright yellow": "Yellow",
  "dark green": "Dark Green",
  "earth blue": "Dark Blue",
  "reddish brown": "Reddish Brown",
  "brick yellow": "Tan",
  "sand yellow": "Dark Tan",
  "bright orange": "Orange",
  "new dark red": "Dark Red",
  "warm gold": "Pearl Gold",
  "silver metallic": "Flat Silver",
  "transparent": "Trans-Clear",
  "trans clear": "Trans-Clear",
};

const BY_NAME = new Map<string, BrickColor>();
for (const c of COLORS) BY_NAME.set(norm(c.name), c);

export function findColor(name: string): BrickColor | undefined {
  const n = norm(name);
  const direct = BY_NAME.get(n);
  if (direct) return direct;
  const alias = ALIASES[n];
  if (alias) return BY_NAME.get(norm(alias));
  // "Trans Clear" style without the hyphen
  if (n.startsWith("trans ")) return BY_NAME.get(norm("trans-" + n.slice(6)));
  return undefined;
}

/** Color names sorted longest-first, for pulling a color off the end of a merged "Piece Color" cell. */
export const COLOR_NAMES_LONGEST_FIRST = [...COLORS.map((c) => c.name), ...Object.keys(ALIASES)].sort(
  (a, b) => b.length - a.length,
);

export function colorHex(name: string): string {
  return findColor(name)?.hex ?? "#B0B0B0";
}

export function isTrans(name: string): boolean {
  return !!findColor(name)?.trans;
}

export function isMetallic(name: string): boolean {
  return !!findColor(name)?.metallic;
}

export const ALL_COLORS = COLORS;
