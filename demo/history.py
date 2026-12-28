"""Writes simulated changes into a database, the way the recorder does."""

from __future__ import annotations

import json
import os
from datetime import timedelta
from itertools import count
from pathlib import Path

from homeassistant.components.recorder.db_schema import (
    SCHEMA_VERSION,
    Base,
    EventData,
    Events,
    EventTypes,
    RecorderRuns,
    SchemaChanges,
    StateAttributes,
    States,
    StatesMeta,
)
from house import ENTITIES, Change
from sqlalchemy import create_engine
from sqlalchemy.orm import Session


def write_database(database: Path, changes: list[Change]) -> dict[str, tuple]:
    """Fill a new database and return the last state of every entity."""
    engine = create_engine(f"sqlite:///{database}")
    Base.metadata.create_all(engine)
    start, end = changes[0].at, changes[-1].at
    last: dict[str, tuple] = {}
    with Session(engine) as session:
        session.add(SchemaChanges(schema_version=SCHEMA_VERSION))
        session.add(RecorderRuns(start=start, end=end, created=start))
        metadata = {name: StatesMeta(entity_id=name) for name in ENTITIES}
        triggered = EventTypes(event_type="automation_triggered")
        session.add_all([*metadata.values(), triggered])
        session.flush()
        attribute_ids: dict[str, int] = {}
        state_ids = count(1)
        id_before: dict[str, int] = {}

        def add_state(change: Change, context: bytes, user: bytes | None) -> None:
            text = json.dumps(change.attributes, ensure_ascii=False)
            if text not in attribute_ids:
                shared = text.encode()
                row = StateAttributes(
                    hash=StateAttributes.hash_shared_attrs_bytes(shared),
                    shared_attrs=text,
                )
                session.add(row)
                session.flush()
                attribute_ids[text] = row.attributes_id
            at = change.at.timestamp()
            state_before, changed_at = last.get(change.entity_id, (None, None, at))[::2]
            same = state_before == change.state
            state_id = next(state_ids)
            session.add(
                States(
                    state_id=state_id,
                    old_state_id=id_before.get(change.entity_id),
                    state=change.state,
                    metadata_id=metadata[change.entity_id].metadata_id,
                    attributes_id=attribute_ids[text],
                    last_updated_ts=at,
                    last_changed_ts=changed_at if same else None,
                    context_id_bin=context,
                    context_user_id_bin=user,
                    origin_idx=0,
                )
            )
            id_before[change.entity_id] = state_id
            last[change.entity_id] = (
                change.state,
                change.attributes,
                changed_at if same else at,
            )

        first_moment = start - timedelta(minutes=1)
        for name, entity in ENTITIES.items():
            attributes = {**entity.attributes, **entity.first_attributes}
            first = Change(first_moment, name, entity.first_state, attributes)
            add_state(first, os.urandom(16), None)
        for change in changes:
            context = os.urandom(16)
            person = ENTITIES.get(f"person.{(change.cause or '').lower()}")
            user = bytes.fromhex(person.attributes["user_id"]) if person else None
            if change.cause and not person:
                _add_automation(session, triggered, change, context)
            add_state(change, context, user)
        session.commit()
    engine.dispose()
    return {name: (state, attributes) for name, (state, attributes, _) in last.items()}


def _add_automation(
    session: Session, event_type: EventTypes, change: Change, context: bytes
) -> None:
    slug = change.cause.lower().replace(" ", "_").replace("-", "_")
    text = json.dumps({"name": change.cause, "entity_id": f"automation.{slug}"})
    data = EventData(
        hash=EventData.hash_shared_data_bytes(text.encode()), shared_data=text
    )
    session.add(data)
    session.flush()
    session.add(
        Events(
            event_type_id=event_type.event_type_id,
            data_id=data.data_id,
            time_fired_ts=change.at.timestamp() - 0.05,
            context_id_bin=context,
            origin_idx=0,
        )
    )
