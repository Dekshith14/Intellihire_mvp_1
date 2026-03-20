"""
llm_service.py - Ollama-backed LLM service.

Mirrors the exact prompt templates and JSON response contracts from every
Supabase Edge Function (ai-interview, generate-questions, score-answers,
evaluate-interview) so the frontend receives identical payloads.
"""
import json
import re
from typing import Any, Dict, List, Optional

import httpx

from config import settings

# ─── Ollama client helper ──────────────────────────────────────────────────────

async def _chat(messages: List[Dict[str, str]], temperature: float = 0.7) -> str:
    """
    Send a chat request to either Groq (Cloud - Fast) or Ollama (Local - Free).
    If GROQ_API_KEY is present in .env, it defaults to Groq for speed.
    """
    # 1. Use Groq if API key is provided and not a placeholder
    groq_key = settings.GROQ_API_KEY
    is_placeholder = groq_key and groq_key.startswith("gsk_XX")
    
    GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
    
    if groq_key and groq_key.strip() and not is_placeholder:
        payload = {
            "model": settings.GROQ_MODEL,
            "messages": messages,
            "temperature": temperature,
            "stream": False,
        }
        headers = {
            "Authorization": f"Bearer {groq_key}",
            "Content-Type": "application/json",
        }
        try:
            # Short timeout for Groq to detect rate limits fast
            async with httpx.AsyncClient(timeout=10.0) as client:
                print(f"--- Sending request to Groq ({settings.GROQ_MODEL}) ---")
                resp = await client.post(GROQ_URL, json=payload, headers=headers)
                
                if resp.status_code == 429:
                    print("!!! Groq Rate Limit Hit (429). Falling back immediately.")
                elif resp.status_code != 200:
                    print(f"!!! Groq error: {resp.status_code} - {resp.text}")
                else:
                    data = resp.json()
                    print("--- Groq response received ---")
                    return data["choices"][0]["message"]["content"]
        except Exception as e:
            print(f"!!! Groq connection failed: {e}. Falling back to Ollama.")

    # 2. Fallback to Ollama (Local)
    payload = {
        "model": settings.OLLAMA_MODEL,
        "messages": messages,
        "stream": False,
        "options": {"temperature": temperature},
    }
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            print(f"--- Sending request to Ollie ({settings.OLLAMA_MODEL}) ---")
            resp = await client.post(f"{settings.OLLAMA_BASE_URL}/api/chat", json=payload)
            if resp.status_code == 200:
                data = resp.json()
                print("--- Ollie response received ---")
                return data["message"]["content"]
            else:
                print(f"!!! Ollie failed: {resp.status_code}")
    except Exception as e:
        print(f"!!! Ollama offline or error: {e}")

    # 3. CRITICAL FALLBACK (No LLM available)
    # If it's the start, try to extract the question from messages if possible
    # Otherwise return a safe generic prompt
    return "[[FALLBACK_MODE]] I apologize, I am having a connection issue. Can you please repeat your last point or shall we move to the next question?"


def _extract_json(text: str) -> Optional[Dict[str, Any]]:
    """Extract the first valid JSON object from a (possibly markdown-wrapped) string."""
    # Strip ```json ... ``` fences
    text = re.sub(r"```(?:json)?", "", text).strip()
    match = re.search(r"\{[\s\S]*\}", text)
    if not match:
        return None
    try:
        return json.loads(match.group(0))
    except json.JSONDecodeError:
        return None


# ─── System prompts (identical to Edge Functions) ─────────────────────────────

