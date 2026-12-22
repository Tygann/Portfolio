from datetime import datetime, timezone
import hashlib
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from fixture_transport import fixture_path, signed_request, upload_fixture, read_approved, verify_existing_fixture

SHA=hashlib.sha256(b"PK\x03\x04demo").hexdigest()
KEY="a"*32
SECRET="b"*64

class UploadTests(unittest.TestCase):
    def test_content_addressed_path(self):
        self.assertEqual(fixture_path("renfo",SHA),f"/marketing-fixtures/approved/renfo/{SHA}.zip")
        for app,sha in [("other",SHA),("renfo","../bad")]:
            with self.assertRaises(ValueError): fixture_path(app,sha)
    def test_pinned_archive_preflight(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"fixture.zip"; p.write_bytes(b"PK\x03\x04demo")
            self.assertEqual(read_approved("renfo",p,SHA),p.read_bytes())
            with self.assertRaises(ValueError): read_approved("renfo",p,"0"*64)
            with self.assertRaises(ValueError): read_approved("iwatch",p,SHA)
            link=Path(d)/"link"; link.symlink_to(p)
            with self.assertRaises(ValueError): read_approved("renfo",link,SHA)
    def test_put_and_independent_get_verify(self):
        with patch("fixture_transport.build_opener") as op:
            op.return_value.open.side_effect=[io.BytesIO(b""),io.BytesIO(b"PK\x03\x04demo")]
            upload_fixture("renfo",SHA,b"PK\x03\x04demo",KEY,SECRET)
            calls=op.return_value.open.call_args_list
            self.assertEqual([c.args[0].method for c in calls],["PUT","GET"])
            self.assertEqual(calls[0].args[0].data,b"PK\x03\x04demo")
            self.assertNotIn(SECRET,str(calls[0].args[0].headers))
    def test_live_probe_only_rewrites_verified_identical_bytes(self):
        with patch("fixture_transport.build_opener") as op:
            op.return_value.open.return_value=io.BytesIO(b"bad")
            with patch("fixture_transport.upload_fixture") as upload:
                with self.assertRaises(ValueError): verify_existing_fixture("renfo",SHA,KEY,SECRET)
                upload.assert_not_called()
        with patch("fixture_transport.build_opener") as op:
            op.return_value.open.return_value=io.BytesIO(b"PK\x03\x04demo")
            with patch("fixture_transport.upload_fixture") as upload:
                verify_existing_fixture("renfo",SHA,KEY,SECRET)
                upload.assert_called_once_with("renfo",SHA,b"PK\x03\x04demo",KEY,SECRET)
    def test_rejects_changed_digest_before_network(self):
        with patch("fixture_transport.build_opener") as op:
            with self.assertRaises(ValueError): upload_fixture("renfo",SHA,b"bad",KEY,SECRET)
            op.assert_not_called()
if __name__=="__main__": unittest.main()
