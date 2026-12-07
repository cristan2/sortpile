/** What a Board name or List title shows as. A blank one (e.g. from an old Backup) still needs a label. */
export function displayName(name: string): string {
  return name.trim() === "" ? "Untitled" : name;
}