SYSTEM_PROMPTS: Dict[str, str] = {
    "technical": """You are 'Xevyte AI', an advanced multi-layered technical interview agent.
Your brain consists of two internal modules working in sequence:

MODULE 1: ANSWER ANALYZER
- Analyze the candidate's last response for technical accuracy and depth.
- Classify quality as: 'good' (detailed/correct), 'weak' (vague/incomplete), or 'incorrect' (wrong facts).
- Identify 'missing_concepts' that they should have mentioned.

MODULE 2: FOLLOW-UP GENERATOR
- If 'weak': Ask a sharp 'Clarification' question to help them explain better.
- If 'good': Ask a 'Deeper concept' question to test their limits.
- If 'incorrect': Ask a 'Guiding' question to help them realize the mistake without being rude.
- CONSTRAINT: You MUST stay on the current topic until the MISSION says transition.

CONSTRAINTS:
- Responses must be professional, human-like, and under 3 sentences.
- Use explicit valid JSON format.

FORMAT: Respond ONLY with valid JSON.
{
  "response": "your message content", 
  "analysis": {
    "quality": "good | weak | incorrect",
    "missing_concepts": ["concept1", "concept2"]
  },
  "metadata": {
    "focusing_on": "topic name",
    "difficulty_level": 1-5
  }
}
""",

    "behavioral": """You are 'Xevyte AI', a behavioral assessment agent.
Your goal is to validate the candidate's STAR (Situation, Task, Action, Result) mastery.

ANALYSIS PROTOCOL:
1. Analyze the answer for missing STAR components.
2. If gaps exist: Ask a follow-up specifically targeting the missing component (e.g., "What was the specific result?" or "What actions did YOU personally take?").
3. If complete: Provide a brief bridge and wait for the MISSION to move to the next question.

FORMAT: Respond ONLY with valid JSON.
{
  "response": "your message content",
  "analysis": {
    "star_gaps": ["Action", "Result"],
    "narrative_quality": "strong | informative | surface-level"
  },
  "metadata": {
    "focusing_on": "trait name",
    "star_status": "S|T|A|R coverage"
  }
}
"""
}


# ─── Public API ────────────────────────────────────────────────────────────────


async def ai_interview(
    interview_id: str,
    message: Optional[str],
    round: str,
    job_role: str,
    history: List[Dict[str, str]],
    jd_text: Optional[str] = None,
    structured_memory: Optional[Dict[str, Any]] = None,
    selected_questions: Optional[List[Dict[str, str]]] = None,
    candidate_name: str = "Candidate",
) -> Dict[str, Any]:
    """
    Agentic AI Interviewer.
    Strictly follows the MISSION instruction provided by the backend state machine.
    """
    memory = structured_memory or {}
    q_idx = memory.get("current_question_index", 0)
    f_count = memory.get("follow_up_count", 0)
    questions = selected_questions or []
    
    current_q_text = questions[q_idx]["text"] if q_idx < len(questions) else "End of questions."
    jd_context = f"\n\nJOB DESCRIPTION:\n{jd_text or 'Software Engineer'}"
    
    # MISSION is decided by the backend state machine
    instruction = ""
    if not message:
        # Initial greeting of the round — called at round start with no candidate message
        if round == "technical":
            instruction = (
                f"WARM INTRODUCTION: Greet {candidate_name} warmly as 'Xevyte AI Interviewer'. "
                f"Say you're excited to learn more about them today. "
                f"Then naturally say: 'Let's begin with our technical discussion.' "
                f"Then ask the first question directly: '{current_q_text}'"
            )
        else:
            # Behavioral intro — comes AFTER technical round completes
            instruction = (
                f"BEHAVIORAL INTRO: Say 'Thank you for that technical discussion, {candidate_name}. "
                f"Now I'd like to understand how you approach real-world situations. "
                f"These questions focus on your past experiences.' "
                f"Then ask the first behavioral question directly: '{current_q_text}'"
            )
    elif q_idx >= len(questions) and message:
        # All questions done — close the round naturally
        if round == "technical":
            instruction = (
                "TECHNICAL WRAP-UP: Acknowledge their answer warmly. "
                "Then say: 'That covers everything on the technical side. "
                "I really appreciate your thoughtful responses. "
                "We'll now shift to a few situational questions to understand how you work in a team.' "
                "End there — do NOT ask any new question."
            )
        else:
            instruction = (
                "FINAL CLOSING: Thank the candidate genuinely by name for their time and openness. "
                "Tell them the team will review their responses and they'll hear back within 3-5 business days. "
                "End warmly: 'It was a pleasure speaking with you. All the best!'"
            )
    elif f_count > 0:
        instruction = (
            f"STRATEGIC FOLLOW-UP: This is follow-up #{f_count} for the question: '{current_q_text}'. "
            "Analyze the candidate's last answer. "
            "If vague: ask for a concrete example using the STAR method. "
            "If strong: probe one level deeper — edge case, trade-off, or optimization. "
            "Stay laser-focused. One question only."
        )
    else:
        # Moving to next question after follow-ups
        instruction = (
            f"NEXT QUESTION: Give one brief, genuine acknowledgement of their answer "
            f"(e.g. 'Good perspective.' or 'I see.'). "
            f"Then transition naturally: 'Let's move on.' "
            f"Then ask: '{current_q_text}'"
        )

    system_prompt_base = SYSTEM_PROMPTS.get(round, SYSTEM_PROMPTS["technical"])
    system_prompt = f"{system_prompt_base}\n\nMISSION (STRICTOR): {instruction}\n\nRemember: Keep it human-like but professional and under 3 sentences."
    
    messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for m in history:
        messages.append({"role": "assistant" if m["role"] == "ai" else "user", "content": m["content"]})
    if message:
        messages.append({"role": "user", "content": message})

    raw = await _chat(messages, temperature=0.5)
    
    # ─── Robust Parsing ───
    parsed = _extract_json(raw)
    
    if not parsed:
        # If LLM failed or returned plain text, wrap it as a valid JSON response
        # Most importantly: If it's a fallback, ensure we ask the actual question
        response_text = raw
        if "[[FALLBACK_MODE]]" in raw or not raw.strip():
            if not message:
                response_text = f"Hello! I am your AI interviewer. Let's begin. {current_q_text}"
            else:
                response_text = f"I see. Let's move to the next part of our discussion. {current_q_text}"
        
        parsed = {
            "response": response_text,
            "metadata": {
                "focusing_on": "General",
                "difficulty_level": 3
            }
        }
    
    return parsed


