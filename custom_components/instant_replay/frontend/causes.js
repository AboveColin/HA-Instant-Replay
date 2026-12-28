// Reads in the logbook which automation or person was behind a change.

export const causeKey = ({ entityId, time }) => `${entityId} ${Math.round(time / 1000)}`;

export async function loadCauses(ask, changes, states, start, end) {
  const entityIds = [...new Set(changes.filter((change) => change.worthTelling).map((change) => change.entityId))];
  if (!entityIds.length) return new Map();
  const entries = await ask({
    type: "logbook/get_events",
    start_time: new Date(start).toISOString(),
    end_time: new Date(end).toISOString(),
    entity_ids: entityIds,
  }).catch(() => []); // Without the logbook there is still a replay, only without causes.
  const people = new Map(
    Object.values(states)
      .filter((state) => state.entity_id.startsWith("person.") && state.attributes.user_id)
      .map((state) => [state.attributes.user_id, state.attributes.friendly_name])
  );
  const causes = new Map();
  for (const entry of entries) {
    if (!entry.entity_id) continue;
    const cause = nameOfCause(entry, people);
    if (cause) causes.set(causeKey({ entityId: entry.entity_id, time: entry.when * 1000 }), cause);
  }
  return causes;
}

function nameOfCause(entry, people) {
  const byAnotherEntity = entry.context_entity_id && entry.context_entity_id !== entry.entity_id;
  return (
    entry.context_name ??
    (byAnotherEntity ? (entry.context_entity_id_name ?? entry.context_entity_id) : people.get(entry.context_user_id))
  );
}
