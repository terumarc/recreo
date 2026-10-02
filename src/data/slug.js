/** URL-safe id from a title: "ALFIE'S MISSION: EL PUEBLO" → "alfies-mission-el-pueblo". */
export function slugify(input) {
  return String(input ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