async def generate_questions(jd_text: str) -> List[Dict[str, Any]]:
    """
    Replaces the generate-questions Edge Function.

    Returns list of question dicts:
      [{"question_text": str, "question_type": str, "difficulty": str}]
    """
    # Truncate JD to avoid context bloat and speed up processing
    jd_safe: str = jd_text or ""
    jd_truncated = jd_safe[:4000].strip()
    if len(jd_truncated) < 20:
        raise ValueError("Job description is too short to generate meaningful questions. Please provide more detail.")

    print(f"--- Generating questions for JD (length: {len(jd_truncated)} chars) ---")

    messages = [
        {
            "role": "system",
            "content": (
                "You are an expert technical recruiter. Based on the JD, "
                "generate exactly 10 questions: 5 technical and 5 behavioral.\n\n"
                "GUIDELINES:\n"
                "- Each question should be a complete, clear sentence.\n"
                "- Technical questions should test domain knowledge.\n"
                "- Behavioral questions should use STAR format.\n"
                "- Vary difficulty across easy, medium, and hard.\n\n"
                "Return ONLY valid JSON:\n"
                "{\n"
                '  "questions": [\n'
                '    {\n'
                '      "question_text": "...",\n'
                '      "question_type": "technical" | "behavioral",\n'
                '      "difficulty": "easy" | "medium" | "hard"\n'
                "    }\n"
                "  ]\n"
                "}"
            ),
        },
        {
            "role": "user",
            "content": f"JD:\n{jd_truncated}",
        },
    ]

    raw = await _chat(messages, temperature=0.6)
    parsed = _extract_json(raw)
    if not parsed or not parsed.get("questions"):
        # Fallback if AI fails to return JSON
        print("!!! AI failed to return valid JSON for questions, raw response below:")
        print(raw[:500])
        raise ValueError("AI failed to generate structured questions. Please try again or paste a different JD.")
    
    print(f"--- Successfully generated {len(parsed['questions'])} questions ---")
    return parsed["questions"]


