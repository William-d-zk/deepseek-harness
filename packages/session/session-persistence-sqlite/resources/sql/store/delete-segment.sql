-- Removes one Segment once nothing references it.
-- Binds: segment_id.
DELETE FROM segments WHERE segment_id = ?;
