export type ResponseKind = "html" | "text";

// Real element nodes only, so prose and text like `a < b` stay text.
const hasElements = (value: string) => {
  const doc = new DOMParser().parseFromString(value, "text/html");
  return !!(doc.body.querySelector("*") || doc.head.querySelector("*"));
};

export const classifyResponse = (value: string): ResponseKind => {
  if (typeof value !== "string" || !value.trim()) return "text";
  if (hasElements(value)) return "html";
  return "text";
};
