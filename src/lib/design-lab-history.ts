import { SPORT_MENU } from "./product-mockups";

// Never build a proof from a different concept's current form values.
export type MakerInputs = {
  sportKey: string;
  itemIdx: number;
  style: string;
  primaryColor: string;
  secondaryColor: string;
  extraColors: string[];
  teamName: string;
  backNumber: string;
  idea: string;
  logo: string | null;
  reference: string | null;
};
type Details = MakerInputs & { option: number; revision: number; legacy?: boolean };
export type Concept = { img: string; token?: string; details: Details };

const hex = (v: unknown): v is string => typeof v === "string" && /^#[a-f0-9]{6}$/i.test(v);
const image = (v: unknown): v is string => typeof v === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(v);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0 && n < 100000;

function inputsOf(d: Partial<Details>): MakerInputs {
  const group = SPORT_MENU.find(s => s.key === d.sportKey) ?? SPORT_MENU[0];
  const itemIdx = d.itemIdx && Number.isInteger(d.itemIdx) && group.items[d.itemIdx] ? d.itemIdx : 0;
  const styles = group.items[itemIdx].styles;
  return {
    sportKey: group.key, itemIdx, style: d.style && styles.includes(d.style) ? d.style : styles[0],
    primaryColor: hex(d.primaryColor) ? d.primaryColor : "#0A0A0A",
    secondaryColor: hex(d.secondaryColor) ? d.secondaryColor : "#B8A36C",
    extraColors: Array.isArray(d.extraColors) ? d.extraColors.filter(hex).slice(0, 2) : [],
    teamName: typeof d.teamName === "string" ? d.teamName.slice(0, 30) : "",
    backNumber: typeof d.backNumber === "string" ? d.backNumber.slice(0, 4) : "",
    idea: typeof d.idea === "string" ? d.idea.slice(0, 500) : "",
    logo: image(d.logo) ? d.logo : null,
    reference: image(d.reference) ? d.reference : null,
  };
}

export function readMakerDraft(raw: string) {
  const d = JSON.parse(raw);
  const inputs = inputsOf(d);
  const entries: Concept[] = Array.isArray(d.history)
    ? d.history.filter((item: Concept) => image(item?.img)).slice(0, 12)
    : [];
  // Older drafts stored the selected image twice and didn't bind inputs to
  // each thumbnail. Let the customer review these with a designer.
  const active = image(d.image);
  const selected = active ? entries.find(h => h.img === d.image && h.token === d.cleanToken) : undefined;
  if (selected) entries.splice(entries.indexOf(selected), 1);
  if (active) entries.unshift({ img: d.image, token: d.cleanToken, details: d.details ?? selected?.details });
  const history = entries.map(({ img, token, details }, index): Concept => ({
    img, token: typeof token === "string" ? token : undefined,
    details: details && positive(details.option) && positive(details.revision) && hex(details.primaryColor) && hex(details.secondaryColor)
      ? { ...inputsOf(details), option: details.option, revision: details.revision, legacy: !!details.legacy }
      : { ...inputs, option: entries.length - index, revision: 1, legacy: true },
  }));
  return { inputs, history, active: active ? history[0] : null };
}

export function nextProofVersion(history: Concept[], base?: Concept | null) {
  if (!base) return { option: Math.max(0, ...history.map(h => h.details.option)) + 1, revision: 1 };
  const { option, revision } = base.details;
  const previous = history.filter(h => h.details.option === option).map(h => h.details.revision);
  return { option, revision: Math.max(revision, ...previous) + 1 };
}
