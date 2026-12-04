-- Lists the Segments whose parent is one Segment.
-- Binds: parent segment_id.
SELECT segment_id FROM segments WHERE parent_id = ?;
