import "server-only";
// The public Official Directory: search and entity pages, with a source and a date on each item.
import type { DirectoryEntity } from "@/lib/contracts";
import { notFound } from "./errors";
import { getStore } from "./store";
import { foldForMatching } from "./text-normalize";
import { toDirectoryEntity, toDirectorySummary } from "./views";

export function searchDirectory(query: string | null) {
  const store = getStore();
  const needle = foldForMatching(query ?? "").trim();
  const entities = store.entities.filter((entity) => {
    if (!needle) return true;
    const haystack = [
      entity.slug,
      entity.name_en,
      entity.name_ar,
      entity.short_name_en,
      entity.short_name_ar,
      entity.website_url ?? "",
      ...entity.aliases,
      ...store.channels
        .filter((channel) => channel.entity_id === entity.id)
        .flatMap((channel) => [channel.value, channel.display_value]),
    ]
      .map(foldForMatching)
      .join(" | ");
    return haystack.includes(needle);
  });
  return { entities: entities.map(toDirectorySummary) };
}

export function getDirectoryEntity(slug: string): DirectoryEntity {
  const entity = getStore().entities.find(
    (row) => row.slug === decodeURIComponent(slug).toLowerCase(),
  );
  if (!entity) throw notFound("This entity");
  return toDirectoryEntity(entity);
}
