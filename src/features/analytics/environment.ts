export function analyticsEnvironment(value: string | undefined) {
  return value === "production" || value === "preview" ? value : "development";
}
