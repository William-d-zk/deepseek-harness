-- Removes the stored events of one Segment. The guard against deleting events is lifted around this statement.
-- Binds: segment_id.
DELETE FROM events WHERE segment_id = ?;
