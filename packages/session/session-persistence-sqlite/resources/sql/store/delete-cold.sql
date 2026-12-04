-- Removes the cold archive locator of one Segment; the archive file is removed after the transaction commits.
-- Binds: segment_id.
DELETE FROM cold_segments WHERE segment_id = ?;
