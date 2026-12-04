-- Removes one stored Session. Its head Segment stays while another Session's history runs through it.
-- Binds: session_id.
DELETE FROM sessions WHERE session_id = ?;