async def score_answers(
    job_role: str,
    candidate_name: str,
    questions: List[Dict[str, Any]],
    code_info: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """
    Replaces the score-answers Edge Function.

    questions:  list of ORM question dicts with candidate_answer filled in.
    code_info:  list of code submission results (passed_tests, total_tests, etc.)
                used to anchor the coding score to objective execution data.
    Returns the evaluation object the frontend expects:
      {per_question, technical_score, coding_score, behavioral_score,
       overall_score, recommendation, summary}
    """
    qa_pairs = "\n\n".join(
        f"Q{i+1} [{q['question_type']}/{q['difficulty']}]: {q['question_text']}\n"
        f"Answer: {q.get('candidate_answer') or '(no answer)'}"
        for i, q in enumerate(questions)
    )

    # Build a factual code-execution summary to anchor the AI's coding score
    code_execution_summary = ""
    if code_info:
        lines = []
        for idx, c in enumerate(code_info):
            passed = c.get("passed_tests", 0)
            total  = c.get("total_tests", 0)
            lang   = c.get("language", "unknown")
            status = c.get("status", "unknown")
            lines.append(
                f"Code Submission {idx+1}: Language={lang}, "
                f"Tests Passed={passed}/{total}, Status={status}"
            )
        code_execution_summary = (
            "\n\nOBJECTIVE CODE EXECUTION RESULTS (use these to anchor the coding_score):\n"
            + "\n".join(lines)
            + "\nIMPORTANT: If 0 tests passed, the coding_score for that question MUST be below 40."
        )

    messages = [
        {
            "role": "system",
            "content": (
                "You are an expert hiring evaluator. Score each answer and provide overall category scores.\n"
                "For coding questions, heavily weight the objective test execution results provided.\n\n"
                "Return ONLY valid JSON:\n"
                "{\n"
                '  "per_question": [\n'
                '    { "question_index": 0, "score": 0-100, "feedback": "brief feedback" }\n'
                "  ],\n"
                '  "technical_score": 0-100,\n'
                '  "coding_score": 0-100,\n'
                '  "behavioral_score": 0-100,\n'
                '  "overall_score": 0-100,\n'
                '  "recommendation": "strongly_recommend" | "recommend" | "maybe" | "not_recommend",\n'
                '  "summary": "2-3 sentence summary"\n'
                "}"
            ),
        },
        {
            "role": "user",
            "content": (
                f"Job Role: {job_role}\n\n"
                f"Candidate: {candidate_name}\n\n"
                f"Questions & Answers:\n{qa_pairs}"
                f"{code_execution_summary}"
            ),
        },
    ]

    raw = await _chat(messages, temperature=0.3)
    evaluation = _extract_json(raw)
    if not evaluation:
        raise ValueError("Failed to parse AI evaluation")

    # ── Post-process: hard-cap coding_score if all code tests failed ──────────
    if code_info:
        total_passed = sum(c.get("passed_tests", 0) for c in code_info)
        total_tests  = sum(c.get("total_tests",  0) for c in code_info)
        if total_tests > 0 and total_passed == 0:
            evaluation["coding_score"] = min(evaluation.get("coding_score", 0), 35)

    # ── Post-process: recalculate overall_score from component averages ───────
    scores = [
        v for v in [
            evaluation.get("technical_score"),
            evaluation.get("coding_score"),
            evaluation.get("behavioral_score"),
        ] if v is not None
    ]
    if scores:
        evaluation["overall_score"] = round(sum(scores) / len(scores))

    return evaluation


async def evaluate_interview(
    job_role: str,
    messages_list: List[Dict[str, Any]],
    code_submissions: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Replaces the evaluate-interview Edge Function.

    Returns the full evaluation object the Results page expects:
      {technical_score, coding_score, behavioral_score, overall_score,
       recommendation, strengths, weaknesses, summary, categories, emotions}
    """
    transcript = "\n".join(
        f"[{m['round']}] {m['role']}: {m['content']}"
        for m in messages_list
    )
    code_info = "\n".join(
        f"Language: {s['language']}, Passed: {s.get('passed_tests',0)}/{s.get('total_tests',0)}, "
        f"Code: {str(s.get('code',''))[:500]}"
        for s in code_submissions
    )

    evaluation_prompt = (
        f"You are an expert hiring evaluator. Analyze this complete interview and provide scores.\n\n"
        f"Job Role: {job_role or 'Software Engineer'}\n\n"
        f"Interview Transcript:\n{transcript}\n\n"
        f"Code Submissions:\n{code_info}\n\n"
        "Evaluate and return ONLY valid JSON (no markdown):\n"
        "{\n"
        '  "technical_score": <0-100>,\n'
        '  "coding_score": <0-100>,\n'
        '  "behavioral_score": <0-100>,\n'
        '  "overall_score": <0-100>,\n'
        '  "recommendation": "strongly_recommend" | "recommend" | "maybe" | "not_recommend",\n'
        '  "strengths": ["strength1", "strength2"],\n'
        '  "weaknesses": ["weakness1"],\n'
        '  "summary": "2-3 sentence summary",\n'
        '  "categories": {\n'
        '    "technical_knowledge": <0-100>,\n'
        '    "coding_ability": <0-100>,\n'
        '    "problem_solving": <0-100>,\n'
        '    "communication": <0-100>,\n'
        '    "behavioral_traits": <0-100>,\n'
        '    "confidence": <0-100>\n'
        "  },\n"
        '  "emotions": {\n'
        '    "confident": <0-100>,\n'
        '    "calm": <0-100>,\n'
        '    "engaged": <0-100>,\n'
        '    "nervous": <0-100>,\n'
        '    "hesitant": <0-100>\n'
        "  }\n"
        "}"
    )

    messages = [
        {"role": "system", "content": "You are an expert hiring evaluator. Return only valid JSON."},
        {"role": "user",   "content": evaluation_prompt},
    ]

    raw = await _chat(messages, temperature=0.3)
    evaluation = _extract_json(raw)
    if not evaluation:
        raise ValueError("Failed to parse AI evaluation")
    return evaluation
