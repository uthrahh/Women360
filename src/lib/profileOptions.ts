import type { WheelItem } from "@/components/ui/WheelPicker";

/**
 * The questions a profile is set up with, shared by her own onboarding and by a family profile she keeps for someone else, so the two
 * always ask the same things in the same words.
 */

// Wheels for the two cycle numbers. "Not sure" first, so leaving it alone stays unanswered.
const range = (from: number, to: number, unit: string): WheelItem<string>[] => [
  { value: "", label: "Not sure" },
  ...Array.from({ length: to - from + 1 }, (_, i) => ({ value: String(from + i), label: `${from + i} ${unit}` })),
];
export const CYCLE_LENGTHS = range(15, 90, "days");
export const PERIOD_LENGTHS = range(1, 15, "days");

// What she picks for "where are you in your reproductive life?", as the stored life stage.
export type LifeStageValue = "REPRODUCTIVE" | "PERIMENOPAUSE" | "MENOPAUSE" | "POSTMENOPAUSE";
export const LIFE_STAGE: Record<string, LifeStageValue> = {
  "Regular cycles": "REPRODUCTIVE",
  "Perimenopause": "PERIMENOPAUSE",
  "Menopause": "MENOPAUSE",
  "Postmenopause": "POSTMENOPAUSE",
};

export const ALLERGY_OPTIONS = [
  "Penicillin",
  "Sulfa drugs",
  "Aspirin or NSAIDs",
  "Latex",
  "Peanuts",
  "Tree nuts",
  "Shellfish",
  "Eggs",
  "Milk or dairy",
  "Gluten or wheat",
  "Soy",
  "Pollen or hay fever",
  "Dust mites",
  "Pet dander",
  "Insect stings",
];

// Categories rather than brand names: easy to recognise, and enough to flag
// things worth knowing about. Doses and reminders are set up later, under
// Health → My medicines.
export const MEDICATION_OPTIONS = [
  "Hormonal contraception",
  "Hormone replacement therapy",
  "Thyroid medication",
  "Blood pressure medication",
  "Cholesterol medication",
  "Diabetes medication",
  "Antidepressant or anxiety medication",
  "Pain relief (e.g. paracetamol, ibuprofen)",
  "Antihistamines",
  "Asthma inhaler",
  "Blood thinners",
  "Iron, folate or vitamin supplements",
];

/** Asked for a family profile, who may be anyone. A woman's own account doesn't ask it. */
export const GENDERS = ["Woman", "Man", "Non-binary", "Prefer not to say"] as const;
export type Gender = (typeof GENDERS)[number];
