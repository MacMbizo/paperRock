/** Local YYYY-MM-DD string using system local date (no UTC date shift). */
export function localIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const dailyNotePath = (date: Date = new Date()): string => `Daily/${localIsoDate(date)}.md`;

export function dailyNoteTemplate(date: Date = new Date()): string {
  const day = localIsoDate(date);
  return `---
date: ${day}
tags:
  - daily
---

# ${day}

## Focus

- [ ] 

## Notes

`;
}
