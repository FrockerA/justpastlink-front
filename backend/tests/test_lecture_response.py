import json
import unittest
from unittest.mock import MagicMock, patch

from app.services.lecture_service import _parse_lecture_response, generate_lecture


class LectureResponseTests(unittest.TestCase):
    def setUp(self):
        self.payload = {"title": "Python", "summary": "Overview\n\n### Output\nUse print.",
                        "content": '## Escapes\n\n```python\nprint("\\n")\n```'}

    def test_preserves_literal_code_escapes(self):
        self.assertEqual(_parse_lecture_response(json.dumps(self.payload)),
                         tuple(self.payload.values()))

    def test_recovers_invalid_backslash_before_markdown_backtick(self):
        raw = json.dumps(self.payload)
        raw = raw.replace('## Escapes', r'Literal `\` and ## Escapes')
        title, summary, content = _parse_lecture_response(raw)
        self.assertEqual(title, 'Python')
        self.assertEqual(summary, self.payload['summary'])
        self.assertIn('Literal `\\`', content)
        self.assertIn('print("\\n")', content)

    def test_missing_or_invalid_fields_fail_instead_of_saving_raw_json(self):
        for field in self.payload:
            for value in (None, '', '  ', [], {}):
                with self.subTest(field=field, value=value):
                    with self.assertRaises(ValueError):
                        _parse_lecture_response(json.dumps({**self.payload, field: value}))

    def test_truncated_and_plain_markdown_fail(self):
        for raw in ('{"title":"Python","summary":"Intro","content":"cut off',
                    '## Python\nThis is not a complete lecture response.'):
            with self.assertRaises(ValueError):
                _parse_lecture_response(raw)

    def test_json_fences_and_legacy_multiline_summary(self):
        self.assertEqual(_parse_lecture_response('```json\n' + json.dumps(self.payload) + '\n```'),
                         tuple(self.payload.values()))
        self.assertEqual(_parse_lecture_response('TITLE: Python\nSUMMARY: First\nSecond\nCONTENT:\n## Lesson\nBody'),
                         ('Python', 'First\nSecond', '## Lesson\nBody'))

    def test_invalid_generation_never_reaches_database_write(self):
        db = MagicMock()
        with patch('app.services.lecture_service.call_qwen', return_value='{"content":"incomplete"}') as qwen:
            with self.assertRaises(ValueError):
                generate_lecture(db, 123, 'source text')
        db.query.assert_not_called()
        db.commit.assert_not_called()
        self.assertTrue(qwen.call_args.kwargs['json_output'])


if __name__ == '__main__':
    unittest.main()
