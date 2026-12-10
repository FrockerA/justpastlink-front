import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
from openai import PermissionDeniedError

from app.services import qwen_client


class QwenClientTests(unittest.TestCase):
    def setUp(self):
        self.client = MagicMock()
        self.client.chat.completions.create.return_value = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="  answer  "), finish_reason="stop")]
        )

    def test_configured_model_and_direct_answer_mode(self):
        with patch.object(qwen_client, "_get_client", return_value=self.client), \
             patch.object(qwen_client.settings, "qwen_model", "qwen3.8-flash"), \
             patch.object(qwen_client.settings, "qwen_enable_thinking", False):
            self.assertEqual(qwen_client.call_qwen("system", "prompt"), "answer")
        request = self.client.chat.completions.create.call_args.kwargs
        self.assertEqual(request["model"], "qwen3.8-flash")
        self.assertEqual(request["extra_body"], {"enable_thinking": False})

    def test_lecture_requests_json_output(self):
        with patch.object(qwen_client, "_get_client", return_value=self.client):
            qwen_client.call_qwen("Return JSON", "source", json_output=True)
        self.assertEqual(self.client.chat.completions.create.call_args.kwargs["response_format"],
                         {"type": "json_object"})

    def test_explicit_model_and_thinking_override(self):
        with patch.object(qwen_client, "_get_client", return_value=self.client), \
             patch.object(qwen_client.settings, "qwen_enable_thinking", True):
            qwen_client.call_qwen("system", "prompt", model="qwen3.7-plus")
        request = self.client.chat.completions.create.call_args.kwargs
        self.assertEqual(request["model"], "qwen3.7-plus")
        self.assertEqual(request["extra_body"], {"enable_thinking": True})

    def test_quota_error_is_actionable_without_automatic_model_switch(self):
        response = httpx.Response(403, request=httpx.Request("POST", "https://example.test"))
        self.client.chat.completions.create.side_effect = PermissionDeniedError(
            "quota exhausted", response=response,
            body={"code": "AllocationQuota.FreeTierOnly", "message": "quota exhausted"},
        )
        with patch.object(qwen_client, "_get_client", return_value=self.client), \
             patch.object(qwen_client.settings, "qwen_model", "qwen3.8-flash"):
            with self.assertRaisesRegex(RuntimeError, "qwen3.8-flash.*") as error:
                qwen_client.call_qwen("system", "prompt")
        self.assertIn("QWEN_MODEL", str(error.exception))
        self.client.chat.completions.create.assert_called_once()

    def test_empty_response_is_reported(self):
        self.client.chat.completions.create.return_value.choices[0].message.content = None
        with patch.object(qwen_client, "_get_client", return_value=self.client):
            with self.assertRaisesRegex(RuntimeError, "empty answer"):
                qwen_client.call_qwen("system", "prompt")

    def test_long_generation_respects_budget_and_rejects_truncated_json(self):
        self.client.chat.completions.create.return_value.choices[0].finish_reason = "length"
        self.client.chat.completions.create.return_value.choices[0].message.content = '{"content": "unfinished'
        with patch.object(qwen_client, "_get_client", return_value=self.client):
            with self.assertRaisesRegex(RuntimeError, "incomplete answer was not saved"):
                qwen_client.call_qwen("system", "prompt", max_tokens=32768)
        self.assertEqual(self.client.chat.completions.create.call_args.kwargs["max_tokens"], 32768)

    def test_json_quiz_array_still_parses(self):
        with patch.object(qwen_client, "call_qwen", return_value='```json\n[{"question_text": "Question"}]\n```'):
            result = qwen_client.call_qwen_json("system", "prompt")
        self.assertIsInstance(result, list)
        self.assertEqual(result[0]["question_text"], "Question")


if __name__ == "__main__":
    unittest.main()
