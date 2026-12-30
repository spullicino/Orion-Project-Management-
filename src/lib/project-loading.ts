/** Which loading shape fits the address while a projects page opens (pure, for tests). */
export function projectLoadingKind(pathname: string): "board" | "kanban" | "project" | "list" {
  const m = /^\/projects\/([0-9a-f-]{36})(?:\/([^/]+))?/i.exec(pathname);
  if (!m) return "list";
  if (!m[2] || m[2] === "board") return "board";
  if (m[2] === "kanban") return "kanban";
  return "project";
}
