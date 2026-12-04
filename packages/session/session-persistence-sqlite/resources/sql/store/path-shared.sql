-- Whether one Segment is still a member of another Session's history.
-- Binds: member segment_id, the Session being removed.
SELECT 1 FROM session_segments WHERE segment_id = ?1 AND session_id != ?2 LIMIT 1;
