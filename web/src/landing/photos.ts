import caregiverA from "./photos/caregiver-a.webp";
import caregiverB from "./photos/caregiver-b.webp";
import client from "./photos/client.webp";
import family from "./photos/family.webp";
import morning900 from "./photos/morning-900.webp";
import morning1600 from "./photos/morning-1600.webp";
import scheduler from "./photos/scheduler.webp";
import visit from "./photos/visit.webp";

// Owner ruling 2026-12-12: Pexels photos, as illustrations only (Pexels license: free to use, no credit required; the
// sources and photographers are listed in docs/credits/photos.md). No photo shows a person from a run, a user or a
// quote: every one sits in a figure whose caption says it is an illustration.

/** The morning photo: someone calling from bed. Its cards come from the run, never from the photo. */
export const MORNING_PHOTO = {
  src: morning1600,
  srcSet: `${morning900} 900w, ${morning1600} 1600w`,
  width: 1600,
  height: 1066,
  alt: "A woman wrapped in a blanket sits up in bed, making a phone call.",
} as const;

/** The built-for mosaic: a role under each photo, never a name. Order is the grid's, three across. */
export const ROLE_PHOTOS = [
  { key: "caregiver-a", src: caregiverA, role: "Caregiver", alt: "A smiling caregiver in blue scrubs with a stethoscope." },
  { key: "client", src: client, role: "Client", alt: "An older woman in glasses and a red top, smiling." },
  { key: "scheduler", src: scheduler, role: "Scheduler", alt: "A scheduler with a headset and a clipboard, on a call." },
  { key: "caregiver-b", src: caregiverB, role: "Caregiver", alt: "A smiling caregiver in navy scrubs, arms crossed." },
  { key: "family", src: family, role: "Family", alt: "An adult daughter greets her smiling mother in a garden." },
  { key: "visit", src: visit, role: "A visit", alt: "A caregiver gently helps an older woman at home." },
] as const;

/** Every role photo is cropped to 400 × 500. */
export const ROLE_PHOTO_SIZE = { width: 400, height: 500 } as const;
