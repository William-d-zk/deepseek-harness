-- Lifts the guards against deleting events and Segment paths for the Session removal running in this transaction.
DROP TRIGGER paths_no_delete;
DROP TRIGGER events_no_delete;
