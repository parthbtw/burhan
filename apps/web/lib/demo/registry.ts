import "server-only";
// The Official Presence Registry against the demo store: list, add, and lifecycle edits.
import type {
  RegistryChannel,
  RegistryCreateRequest,
  RegistryUpdateRequest,
} from "@/lib/contracts";
import type { Viewer } from "./access";
import { audit } from "./cases";
import { invalid, notFound } from "./errors";
import { getStore, mutate, nextId } from "./store";
import type { ChannelRow } from "./types";
import { toRegistryChannel } from "./views";

export function listRegistry(): RegistryChannel[] {
  const store = getStore();
  const entityOrder = new Map(
    store.entities.map((row, index) => [row.id, index]),
  );
  return [...store.channels]
    .sort(
      (a, b) =>
        (entityOrder.get(a.entity_id) ?? 0) -
          (entityOrder.get(b.entity_id) ?? 0) ||
        a.channel_type.localeCompare(b.channel_type) ||
        a.value.localeCompare(b.value),
    )
    .map(toRegistryChannel);
}

function normalizeValue(
  type: ChannelRow["channel_type"],
  value: string,
): string {
  const trimmed = value.trim();
  if (type === "sms_sender_id") return trimmed.toUpperCase();
  if (type === "domain" || type === "email_domain")
    return trimmed.toLowerCase();
  return trimmed;
}

// Rule 3.5.7: a channel is verified only with a source URL and a verification date.
// Without both it is stored as a "Demo placeholder" and never proves a message official.
function isPlaceholder(
  source: string | null,
  verifiedAt: string | null,
): boolean {
  return !source || !verifiedAt;
}

export function addRegistryChannel(
  input: RegistryCreateRequest,
  viewer: Viewer,
  now: Date = new Date(),
): RegistryChannel {
  const store = getStore();
  const entity = store.entities.find((row) => row.slug === input.entity_slug);
  if (!entity) throw invalid("This entity is not in the Registry.");
  const value = normalizeValue(input.channel_type, input.value);
  const duplicate = store.channels.some(
    (row) => row.channel_type === input.channel_type && row.value === value,
  );
  if (duplicate) throw invalid("This channel is already in the Registry.");
  const iso = now.toISOString();
  const source = input.source_url?.trim() || null;
  const verifiedAt = input.verified_at ?? null;
  const row: ChannelRow = {
    id: nextId("ch"),
    entity_id: entity.id,
    channel_type: input.channel_type,
    value,
    display_value: input.display_value?.trim() || input.value.trim(),
    label_en: null,
    label_ar: null,
    platform: input.platform?.trim() || null,
    status: "active",
    owner_name: input.owner_name?.trim() || null,
    owner_role: input.owner_role?.trim() || null,
    source_url: source,
    verified_at: verifiedAt,
    is_placeholder: isPlaceholder(source, verifiedAt),
    renewal_due_at: input.renewal_due_at ?? null,
    is_demo: true,
    created_at: iso,
    updated_at: iso,
  };
  mutate((draft) => {
    draft.channels.push(row);
    audit(
      draft,
      viewer.display_name,
      "registry_channel_added",
      "channel",
      row.id,
      now,
    );
  });
  return toRegistryChannel(row);
}

export function updateRegistryChannel(
  input: RegistryUpdateRequest,
  viewer: Viewer,
  now: Date = new Date(),
): RegistryChannel {
  const row = getStore().channels.find((item) => item.id === input.id);
  if (!row) throw notFound("The channel");
  mutate((draft) => {
    if (input.status !== undefined) row.status = input.status;
    if (input.display_value !== undefined)
      row.display_value = input.display_value;
    if (input.owner_name !== undefined) row.owner_name = input.owner_name;
    if (input.owner_role !== undefined) row.owner_role = input.owner_role;
    if (input.source_url !== undefined) row.source_url = input.source_url;
    if (input.verified_at !== undefined) row.verified_at = input.verified_at;
    if (input.renewal_due_at !== undefined)
      row.renewal_due_at = input.renewal_due_at;
    row.is_placeholder = isPlaceholder(row.source_url, row.verified_at);
    row.updated_at = now.toISOString();
    audit(
      draft,
      viewer.display_name,
      "registry_channel_updated",
      "channel",
      row.id,
      now,
    );
  });
  return toRegistryChannel(row);
}
