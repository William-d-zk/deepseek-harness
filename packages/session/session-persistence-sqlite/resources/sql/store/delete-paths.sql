-- Removes the path rows rooted at one Segment. The guard against deleting paths is lifted around this statement.
-- Binds: segment_id.
DELETE FROM segment_paths WHERE segment_id = ?;
