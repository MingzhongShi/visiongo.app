-- Contact inquiries are also forwarded to VisionCloud (SDK credits 5), where VisionPM opens a sales lead.
-- Inquiries older than 30 days when this runs are not forwarded.
ALTER TABLE contact_inquiries ADD COLUMN cloud_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE contact_inquiries ADD COLUMN cloud_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE contact_inquiries ADD COLUMN cloud_next_attempt_at INTEGER NOT NULL DEFAULT 0;
UPDATE contact_inquiries SET cloud_status = 'skipped'
  WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days');
