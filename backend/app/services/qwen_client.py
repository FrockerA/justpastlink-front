import json
import os

from openai import OpenAI, PermissionDeniedError

from app.core.config import settings


def _get_client() -> OpenAI:
    api_key = os.getenv("DASHSCOPE_API_KEY")
    if not api_key:
        raise RuntimeError("DASHSCOPE_API_KEY environment variable is not set")
    return OpenAI(
        api_key=api_key,
        base_url="https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    )


def call_qwen(
    system_prompt: str, user_prompt: str, model: str | None = None, *, max_tokens: int | None = None,
    json_output: bool = False,
) -> str:
    """
    Send a prompt to Qwen and return the text response.
    Raises RuntimeError on API failure.
    """
    client = _get_client()

    selected_model = model or settings.qwen_model
    output_options = {"max_tokens": max_tokens} if max_tokens is not None else {}
    if json_output:
        output_options["response_format"] = {"type": "json_object"}
    try:
        completion = client.chat.completions.create(
            model=selected_model,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            extra_body={"enable_thinking": settings.qwen_enable_thinking},
            **output_options,
        )
    except PermissionDeniedError as exc:
        if exc.code == "AllocationQuota.FreeTierOnly":
            raise RuntimeError(
                f"Бесплатная квота Qwen для {selected_model} исчерпана или истекла. "
                "Проверьте остаток в Model Studio (Singapore → Model usage → Free Quota) "
                "и выберите модель с действующей квотой через QWEN_MODEL. "
                "После смены модели перезапустите API и Celery."
            ) from exc
        raise

    if completion.choices[0].finish_reason == "length":
        raise RuntimeError(
            f"Qwen ({selected_model}) reached its output limit; the incomplete answer was not saved. "
            "Try disabling thinking or use a shorter source."
        )
    content = completion.choices[0].message.content
    if not content or not content.strip():
        raise RuntimeError(f"Qwen ({selected_model}) returned an empty answer")
    return content.strip()


def call_qwen_json(system_prompt: str, user_prompt: str, model: str | None = None) -> dict | list:
    """
    Like call_qwen but expects and parses a JSON response.
    Raises ValueError if response is not valid JSON.
    """
    raw = call_qwen(system_prompt=system_prompt, user_prompt=user_prompt, model=model)

    # Strip markdown code fences if model wraps response in ```json ... ```
    if raw.startswith("```"):
        lines = raw.splitlines()
        raw = "\n".join(lines[1:-1]) if lines[-1] == "```" else "\n".join(lines[1:])

    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        raise ValueError(f"Qwen returned invalid JSON: {e}\nRaw response:\n{raw}")