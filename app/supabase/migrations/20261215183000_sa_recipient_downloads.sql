-- The operator provisions the private sa-downloads bucket via the Storage API.
-- Never allow signing/listing another recipient's paths. No client uploads,
-- changes to existing policies, or additional schema privileges.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'sa-downloads' AND public) THEN
    RAISE EXCEPTION 'sa-downloads must be private';
  END IF;
END $$;

CREATE POLICY sa_downloads_recipient_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'sa-downloads' AND (select auth.uid())::text = split_part(name, '/', 1));

-- Rollback: DROP POLICY sa_downloads_recipient_read ON storage.objects;
