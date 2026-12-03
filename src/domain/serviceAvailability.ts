export type ServicePrerequisite = {
  requiresAnyServiceIds?: string[];
};

export function canSelectService(
  service: ServicePrerequisite,
  selectedServiceIds: Iterable<string>,
) {
  const required = service.requiresAnyServiceIds ?? [];
  if (!required.length) return true;
  const selected = new Set(selectedServiceIds);
  return required.some((id) => selected.has(id));
}
